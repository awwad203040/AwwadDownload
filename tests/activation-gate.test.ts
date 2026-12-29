import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildAdminToUserCodeWhatsAppUrl,
  buildUserToAdminWhatsAppUrl,
  normalizeActivationGateConfig,
  normalizePhoneForWhatsApp,
} from "../shared/activation-gate";
import { createCloudApiHandler, type DocumentStore, type FirestoreFields } from "../cloud-api/src/app";
import { hashAdminPassword } from "../cloud-api/src/auth";

function createMemoryStore(): DocumentStore {
  const docs = new Map<string, FirestoreFields>();
  return {
    async get(p) {
      return docs.get(p) ?? null;
    },
    async set(p, fields) {
      docs.set(p, fields);
    },
    async list(prefix) {
      const out: Array<{ name: string; fields: FirestoreFields }> = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(`${prefix}/`)) out.push({ name: k, fields: v });
      }
      return out;
    },
    async delete(p) {
      docs.delete(p);
    },
  };
}

describe("Phone / WhatsApp Activation Gate", () => {
  it("normalizes Egyptian, Saudi, international, and Arabic-digit phone numbers", () => {
    expect(normalizePhoneForWhatsApp("01005352684")).toBe("201005352684");
    expect(normalizePhoneForWhatsApp("٠١٠٠٥٣٥٢٦٨٤")).toBe("201005352684");
    expect(normalizePhoneForWhatsApp("00201005352684")).toBe("201005352684");
    expect(normalizePhoneForWhatsApp("0551234567")).toBe("966551234567");
    expect(normalizePhoneForWhatsApp("+966 55-123-4567")).toBe("966551234567");
    expect(normalizePhoneForWhatsApp("12345")).toBe("");
  });

  it("defaults activationGate.enabled to false so existing users stay unaffected", () => {
    const cfg = normalizeActivationGateConfig(undefined);
    expect(cfg.enabled).toBe(false);
    expect(cfg.adminWhatsapp).toBe("00201005352684");
  });

  it("builds valid prefilled WhatsApp links for both user->admin and admin->user", () => {
    const u2a = buildUserToAdminWhatsAppUrl({
      adminWhatsapp: "00201005352684",
      phone: "0551234567",
      name: "أحمد",
      deviceId: "dev-abc123",
      platform: "android",
    });
    expect(u2a).toContain("https://wa.me/201005352684?text=");
    expect(decodeURIComponent(u2a)).toContain("0551234567");
    expect(decodeURIComponent(u2a)).toContain("ABC123");

    const a2u = buildAdminToUserCodeWhatsAppUrl({
      userPhone: "0551234567",
      code: "482913",
      name: "أحمد",
      deviceId: "dev-abc123",
    });
    expect(a2u).toContain("https://wa.me/966551234567?text=");
    expect(decodeURIComponent(a2u)).toContain("482913");
  });

  describe("Cloud API end-to-end activation flow", () => {
    const ADMIN_EMAIL = "admin@example.com";
    const ADMIN_PASS = "StrongPass#2026";
    let server: http.Server;
    let baseUrl: string;

    beforeAll(async () => {
      const handler = createCloudApiHandler({
        store: createMemoryStore(),
        projectId: "test-proj",
        databaseId: "test-db",
        repo: "owner/repo",
        githubOtaToken: "",
        authEnv: {
          adminEmail: ADMIN_EMAIL,
          adminPasswordHash: hashAdminPassword(ADMIN_PASS),
          tokenSecret: "test-secret-0123456789abcdef0123456789abcdef",
          tokenTtlSeconds: 3600,
        },
        now: () => 1_798_600_000_000,
      });
      server = http.createServer(handler);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("enforces registration, admin approval + code generation, verification, blocking, and preserves other settings", async () => {
      // Unauthenticated access to admin activations must be rejected
      const unauthRes = await fetch(`${baseUrl}/api/admin/activations`);
      expect(unauthRes.status).toBe(401);

      // Login as admin
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
      });
      expect(loginRes.status).toBe(200);
      const { token } = (await loginRes.json()) as { token: string };

      // Set a music policy first to confirm activation gate save preserves it
      await fetch(`${baseUrl}/api/admin/video-policy`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ categories: { music: false } }),
      });

      // Enable activation gate
      const enableRes = await fetch(`${baseUrl}/api/admin/activation-gate`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ enabled: true, adminWhatsapp: "00201005352684" }),
      });
      expect(enableRes.status).toBe(200);
      const enableJson = (await enableRes.json()) as {
        ok: boolean;
        config: { activationGate: { enabled: boolean }; videoPolicy: { categories: { music: boolean } } };
      };
      expect(enableJson.config.activationGate.enabled).toBe(true);
      expect(enableJson.config.videoPolicy.categories.music).toBe(false);

      // User registers phone
      const reqRes = await fetch(`${baseUrl}/api/activation/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: "dev-user-01",
          phone: "0551234567",
          name: "خالد",
          platform: "android",
        }),
      });
      expect(reqRes.status).toBe(200);
      const reqJson = (await reqRes.json()) as {
        ok: boolean;
        whatsappContactUrl: string;
        state: { status: string; activated: boolean };
      };
      expect(reqJson.state.status).toBe("pending");
      expect(reqJson.state.activated).toBe(false);
      expect(reqJson.whatsappContactUrl).toContain("wa.me/201005352684");

      // Public status MUST NOT expose any code
      const statusBefore = (await (
        await fetch(`${baseUrl}/api/activation/status?deviceId=dev-user-01`)
      ).json()) as Record<string, unknown>;
      expect(JSON.stringify(statusBefore)).not.toContain("activationCode");

      // Admin approves and generates 6-digit code
      const approveRes = await fetch(`${baseUrl}/api/admin/activations/dev-user-01/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(approveRes.status).toBe(200);
      const approveJson = (await approveRes.json()) as {
        ok: boolean;
        activationCode: string;
        whatsappSendUrl: string;
      };
      expect(approveJson.activationCode).toMatch(/^\d{6}$/);
      expect(approveJson.whatsappSendUrl).toContain("https://wa.me/966551234567");
      expect(decodeURIComponent(approveJson.whatsappSendUrl)).toContain(approveJson.activationCode);

      // Wrong code fails
      const wrongVerify = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "dev-user-01", code: "000000" }),
      });
      expect(wrongVerify.status).toBe(401);

      // Correct code activates the device
      const rightVerify = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "dev-user-01", code: approveJson.activationCode }),
      });
      expect(rightVerify.status).toBe(200);
      const rightJson = (await rightVerify.json()) as { activated: boolean; state: { status: string } };
      expect(rightJson.activated).toBe(true);
      expect(rightJson.state.status).toBe("activated");

      // Admin blocks device
      const blockRes = await fetch(`${baseUrl}/api/admin/activations/dev-user-01/block`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(blockRes.status).toBe(200);

      const blockedReq = await fetch(`${baseUrl}/api/activation/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "dev-user-01", phone: "0551234567" }),
      });
      expect(blockedReq.status).toBe(403);
    });

    it("supports one code across maxDevices (e.g. phone + PC), enforces allowedPlatforms, frees slot on delete, and filters admin list", async () => {
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
      });
      const { token } = (await loginRes.json()) as { token: string };

      // Configure defaults: 2 devices (phone + PC), both platforms, admin list filter = windows
      const cfgRes = await fetch(`${baseUrl}/api/admin/activation-gate`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          enabled: true,
          maxDevicesPerCode: 2,
          allowedPlatforms: "both",
          adminListFilter: "windows",
        }),
      });
      expect(cfgRes.status).toBe(200);
      const cfgJson = (await cfgRes.json()) as {
        activationGate: { maxDevicesPerCode: number; allowedPlatforms: string; adminListFilter: string };
      };
      expect(cfgJson.activationGate.maxDevicesPerCode).toBe(2);
      expect(cfgJson.activationGate.allowedPlatforms).toBe("both");
      expect(cfgJson.activationGate.adminListFilter).toBe("windows");

      // User registers phone
      await fetch(`${baseUrl}/api/activation/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "phone-multi-1", phone: "01001234567", name: "محمود", platform: "android" }),
      });

      // Approve using global maxDevices=2, allowedPlatforms="both"
      const appRes = await fetch(`${baseUrl}/api/admin/activations/phone-multi-1/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(appRes.status).toBe(200);
      const appJson = (await appRes.json()) as {
        activationCode: string;
        maxDevices: number;
        allowedPlatforms: string;
        whatsappSendUrl: string;
      };
      expect(appJson.maxDevices).toBe(2);
      expect(appJson.allowedPlatforms).toBe("both");
      expect(decodeURIComponent(appJson.whatsappSendUrl)).toContain("جهازان");

      // Redeem #1 on Android phone
      const r1 = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "phone-multi-1", code: appJson.activationCode, platform: "android" }),
      });
      expect(r1.status).toBe(200);

      // Redeem #2 on Windows PC WITHOUT registering phone first
      const r2 = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "pc-multi-1", code: appJson.activationCode, platform: "windows" }),
      });
      expect(r2.status).toBe(200);
      const r2Json = (await r2.json()) as { activated: boolean; usedDevicesCount: number; maxDevices: number };
      expect(r2Json.activated).toBe(true);
      expect(r2Json.usedDevicesCount).toBe(2);
      expect(r2Json.maxDevices).toBe(2);

      // Redeem #3 on another device MUST be rejected (maxDevices = 2 reached)
      const r3 = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "phone-extra-3", code: appJson.activationCode, platform: "android" }),
      });
      expect(r3.status).toBe(403);

      // Admin platform filter returns only matching platform
      const winListRes = await fetch(`${baseUrl}/api/admin/activations?platform=windows`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const winList = (await winListRes.json()) as { requests: Array<{ deviceId: string; platform: string; usedDevicesCount: number }> };
      expect(winList.requests.every((x) => x.platform === "windows")).toBe(true);
      expect(winList.requests.find((x) => x.deviceId === "pc-multi-1")?.usedDevicesCount).toBe(2);

      // Delete pc-multi-1 -> frees slot so a replacement PC can redeem the same code
      const delRes = await fetch(`${baseUrl}/api/admin/activations/pc-multi-1`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(delRes.status).toBe(200);

      const r4 = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "pc-replacement-2", code: appJson.activationCode, platform: "windows" }),
      });
      expect(r4.status).toBe(200);

      // Android-only code rejects Windows PC
      await fetch(`${baseUrl}/api/activation/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "android-only-1", phone: "01112223334", platform: "android" }),
      });
      const aoApprove = (await (
        await fetch(`${baseUrl}/api/admin/activations/android-only-1/approve`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ maxDevices: 2, allowedPlatforms: "android" }),
        })
      ).json()) as { activationCode: string };

      const blockedPc = await fetch(`${baseUrl}/api/activation/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: "pc-should-fail", code: aoApprove.activationCode, platform: "windows" }),
      });
      expect(blockedPc.status).toBe(403);
    });
  });
});
