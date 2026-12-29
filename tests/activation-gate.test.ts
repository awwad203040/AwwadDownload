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
  });
});
