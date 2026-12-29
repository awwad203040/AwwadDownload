import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCloudApiHandler, createMemoryStore } from "../cloud-api/src/app";
import { hashAdminPassword } from "../cloud-api/src/auth";
import { INAPPROPRIATE_CONTENT_MESSAGE } from "../shared/content-safety";

describe("cloud-api unified security, ads approval, inbox, broadcasts, devices, and OTA", () => {
  let server: http.Server;
  let baseUrl = "";
  let currentNow = Date.parse("2026-12-27T08:00:00.000Z");

  const ADMIN_EMAIL = "owner@example.com";
  const ADMIN_PASS = "Str0ng!Admin#Pass99";
  const TOKEN_SECRET = "test-hmac-signing-secret-32-bytes-long";
  const PRIVATE_GH_TOKEN = "ghp_secret_readonly_server_only_token";

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    // Simulate redirect to adult site for /api/inspect redirect destination test
    if (url === "https://t.co/badredirect") {
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.pornhub.com/video/123" },
      });
    }
    if (url.includes("youtube.com/oembed") && url.includes("song123")) {
      return new Response(
        JSON.stringify({
          title: "أغنية جديدة فيديو كليب رسمي",
          author_name: "Music Channel",
          thumbnail_url: "https://i.ytimg.com/vi/song123/hqdefault.jpg",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("youtube.com/oembed") && url.includes("quran456")) {
      return new Response(
        JSON.stringify({
          title: "تلاوة سورة يس كاملة",
          author_name: "Quran Channel",
          thumbnail_url: "https://i.ytimg.com/vi/quran456/hqdefault.jpg",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    // Simulate private GitHub Release API
    if (url === "https://api.github.com/repos/awwad203040/AwwadDownload/releases/latest") {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (auth !== `Bearer ${PRIVATE_GH_TOKEN}`) {
        return new Response("Unauthorized", { status: 401 });
      }
      return new Response(
        JSON.stringify({
          assets: [
            {
              id: 1001,
              name: "expo-update-manifest.json",
              url: "https://api.github.com/repos/awwad203040/AwwadDownload/releases/assets/1001",
              content_type: "application/json",
            },
            {
              id: 1002,
              name: "launch-abc.hbc",
              url: "https://api.github.com/repos/awwad203040/AwwadDownload/releases/assets/1002",
              content_type: "application/javascript",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "https://api.github.com/repos/awwad203040/AwwadDownload/releases/assets/1001") {
      return new Response(
        JSON.stringify({
          id: "ota-private-001",
          createdAt: "2026-12-27T08:00:00.000Z",
          runtimeVersion: "d95ccbbe0187c08a24e604c4ef6d2b0eeffa7934",
          launchAsset: {
            hash: "abc",
            key: "def",
            contentType: "application/javascript",
            fileExtension: ".bundle",
            url: "https://github.com/awwad203040/AwwadDownload/releases/download/apk-build-49/launch-abc.hbc",
          },
          assets: [],
          metadata: {},
          extra: {},
        }),
        { status: 200 },
      );
    }
    if (url === "https://api.github.com/repos/awwad203040/AwwadDownload/releases/assets/1002") {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (auth !== `Bearer ${PRIVATE_GH_TOKEN}`) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response("HERMES_BUNDLE_BYTES", {
        status: 200,
        headers: { "Content-Type": "application/javascript" },
      });
    }
    return new Response("Not Found", { status: 404 });
  };

  beforeAll(async () => {
    const handler = createCloudApiHandler({
      projectId: "test-project",
      databaseId: "test-db",
      repo: "awwad203040/AwwadDownload",
      githubOtaToken: PRIVATE_GH_TOKEN,
      authEnv: {
        adminEmail: ADMIN_EMAIL,
        adminPasswordHash: hashAdminPassword(ADMIN_PASS),
        tokenSecret: TOKEN_SECRET,
        tokenTtlSeconds: 600, // 10 minutes
      },
      store: createMemoryStore(),
      now: () => currentNow,
      fetchImpl: mockFetch,
      maxLoginAttempts: 3,
      loginLockoutWindowMs: 10 * 60 * 1000,
    });

    server = http.createServer(handler);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function loginAdmin(): Promise<string> {
    const res = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.1" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { token: string };
    expect(data.token).toBeTruthy();
    return data.token;
  }

  it("rejects non-admin / unauthenticated requests across ALL admin routes", async () => {
    const routes: Array<[string, string]> = [
      ["GET", "/api/admin/me"],
      ["GET", "/api/admin/stats"],
      ["GET", "/api/admin/state"],
      ["PUT", "/api/admin/state"],
      ["POST", "/api/admin/ads"],
      ["PUT", "/api/admin/ads/ad-1"],
      ["POST", "/api/admin/ads/ad-1/approve"],
      ["POST", "/api/admin/ads/ad-1/toggle"],
      ["DELETE", "/api/admin/ads/ad-1"],
      ["POST", "/api/admin/broadcasts"],
      ["GET", "/api/admin/messages"],
      ["POST", "/api/admin/messages/dev-123456/reply"],
      ["POST", "/api/admin/messages/dev-123456/read"],
      ["GET", "/api/admin/submissions"],
      ["POST", "/api/admin/submissions/REQ-1/approve"],
      ["DELETE", "/api/admin/submissions/REQ-1"],
      ["POST", "/api/admin/upload-media"],
      ["POST", "/api/admin/upload-binary"],
    ];

    for (const [method, route] of routes) {
      const noAuth = await fetch(`${baseUrl}${route}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify({}),
      });
      expect(noAuth.status, `${method} ${route} without token`).toBe(401);

      const badToken = await fetch(`${baseUrl}${route}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer invalid.forged.token",
        },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify({}),
      });
      expect(badToken.status, `${method} ${route} with forged token`).toBe(401);
    }
  });

  it("rejects wrong password, enforces lockout after repeated failures, and rejects expired tokens", async () => {
    // 3 wrong attempts from 10.0.0.99 -> 401, 401, 429 lockout
    const r1 = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.99" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: "wrong1" }),
    });
    expect(r1.status).toBe(401);

    const r2 = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.99" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: "wrong2" }),
    });
    expect(r2.status).toBe(401);

    const r3 = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.99" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: "wrong3" }),
    });
    expect(r3.status).toBe(429);

    // Even valid password from locked IP is blocked until window passes
    const rLocked = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0.99" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
    });
    expect(rLocked.status).toBe(429);

    // Login cleanly from normal IP and test JWT expiry
    const token = await loginAdmin();
    const okBefore = await fetch(`${baseUrl}/api/admin/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(okBefore.status).toBe(200);

    // Advance clock past 10-minute TTL
    currentNow += 11 * 60 * 1000;
    const expiredRes = await fetch(`${baseUrl}/api/admin/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(expiredRes.status).toBe(401);
    const expiredJson = (await expiredRes.json()) as { code?: string };
    expect(expiredJson.code).toBe("expired");
  });

  it("hides new ads before approval, shows after approval, hides on disable and on duration expiry", async () => {
    const token = await loginAdmin();

    // 1. Create a new 2-day ad -> MUST stay pending & hidden from public /api/app-config
    const createRes = await fetch(`${baseUrl}/api/admin/ads`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        title: "عرض رمضان الخاص",
        subtitle: "خصم 40%",
        targetUrl: "https://example.com/offer",
        durationDays: 2,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { ad: { id: string; approvalStatus: string; isActive: boolean } };
    expect(created.ad.approvalStatus).toBe("pending");
    expect(created.ad.isActive).toBe(false);

    const beforeApproveCfg = (await (await fetch(`${baseUrl}/api/app-config`)).json()) as { ads: Array<{ id: string }> };
    expect(beforeApproveCfg.ads.some((a) => a.id === created.ad.id)).toBe(false);

    // 2. Approve & Publish -> MUST now appear in /api/app-config
    const approveRes = await fetch(`${baseUrl}/api/admin/ads/${created.ad.id}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ durationDays: 2 }),
    });
    expect(approveRes.status).toBe(200);

    const afterApproveCfg = (await (await fetch(`${baseUrl}/api/app-config`)).json()) as { ads: Array<{ id: string }> };
    expect(afterApproveCfg.ads.some((a) => a.id === created.ad.id)).toBe(true);

    // 3. Disable -> MUST disappear immediately
    const disableRes = await fetch(`${baseUrl}/api/admin/ads/${created.ad.id}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ isActive: false }),
    });
    expect(disableRes.status).toBe(200);
    const disabledCfg = (await (await fetch(`${baseUrl}/api/app-config`)).json()) as { ads: Array<{ id: string }> };
    expect(disabledCfg.ads.some((a) => a.id === created.ad.id)).toBe(false);

    // 4. Re-enable, then advance clock past 2 days -> MUST disappear automatically
    await fetch(`${baseUrl}/api/admin/ads/${created.ad.id}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ isActive: true }),
    });
    currentNow += 3 * 24 * 60 * 60 * 1000;
    const expiredCfg = (await (await fetch(`${baseUrl}/api/app-config`)).json()) as { ads: Array<{ id: string }> };
    expect(expiredCfg.ads.some((a) => a.id === created.ad.id)).toBe(false);
  });

  it("registers anonymous devices without login, sends general broadcasts, handles device inbox & admin reply, and reports stats", async () => {
    // Device registration without any login, name, or email
    const reg1 = await fetch(`${baseUrl}/api/devices/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev-user-alpha1", platform: "android", appVersion: "2.0.0" }),
    });
    expect(reg1.status).toBe(200);

    const reg2 = await fetch(`${baseUrl}/api/devices/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev-user-beta22", platform: "android", appVersion: "2.0.0" }),
    });
    expect(reg2.status).toBe(200);

    // User sends message from device alpha1 without login
    const sendUserMsg = await fetch(`${baseUrl}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev-user-alpha1", text: "مرحبًا، أريد الإعلان عن متجري" }),
    });
    expect(sendUserMsg.status).toBe(200);

    const token = await loginAdmin();

    // Admin sends general broadcast
    const bcRes = await fetch(`${baseUrl}/api/admin/broadcasts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: "تحديث مهم", body: "تم تحسين سرعة التحميل في التطبيق" }),
    });
    expect(bcRes.status).toBe(201);

    const publicBcs = (await (await fetch(`${baseUrl}/api/broadcasts`)).json()) as {
      broadcasts: Array<{ title: string; body: string }>;
    };
    expect(publicBcs.broadcasts[0]?.title).toBe("تحديث مهم");

    // Admin checks stats before replying (2 devices active, 1 unread message)
    const statsBefore = (await (
      await fetch(`${baseUrl}/api/admin/stats`, { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { stats: { totalDevices: number; activeDevices24h: number; unreadMessages: number } };
    expect(statsBefore.stats.totalDevices).toBe(2);
    expect(statsBefore.stats.activeDevices24h).toBe(2);
    expect(statsBefore.stats.unreadMessages).toBe(1);

    // Admin replies specifically to dev-user-alpha1
    const replyRes = await fetch(`${baseUrl}/api/admin/messages/dev-user-alpha1/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: "أهلًا بك، تواصل معنا بالعرض المطلوب وسننشره فورًا." }),
    });
    expect(replyRes.status).toBe(200);

    // Device alpha1 receives admin reply; device beta22 does NOT see alpha1's conversation
    const alphaInbox = (await (await fetch(`${baseUrl}/api/messages?deviceId=dev-user-alpha1`)).json()) as {
      conversation: { unreadByUser: number; messages: Array<{ sender: string; text: string }> };
    };
    expect(alphaInbox.conversation.unreadByUser).toBe(1);
    expect(alphaInbox.conversation.messages.some((m) => m.sender === "admin" && m.text.includes("أهلًا بك"))).toBe(true);

    const betaInbox = (await (await fetch(`${baseUrl}/api/messages?deviceId=dev-user-beta22`)).json()) as {
      conversation: { messages: unknown[] };
    };
    expect(betaInbox.conversation.messages).toHaveLength(0);
  });

  it("blocks redirect destinations to adult sites and proxies private-repo OTA without exposing token", async () => {
    const inspectRes = await fetch(`${baseUrl}/api/inspect?url=${encodeURIComponent("https://t.co/badredirect")}`);
    expect(inspectRes.status).toBe(200);
    const inspectJson = (await inspectRes.json()) as { blocked?: boolean; blockReason?: string };
    expect(inspectJson.blocked).toBe(true);
    expect(inspectJson.blockReason).toBe(INAPPROPRIATE_CONTENT_MESSAGE);

    // Private-repo OTA check: server uses GITHUB_OTA_TOKEN internally, rewrites asset URLs, never leaks token
    const otaRes = await fetch(`${baseUrl}/api/updates`, {
      headers: {
        "expo-protocol-version": "1",
        "expo-platform": "android",
        "expo-runtime-version": "d95ccbbe0187c08a24e604c4ef6d2b0eeffa7934",
      },
    });
    expect(otaRes.status).toBe(200);
    const manifestText = await otaRes.text();
    expect(manifestText).not.toContain(PRIVATE_GH_TOKEN);
    const manifest = JSON.parse(manifestText) as {
      id: string;
      launchAsset: { url: string };
      extra: { expoClient: { scheme: string } };
    };
    expect(manifest.id).toBe("ota-private-001");
    expect(manifest.extra.expoClient.scheme).toBe("manus267488805331524");
    expect(manifest.launchAsset.url).toContain("/api/updates/asset/1002");

    // Fetching proxied asset works without client having any token
    const assetPath = new URL(manifest.launchAsset.url).pathname;
    const assetRes = await fetch(`${baseUrl}${assetPath}`);
    expect(assetRes.status).toBe(200);
    expect(await assetRes.text()).toBe("HERMES_BUNDLE_BYTES");

    // Shareable /app download landing page includes WhatsApp Open Graph preview tags and serves logo JPEG
    const appPageRes = await fetch(`${baseUrl}/app`);
    expect(appPageRes.status).toBe(200);
    const appHtml = await appPageRes.text();
    expect(appHtml).toContain('property="og:title"');
    expect(appHtml).toContain("تنزيل عواد تحميل");
    expect(appHtml).toContain("/app-icon.jpg");
    expect(appHtml).toContain("/download/latest.apk");
    expect(appHtml).toContain("/download/windows.exe");

    const iconRes = await fetch(`${baseUrl}/app-icon.jpg`);
    expect(iconRes.status).toBe(200);
    expect(iconRes.headers.get("content-type")).toBe("image/jpeg");
    const iconBytes = new Uint8Array(await iconRes.arrayBuffer());
    expect(iconBytes.byteLength).toBeGreaterThan(5000);
    expect(iconBytes.byteLength).toBeLessThan(300_000);

    // WhatsApp crawler on /download/latest.apk also receives the logo Open Graph preview
    const waApkPreview = await fetch(`${baseUrl}/download/latest.apk`, {
      headers: { "User-Agent": "WhatsApp/2.2649.103 W" },
      redirect: "manual",
    });
    expect(waApkPreview.status).toBe(200);
    const waApkHtml = await waApkPreview.text();
    expect(waApkHtml).toContain('property="og:image"');
    expect(waApkHtml).toContain("/app-icon.jpg");

    // Windows PC download link redirects normal browsers to the dedicated windows-pc release tag
    const winRedirect = await fetch(`${baseUrl}/download/windows.exe`, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
      redirect: "manual",
    });
    expect(winRedirect.status).toBe(302);
    expect(winRedirect.headers.get("location")).toContain("/releases/download/windows-pc/AwwadDownload-PC-Setup.exe");

    // WhatsApp crawler on /download/windows.exe receives the Windows logo Open Graph preview
    const waWinPreview = await fetch(`${baseUrl}/download/windows.exe`, {
      headers: { "User-Agent": "WhatsApp/2.2649.103 W" },
      redirect: "manual",
    });
    expect(waWinPreview.status).toBe(200);
    const waWinHtml = await waWinPreview.text();
    expect(waWinHtml).toContain('property="og:image"');
    expect(waWinHtml).toContain("/app-icon.jpg");
    expect(waWinHtml).toContain("عواد تحميل للكمبيوتر");
  });

  it("protects /api/admin/video-policy with admin JWT and enforces video types on /api/inspect", async () => {
    // Unauthenticated call is strictly rejected
    const unauthRes = await fetch(`${baseUrl}/api/admin/video-policy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories: { music: false } }),
    });
    expect(unauthRes.status).toBe(401);

    // Admin login
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
    });
    expect(loginRes.status).toBe(200);
    const { token } = (await loginRes.json()) as { token: string };

    // Admin disallows music videos
    const saveRes = await fetch(`${baseUrl}/api/admin/video-policy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        enabled: true,
        mode: "blocklist",
        allowVideo: true,
        allowAudio: true,
        categories: {
          religious: true,
          educational: true,
          news: true,
          sports: true,
          comedy: true,
          gaming: true,
          music: false,
          movies: true,
          shorts: true,
          live: true,
        },
      }),
    });
    expect(saveRes.status).toBe(200);

    // Public /api/app-config reflects updated policy immediately
    const cfgRes = await fetch(`${baseUrl}/api/app-config`);
    const cfgData = (await cfgRes.json()) as { videoPolicy: { categories: { music: boolean } } };
    expect(cfgData.videoPolicy.categories.music).toBe(false);

    // /api/inspect blocks music video with policyBlocked: true
    const musicInspect = await fetch(
      `${baseUrl}/api/inspect?url=${encodeURIComponent("https://www.youtube.com/watch?v=song123")}`,
    );
    const musicData = (await musicInspect.json()) as { ok: boolean; policyBlocked?: boolean; matchedCategory?: string };
    expect(musicData.ok).toBe(false);
    expect(musicData.policyBlocked).toBe(true);
    expect(musicData.matchedCategory).toBe("music");

    // /api/inspect still allows Quran video
    const quranInspect = await fetch(
      `${baseUrl}/api/inspect?url=${encodeURIComponent("https://www.youtube.com/watch?v=quran456")}`,
    );
    const quranData = (await quranInspect.json()) as { ok: boolean; title?: string };
    expect(quranData.ok).toBe(true);
    expect(quranData.title).toContain("سورة يس");

    // Admin adds a specific blocked URL and phrase without resending categories -> existing categories stay preserved!
    const partialSave = await fetch(`${baseUrl}/api/admin/video-policy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        blockedUrls: ["https://youtu.be/quran456?si=abc"],
        blockedPhrases: ["عبارة ممنوعة للاختبار"],
      }),
    });
    expect(partialSave.status).toBe(200);
    const partialJson = (await partialSave.json()) as {
      ok: boolean;
      videoPolicy: { categories: { music: boolean }; blockedUrls: string[]; blockedPhrases: string[] };
    };
    expect(partialJson.ok).toBe(true);
    expect(partialJson.videoPolicy.categories.music).toBe(false);
    expect(partialJson.videoPolicy.blockedUrls).toContain("https://youtu.be/quran456?si=abc");
    expect(partialJson.videoPolicy.blockedPhrases).toContain("عبارة ممنوعة للاختبار");

    // Now the specifically blocked URL is rejected immediately by /api/inspect
    const blockedUrlInspect = await fetch(
      `${baseUrl}/api/inspect?url=${encodeURIComponent("https://www.youtube.com/watch?v=quran456")}`,
    );
    const blockedUrlData = (await blockedUrlInspect.json()) as {
      ok: boolean;
      policyBlocked?: boolean;
      policyType?: string;
    };
    expect(blockedUrlData.ok).toBe(false);
    expect(blockedUrlData.policyBlocked).toBe(true);
    expect(blockedUrlData.policyType).toBe("url_blocked");

    // Admin adds allowedUrls & allowedPhrases without resending blockedUrls/categories -> everything preserved!
    const allowSave = await fetch(`${baseUrl}/api/admin/video-policy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        allowedUrls: ["https://youtu.be/song123"],
        allowedPhrases: ["عبارة مسموحة للاختبار"],
      }),
    });
    expect(allowSave.status).toBe(200);
    const allowJson = (await allowSave.json()) as {
      ok: boolean;
      videoPolicy: {
        categories: { music: boolean };
        blockedUrls: string[];
        blockedPhrases: string[];
        allowedUrls: string[];
        allowedPhrases: string[];
      };
    };
    expect(allowJson.ok).toBe(true);
    expect(allowJson.videoPolicy.categories.music).toBe(false);
    expect(allowJson.videoPolicy.blockedUrls).toContain("https://youtu.be/quran456?si=abc");
    expect(allowJson.videoPolicy.blockedPhrases).toContain("عبارة ممنوعة للاختبار");
    expect(allowJson.videoPolicy.allowedUrls).toContain("https://youtu.be/song123");
    expect(allowJson.videoPolicy.allowedPhrases).toContain("عبارة مسموحة للاختبار");

    // Previously category-blocked music video song123 is now allowed via allowedUrls
    const allowedSongInspect = await fetch(
      `${baseUrl}/api/inspect?url=${encodeURIComponent("https://www.youtube.com/watch?v=song123")}`,
    );
    const allowedSongData = (await allowedSongInspect.json()) as { ok: boolean; title?: string };
    expect(allowedSongData.ok).toBe(true);
  });
});
