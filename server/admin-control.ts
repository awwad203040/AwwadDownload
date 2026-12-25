import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { appControlStates } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import {
  DEFAULT_APP_CONTROL_CONFIG,
  normalizeAppControlConfig,
  type AppControlConfig,
} from "../shared/app-control";

const DEFAULT_PIN = process.env.ADMIN_PANEL_PIN || "203040";
const DATA_DIR = path.resolve(process.cwd(), ".data");
const FALLBACK_FILE = path.join(DATA_DIR, "app-control.json");

type StoredAdminState = {
  config: AppControlConfig;
  adminPinHash: string;
};

function hashPin(pin: string): string {
  return crypto.createHash("sha256").update(`awadload:${pin.trim()}`).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signingSecret(): string {
  return ENV.cookieSecret || process.env.ADMIN_TOKEN_SECRET || "awadload-local-admin-signing-key";
}

function issueAdminToken(pinHash: string): string {
  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({ exp, ph: pinHash.slice(0, 16) })).toString("base64url");
  const sig = crypto.createHmac("sha256", signingSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string, currentPinHash: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", signingSecret()).update(payload).digest("base64url");
  if (!safeEqual(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: number;
      ph?: string;
    };
    if (!parsed.exp || parsed.exp < Date.now()) return false;
    return parsed.ph === currentPinHash.slice(0, 16);
  } catch {
    return false;
  }
}

let memoryState: StoredAdminState | null = null;

async function readFallbackFile(): Promise<StoredAdminState | null> {
  try {
    const raw = await fs.readFile(FALLBACK_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoredAdminState>;
    return {
      config: normalizeAppControlConfig(parsed.config),
      adminPinHash: typeof parsed.adminPinHash === "string" && parsed.adminPinHash ? parsed.adminPinHash : hashPin(DEFAULT_PIN),
    };
  } catch {
    return null;
  }
}

async function writeFallbackFile(state: StoredAdminState): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(FALLBACK_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Ignore read-only filesystem errors in constrained environments
  }
}

export async function getAdminStoredState(): Promise<StoredAdminState> {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(appControlStates).where(eq(appControlStates.id, 1)).limit(1);
      if (rows.length > 0) {
        const parsed = normalizeAppControlConfig(JSON.parse(rows[0].configJson));
        const loaded: StoredAdminState = {
          config: parsed,
          adminPinHash: rows[0].adminPinHash || hashPin(DEFAULT_PIN),
        };
        memoryState = loaded;
        return loaded;
      }
    } catch {
      // Fallback to file/memory if table is not yet migrated
    }
  }

  if (memoryState) return memoryState;
  const fromFile = await readFallbackFile();
  if (fromFile) {
    memoryState = fromFile;
    return fromFile;
  }

  const initial: StoredAdminState = {
    config: { ...DEFAULT_APP_CONTROL_CONFIG },
    adminPinHash: hashPin(DEFAULT_PIN),
  };
  memoryState = initial;
  return initial;
}

export async function saveAdminStoredState(next: StoredAdminState): Promise<StoredAdminState> {
  const clean: StoredAdminState = {
    config: normalizeAppControlConfig({
      ...next.config,
      updatedAt: new Date().toISOString(),
    }),
    adminPinHash: next.adminPinHash,
  };
  memoryState = clean;
  await writeFallbackFile(clean);

  const db = await getDb();
  if (db) {
    try {
      await db
        .insert(appControlStates)
        .values({
          id: 1,
          configJson: JSON.stringify(clean.config),
          adminPinHash: clean.adminPinHash,
        })
        .onDuplicateKeyUpdate({
          set: {
            configJson: JSON.stringify(clean.config),
            adminPinHash: clean.adminPinHash,
          },
        });
    } catch {
      // Ignore if DB migration hasn't run yet; file & memory remain active
    }
  }
  return clean;
}

async function isAuthorizedRequest(req: Request, state: StoredAdminState): Promise<boolean> {
  const auth = req.header("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (verifyAdminToken(token, state.adminPinHash)) return true;
  }
  const pinHeader = (req.header("x-admin-pin") || "").trim();
  if (pinHeader && safeEqual(hashPin(pinHeader), state.adminPinHash)) {
    return true;
  }
  return false;
}

const ADMIN_WEB_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>لوحة تحكم عواد تحميل</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #f3f6f4; color: #152f35; margin: 0; padding: 20px; }
  .wrap { max-width: 820px; margin: 0 auto; }
  .card { background: #fff; border: 1px solid #dce5df; border-radius: 16px; padding: 18px; margin-bottom: 16px; }
  h1 { margin: 0 0 8px; font-size: 22px; color: #0f6656; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  label { display: block; font-size: 13px; font-weight: 700; margin: 10px 0 4px; }
  input, select, textarea { width: 100%; box-sizing: border-box; padding: 10px; border-radius: 10px; border: 1px solid #cbd8d0; font-size: 14px; }
  button { background: #15866d; color: #fff; border: 0; border-radius: 10px; padding: 10px 16px; font-weight: 700; cursor: pointer; margin-top: 10px; }
  button.danger { background: #b42318; }
  button.secondary { background: #e8f3ee; color: #0f6656; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .ad-item { border: 1px solid #dce5df; border-radius: 12px; padding: 12px; margin-top: 10px; background: #fafcfb; }
  .pill { display: inline-block; padding: 3px 8px; border-radius: 99px; font-size: 11px; font-weight: 700; background: #e8f3ee; color: #0f6656; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>لوحة تحكم المسؤول — عواد تحميل</h1>
    <p id="loginStatus">أدخل رمز دخول المسؤول لإدارة الإعلانات وإعدادات التطبيق بالكامل.</p>
    <div id="loginBox" class="row">
      <input id="pinInput" type="password" placeholder="رمز الدخول (الافتراضي: 203040)" style="max-width:260px" />
      <button onclick="doLogin()">دخول</button>
    </div>
  </div>
  <div id="panel" style="display:none">
    <div class="card">
      <h2>الإعدادات العامة والواجهة</h2>
      <label>اسم التطبيق</label><input id="brandName" />
      <label>الوصف المختصر</label><input id="brandCaption" />
      <label>عنوان الواجهة المختصر</label><input id="heroTitle" />
      <label>شريط التنبيه العلوي (اختياري)</label><input id="noticeText" placeholder="نص التنبيه أو العرض..." />
      <div class="row" style="margin-top:10px">
        <label><input type="checkbox" id="noticeEnabled" style="width:auto" /> تفعيل التنبيه</label>
        <label><input type="checkbox" id="showAdsBanner" style="width:auto" /> إظهار البانر الإعلاني</label>
        <label><input type="checkbox" id="showPlatformsAuth" style="width:auto" /> إظهار تصاريح المنصات</label>
        <label><input type="checkbox" id="maintenanceMode" style="width:auto" /> وضع الصيانة</label>
      </div>
      <div class="row" style="margin-top:8px">
        <strong>المنصات:</strong>
        <label><input type="checkbox" id="pYouTube" style="width:auto" /> YouTube</label>
        <label><input type="checkbox" id="pTikTok" style="width:auto" /> TikTok</label>
        <label><input type="checkbox" id="pInstagram" style="width:auto" /> Instagram</label>
        <label><input type="checkbox" id="pFacebook" style="width:auto" /> Facebook</label>
        <label><input type="checkbox" id="pX" style="width:auto" /> X</label>
      </div>
      <button onclick="saveAll()">حفظ ونشر كل التعديلات</button>
    </div>
    <div class="card">
      <h2>إدارة البانرات الإعلانية والصفحة الخلفية</h2>
      <label>عنوان الإعلان</label><input id="adTitle" placeholder="مثال: خصم 50% على متجر..." />
      <label>الوصف القصير (في الشريط العلوي)</label><input id="adSub" placeholder="تفاصيل الإعلان المختصرة" />
      <label>النص الكامل للإعلان (في الصفحة الخلفية)</label><textarea id="adFullDesc" rows="3" placeholder="تفاصيل العرض والمميزات والشروط..."></textarea>
      <label>اسم المعلن (اختياري)</label><input id="adAdv" placeholder="اسم الشركة أو المتجر" />
      <label>كود الخصم (اختياري)</label><input id="adCode" placeholder="AWWAD20" />
      <label>رقم التواصل / واتساب (اختياري)</label><input id="adPhone" placeholder="+9665..." />
      <label>نص الزر</label><input id="adCta" placeholder="عرض الإعلان / افتح العرض" />
      <label>رابط الإعلان</label><input id="adUrl" placeholder="https://..." />
      <label>رفع صورة / بنر من الجهاز (للمتاجر والمؤسسات)</label>
      <div class="row">
        <input type="file" id="adBannerFile" accept="image/*" style="max-width:300px" />
        <button type="button" class="secondary" onclick="uploadMedia('adBannerFile','adBanners',true)">رفع وإضافة للبنرات</button>
      </div>
      <label>روابط صور البنرات (سطر لكل رابط)</label><textarea id="adBanners" rows="2" placeholder="https://.../banner1.jpg&#10;https://.../banner2.jpg"></textarea>
      <label>رفع فلاش / فيديو أو GIF من الجهاز</label>
      <div class="row">
        <input type="file" id="adFlashFile" accept="video/*,image/gif,image/webp" style="max-width:300px" />
        <button type="button" class="secondary" onclick="uploadMedia('adFlashFile','adFlash',false)">رفع ملف الفلاش</button>
      </div>
      <label>رابط الفلاش / الفيديو الدعائي أو GIF (اختياري)</label><input id="adFlash" placeholder="https://.../promo.mp4 أو .gif" />
      <div class="row" style="margin-top:8px">
        <select id="adColor" style="max-width:160px">
          <option value="#0F5C4E">أخضر داكن</option>
          <option value="#1E3A8A">كحلي</option>
          <option value="#6D28D9">بنفسجي</option>
          <option value="#B45309">ذهبي</option>
          <option value="#991B1B">أحمر</option>
        </select>
        <select id="adPlace" style="max-width:150px">
          <option value="top">أعلى الواجهة</option>
          <option value="bottom">أسفل الواجهة</option>
        </select>
        <select id="adFlashStyle" style="max-width:160px">
          <option value="pulse">فلاش نبضي</option>
          <option value="neon">نيون متوهج</option>
          <option value="ticker">شريط متحرك</option>
          <option value="none">ثابت</option>
        </select>
        <select id="adOpenMode" style="max-width:190px">
          <option value="landing">فتح الصفحة الخلفية للإعلان</option>
          <option value="direct">فتح الرابط مباشرة</option>
        </select>
      </div>
      <button onclick="addAd()">إضافة الإعلان ونشره</button>
      <div id="adsList"></div>
    </div>
  </div>
</div>
<script>
let token = "", state = null;
async function doLogin() {
  const pin = document.getElementById("pinInput").value.trim();
  const r = await fetch("/api/admin/login", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ pin }) });
  if (!r.ok) { alert("رمز الدخول غير صحيح"); return; }
  const data = await r.json();
  token = data.token; state = data.config;
  document.getElementById("loginBox").style.display = "none";
  document.getElementById("panel").style.display = "block";
  document.getElementById("loginStatus").textContent = "تم تسجيل الدخول بنجاح ✓";
  render();
}
function render() {
  if (!state) return;
  document.getElementById("brandName").value = state.brandName || "";
  document.getElementById("brandCaption").value = state.brandCaption || "";
  document.getElementById("heroTitle").value = state.heroTitle || "";
  document.getElementById("noticeText").value = state.noticeText || "";
  document.getElementById("noticeEnabled").checked = !!state.noticeEnabled;
  document.getElementById("showAdsBanner").checked = state.showAdsBanner !== false;
  document.getElementById("showPlatformsAuth").checked = state.showPlatformsAuth !== false;
  document.getElementById("maintenanceMode").checked = !!state.maintenanceMode;
  ["YouTube","TikTok","Instagram","Facebook","X"].forEach(p => {
    document.getElementById("p"+p).checked = state.enabledPlatforms?.[p] !== false;
  });
  const list = document.getElementById("adsList");
  list.innerHTML = (state.ads || []).map((ad, i) =>
    '<div class="ad-item"><div class="row" style="justify-content:space-between"><strong>' + ad.title + '</strong><span class="pill">' + (ad.isActive ? 'مفعّل' : 'متوقف') + ' · ' + (ad.clicks||0) + ' نقرة</span></div>' +
    '<div style="font-size:12px;color:#555;margin:4px 0">' + (ad.subtitle||'') + '</div>' +
    '<div class="row"><button class="secondary" onclick="toggleAd(' + i + ')">' + (ad.isActive ? 'إيقاف' : 'تفعيل') + '</button>' +
    '<button class="danger" onclick="deleteAd(' + i + ')">حذف</button></div></div>'
  ).join("");
}
async function uploadMedia(inputId, targetId, append) {
  const input = document.getElementById(inputId);
  const file = input.files && input.files[0];
  if (!file) return alert("اختر ملفًا أولًا");
  const reader = new FileReader();
  reader.onload = async () => {
    const resStr = String(reader.result || "");
    const base64 = resStr.includes(",") ? resStr.split(",")[1] : resStr;
    const r = await fetch("/api/admin/upload-media", {
      method: "POST",
      headers: {"Content-Type":"application/json", "Authorization": "Bearer " + token},
      body: JSON.stringify({ filename: file.name, mimeType: file.type, dataBase64: base64 })
    });
    if (!r.ok) return alert("تعذر رفع الملف");
    const data = await r.json();
    const target = document.getElementById(targetId);
    if (append) {
      target.value = (target.value.trim() ? target.value.trim() + "\\n" : "") + data.url;
    } else {
      target.value = data.url;
    }
    input.value = "";
    alert("تم رفع الملف بنجاح ✓");
  };
  reader.readAsDataURL(file);
}
async function saveAll() {
  state.brandName = document.getElementById("brandName").value;
  state.brandCaption = document.getElementById("brandCaption").value;
  state.heroTitle = document.getElementById("heroTitle").value;
  state.noticeText = document.getElementById("noticeText").value;
  state.noticeEnabled = document.getElementById("noticeEnabled").checked;
  state.showAdsBanner = document.getElementById("showAdsBanner").checked;
  state.showPlatformsAuth = document.getElementById("showPlatformsAuth").checked;
  state.maintenanceMode = document.getElementById("maintenanceMode").checked;
  ["YouTube","TikTok","Instagram","Facebook","X"].forEach(p => {
    state.enabledPlatforms[p] = document.getElementById("p"+p).checked;
  });
  const r = await fetch("/api/admin/state", { method: "PUT", headers: {"Content-Type":"application/json", "Authorization": "Bearer " + token}, body: JSON.stringify(state) });
  if (r.ok) { state = await r.json(); render(); alert("تم الحفظ والنشر بنجاح ✓"); }
}
async function addAd() {
  const title = document.getElementById("adTitle").value.trim();
  if (!title) return alert("اكتب عنوان الإعلان");
  const banners = document.getElementById("adBanners").value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  state.ads = state.ads || [];
  state.ads.unshift({
    id: "ad-" + Date.now(),
    title,
    subtitle: document.getElementById("adSub").value.trim(),
    fullDescription: document.getElementById("adFullDesc").value.trim(),
    advertiserName: document.getElementById("adAdv").value.trim(),
    promoCode: document.getElementById("adCode").value.trim(),
    contactPhone: document.getElementById("adPhone").value.trim(),
    ctaText: document.getElementById("adCta").value.trim() || "عرض الإعلان",
    targetUrl: document.getElementById("adUrl").value.trim(),
    imageUrl: banners[0] || "",
    banners,
    flashMediaUrl: document.getElementById("adFlash").value.trim(),
    flashStyle: document.getElementById("adFlashStyle").value,
    openMode: document.getElementById("adOpenMode").value,
    badgeText: "إعلان",
    accentColor: document.getElementById("adColor").value,
    placement: document.getElementById("adPlace").value,
    isActive: true,
    clicks: 0
  });
  ["adTitle","adSub","adFullDesc","adAdv","adCode","adPhone","adUrl","adBanners","adFlash"].forEach(id => {
    document.getElementById(id).value = "";
  });
  await saveAll();
}
async function toggleAd(i) { state.ads[i].isActive = !state.ads[i].isActive; await saveAll(); }
async function deleteAd(i) { state.ads.splice(i, 1); await saveAll(); }
</script>
</body>
</html>`;

const MEDIA_DIR = path.join(DATA_DIR, "ad-media");
const ALLOWED_MEDIA_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".m4v", ".webm"]);
const MEDIA_MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
};

export function registerAdminControlRoutes(app: Express): void {
  app.get("/api/app-config", async (_req: Request, res: Response) => {
    const state = await getAdminStoredState();
    res.json(state.config);
  });

  app.post("/api/ad-click/:id", async (req: Request, res: Response) => {
    const id = req.params.id;
    const state = await getAdminStoredState();
    const updatedAds = state.config.ads.map((ad) =>
      ad.id === id ? { ...ad, clicks: ad.clicks + 1 } : ad,
    );
    await saveAdminStoredState({
      ...state,
      config: { ...state.config, ads: updatedAds },
    });
    res.json({ ok: true });
  });

  app.post("/api/admin/login", async (req: Request, res: Response) => {
    const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
    const state = await getAdminStoredState();
    if (!pin || !safeEqual(hashPin(pin), state.adminPinHash)) {
      res.status(401).json({ error: "رمز الدخول غير صحيح" });
      return;
    }
    res.json({
      token: issueAdminToken(state.adminPinHash),
      config: state.config,
    });
  });

  app.get("/api/admin/state", async (req: Request, res: Response) => {
    const state = await getAdminStoredState();
    if (!(await isAuthorizedRequest(req, state))) {
      res.status(401).json({ error: "غير مصرح" });
      return;
    }
    res.json(state.config);
  });

  app.put("/api/admin/state", async (req: Request, res: Response) => {
    const state = await getAdminStoredState();
    if (!(await isAuthorizedRequest(req, state))) {
      res.status(401).json({ error: "غير مصرح" });
      return;
    }
    const saved = await saveAdminStoredState({
      ...state,
      config: normalizeAppControlConfig(req.body),
    });
    res.json(saved.config);
  });

  app.post("/api/admin/upload-media", async (req: Request, res: Response) => {
    const state = await getAdminStoredState();
    if (!(await isAuthorizedRequest(req, state))) {
      res.status(401).json({ error: "غير مصرح" });
      return;
    }
    const rawName = typeof req.body?.filename === "string" ? req.body.filename : "banner.jpg";
    const dataBase64 = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64.trim() : "";
    if (!dataBase64) {
      res.status(400).json({ error: "لا توجد بيانات للملف" });
      return;
    }
    const extRaw = path.extname(rawName).toLowerCase();
    const ext = ALLOWED_MEDIA_EXTS.has(extRaw) ? extRaw : ".jpg";
    const buf = Buffer.from(dataBase64.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buf.length === 0 || buf.length > 18 * 1024 * 1024) {
      res.status(400).json({ error: "حجم الملف يجب أن يكون أقل من 18 ميجابايت" });
      return;
    }
    await fs.mkdir(MEDIA_DIR, { recursive: true });
    const fileId = `banner-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}${ext}`;
    await fs.writeFile(path.join(MEDIA_DIR, fileId), buf);
    const proto = (req.header("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
    const host = (req.header("x-forwarded-host") || req.get("host") || "").split(",")[0].trim();
    const url = host ? `${proto}://${host}/ad-media/${fileId}` : `/ad-media/${fileId}`;
    res.json({ ok: true, url, filename: fileId });
  });

  app.get("/ad-media/:filename", async (req: Request, res: Response) => {
    const name = path.basename(req.params.filename || "");
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
      res.status(400).end();
      return;
    }
    const filePath = path.join(MEDIA_DIR, name);
    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(name).toLowerCase();
      res.setHeader("Content-Type", MEDIA_MIME_MAP[ext] || "application/octet-stream");
      res.setHeader("Cache-Control", "public, max-age=31536000");
      res.send(data);
    } catch {
      res.status(404).end();
    }
  });

  app.put("/api/admin/pin", async (req: Request, res: Response) => {
    const state = await getAdminStoredState();
    const currentPin = typeof req.body?.currentPin === "string" ? req.body.currentPin.trim() : "";
    const newPin = typeof req.body?.newPin === "string" ? req.body.newPin.trim() : "";
    const authedByToken = await isAuthorizedRequest(req, state);
    if (!authedByToken && (!currentPin || !safeEqual(hashPin(currentPin), state.adminPinHash))) {
      res.status(401).json({ error: "رمز الدخول الحالي غير صحيح" });
      return;
    }
    if (newPin.length < 4 || newPin.length > 24) {
      res.status(400).json({ error: "يجب أن يكون الرمز الجديد من 4 إلى 24 خانة" });
      return;
    }
    const newHash = hashPin(newPin);
    const saved = await saveAdminStoredState({
      ...state,
      adminPinHash: newHash,
    });
    res.json({
      ok: true,
      token: issueAdminToken(saved.adminPinHash),
    });
  });

  app.get("/admin", (_req: Request, res: Response) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(ADMIN_WEB_HTML);
  });
}
