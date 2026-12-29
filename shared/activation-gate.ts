/**
 * Admin-controlled Phone / WhatsApp Activation Gate.
 *
 * When enabled by the administrator (`activationGate.enabled === true`):
 * - Users register their phone number and contact the admin on WhatsApp.
 * - After the admin approves the request, a unique 6-digit activation code is
 *   generated with a configurable device limit (`maxDevicesPerCode`, e.g. 2 for
 *   phone + PC) and allowed platform scope (`both` | `android` | `windows`).
 * - The admin can also filter which devices appear in the admin panel list:
 *   all (`both`), phones only (`android`), or PCs only (`windows`).
 * - Entering the code activates the device immediately up to `maxDevices`.
 * - The admin can toggle this gate ON or OFF at any time without losing any
 *   settings, ads, or previously activated devices.
 */

export type ActivationStatus = "none" | "pending" | "approved" | "activated" | "blocked";
export type ActivationPlatform = "android" | "windows";
export type ActivationAllowedPlatforms = "both" | "android" | "windows";
export type ActivationAdminFilter = "all" | "android" | "windows";

export type ActivationGateConfig = {
  enabled: boolean;
  adminWhatsapp: string;
  message: string;
  maxDevicesPerCode: number;
  allowedPlatforms: ActivationAllowedPlatforms;
  adminListFilter: ActivationAdminFilter;
};

export type ActivationRequestRecord = {
  deviceId: string;
  phone: string;
  normalizedPhone: string;
  name: string;
  platform: string;
  status: Exclude<ActivationStatus, "none">;
  activationCode?: string;
  maxDevices?: number;
  allowedPlatforms?: ActivationAllowedPlatforms;
  usedDevicesCount?: number;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  activatedAt?: string;
};

export type ActivationCodeDeviceEntry = {
  deviceId: string;
  platform: ActivationPlatform;
  activatedAt: string;
};

export type ActivationCodeRecord = {
  code: string;
  ownerPhone: string;
  normalizedPhone: string;
  ownerName: string;
  maxDevices: number;
  allowedPlatforms: ActivationAllowedPlatforms;
  activatedDevices: ActivationCodeDeviceEntry[];
  status: "active" | "revoked";
  createdAt: string;
  updatedAt: string;
};

export type PublicActivationState = {
  deviceId: string;
  status: ActivationStatus;
  activated: boolean;
  phone: string;
  name: string;
  whatsappContactUrl?: string;
  updatedAt?: string;
};

export const DEFAULT_ACTIVATION_GATE_MESSAGE =
  "التحميل مفعّل للمستخدمين المعتمدين فقط. سجّل رقم هاتفك ثم تواصل مع الإدارة عبر واتساب للحصول على كود التفعيل.";

export const DEFAULT_ACTIVATION_GATE_CONFIG: ActivationGateConfig = {
  enabled: false,
  adminWhatsapp: "00201005352684",
  message: DEFAULT_ACTIVATION_GATE_MESSAGE,
  maxDevicesPerCode: 1,
  allowedPlatforms: "both",
  adminListFilter: "all",
};

function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

export function normalizeActivationPlatform(raw: unknown): ActivationPlatform {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "windows" || s === "win32" || s === "pc" || s === "desktop") return "windows";
  return "android";
}

export function normalizeAllowedPlatforms(raw: unknown): ActivationAllowedPlatforms {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "android" || s === "mobile" || s === "phone") return "android";
  if (s === "windows" || s === "pc" || s === "desktop") return "windows";
  return "both";
}

export function normalizeAdminListFilter(raw: unknown): ActivationAdminFilter {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "android" || s === "mobile" || s === "phone") return "android";
  if (s === "windows" || s === "pc" || s === "desktop") return "windows";
  return "all";
}

export function clampMaxDevices(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(toAsciiDigits(String(raw ?? "")).trim());
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(10, Math.round(n)));
}

export function isPlatformAllowedForCode(
  allowed: ActivationAllowedPlatforms | undefined,
  platform: unknown,
): boolean {
  const scope = normalizeAllowedPlatforms(allowed);
  if (scope === "both") return true;
  return normalizeActivationPlatform(platform) === scope;
}

export function allowedPlatformsLabel(allowed: ActivationAllowedPlatforms | undefined): string {
  const scope = normalizeAllowedPlatforms(allowed);
  if (scope === "android") return "جوال فقط";
  if (scope === "windows") return "كمبيوتر فقط";
  return "جوال وكمبيوتر";
}

export function adminListFilterLabel(filter: ActivationAdminFilter | undefined): string {
  const f = normalizeAdminListFilter(filter);
  if (f === "android") return "جوال فقط";
  if (f === "windows") return "كمبيوتر فقط";
  return "جوال وكمبيوتر";
}

export function maxDevicesLabel(count: number | undefined): string {
  const n = clampMaxDevices(count);
  if (n === 1) return "جهاز واحد";
  if (n === 2) return "جهازان";
  return `${n} أجهزة`;
}

export function normalizePhoneForWhatsApp(raw: string): string {
  let digits = toAsciiDigits(String(raw || "")).replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  // Common local mobile formats: Egypt (010/011/012/015 - 11 digits) & Saudi (05 - 10 digits)
  if (/^01[0125]\d{8}$/.test(digits)) {
    digits = `20${digits.slice(1)}`;
  } else if (/^05\d{8}$/.test(digits)) {
    digits = `966${digits.slice(1)}`;
  }
  if (digits.length < 8 || digits.length > 15) return "";
  return digits;
}

export function sanitizeActivationPhoneDisplay(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return toAsciiDigits(raw)
    .replace(/[^0-9+\-\s()]/g, "")
    .trim()
    .slice(0, 32);
}

export function normalizeActivationGateConfig(raw: unknown): ActivationGateConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_ACTIVATION_GATE_CONFIG };
  }
  const rec = raw as Record<string, unknown>;
  const adminWhatsapp =
    sanitizeActivationPhoneDisplay(rec.adminWhatsapp) || DEFAULT_ACTIVATION_GATE_CONFIG.adminWhatsapp;
  const message =
    typeof rec.message === "string" && rec.message.trim()
      ? rec.message.trim().slice(0, 260)
      : DEFAULT_ACTIVATION_GATE_MESSAGE;
  return {
    enabled: rec.enabled === true,
    adminWhatsapp,
    message,
    maxDevicesPerCode: clampMaxDevices(rec.maxDevicesPerCode),
    allowedPlatforms: normalizeAllowedPlatforms(rec.allowedPlatforms),
    adminListFilter: normalizeAdminListFilter(rec.adminListFilter),
  };
}

export function normalizeActivationCodeInput(raw: unknown): string {
  if (typeof raw !== "string" && typeof raw !== "number") return "";
  return toAsciiDigits(String(raw))
    .replace(/[^\d]/g, "")
    .trim()
    .slice(0, 12);
}

export function shortDeviceCode(deviceId: string): string {
  const clean = String(deviceId || "").trim();
  return clean ? clean.slice(-6).toUpperCase() : "—";
}

export function buildUserToAdminWhatsAppUrl(params: {
  adminWhatsapp: string;
  phone: string;
  name?: string;
  deviceId: string;
  platform?: string;
}): string {
  const target = normalizePhoneForWhatsApp(params.adminWhatsapp);
  if (!target) return "";
  const lines = [
    "مرحبًا إدارة تطبيق عواد تحميل، أرغب في تفعيل التحميل والحصول على كود التفعيل:",
    `• رقم الهاتف: ${params.phone}`,
    params.name ? `• الاسم: ${params.name}` : "",
    `• كود الجهاز: ${shortDeviceCode(params.deviceId)}`,
    params.platform ? `• النوع: ${normalizeActivationPlatform(params.platform) === "windows" ? "كمبيوتر (Windows)" : "جوال (Android)"}` : "",
  ].filter(Boolean);
  return `https://wa.me/${target}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildAdminToUserCodeWhatsAppUrl(params: {
  userPhone: string;
  code: string;
  name?: string;
  deviceId: string;
  maxDevices?: number;
  allowedPlatforms?: ActivationAllowedPlatforms;
}): string {
  const target = normalizePhoneForWhatsApp(params.userPhone);
  if (!target) return "";
  const greeting = params.name ? `مرحبًا ${params.name}،` : "مرحبًا،";
  const maxDevices = clampMaxDevices(params.maxDevices);
  const scope = normalizeAllowedPlatforms(params.allowedPlatforms);
  const scopeNote =
    maxDevices > 1 || scope !== "both"
      ? `صلاحية الكود: ${maxDevicesLabel(maxDevices)} (${allowedPlatformsLabel(scope)})`
      : "";
  const lines = [
    greeting,
    "تمت الموافقة على طلب تفعيل تطبيق عواد تحميل.",
    `كود التفعيل الخاص بك: *${params.code}*`,
    ...(scopeNote ? [scopeNote] : []),
    `كود الجهاز: ${shortDeviceCode(params.deviceId)}`,
    "",
    "أدخل هذا الكود داخل التطبيق لتفعيل التحميل مباشرة.",
  ];
  return `https://wa.me/${target}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function sanitizeActivationRequest(raw: unknown): ActivationRequestRecord | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const deviceId = typeof rec.deviceId === "string" ? rec.deviceId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) : "";
  const phone = sanitizeActivationPhoneDisplay(rec.phone);
  const normalizedPhone = normalizePhoneForWhatsApp(
    typeof rec.normalizedPhone === "string" && rec.normalizedPhone ? rec.normalizedPhone : phone,
  );
  if (!deviceId || !phone || !normalizedPhone) return null;
  const statusRaw = rec.status;
  const status: Exclude<ActivationStatus, "none"> =
    statusRaw === "approved" || statusRaw === "activated" || statusRaw === "blocked" ? statusRaw : "pending";
  const nowIso = new Date().toISOString();
  const activationCode =
    typeof rec.activationCode === "string" && rec.activationCode.trim()
      ? normalizeActivationCodeInput(rec.activationCode)
      : undefined;
  const maxDevices = rec.maxDevices !== undefined ? clampMaxDevices(rec.maxDevices) : undefined;
  const allowedPlatforms =
    rec.allowedPlatforms !== undefined ? normalizeAllowedPlatforms(rec.allowedPlatforms) : undefined;
  return {
    deviceId,
    phone,
    normalizedPhone,
    name: typeof rec.name === "string" ? rec.name.trim().slice(0, 80) : "",
    platform: normalizeActivationPlatform(rec.platform),
    status,
    ...(activationCode ? { activationCode } : {}),
    ...(maxDevices !== undefined ? { maxDevices } : {}),
    ...(allowedPlatforms !== undefined ? { allowedPlatforms } : {}),
    createdAt: typeof rec.createdAt === "string" && rec.createdAt ? rec.createdAt : nowIso,
    updatedAt: typeof rec.updatedAt === "string" && rec.updatedAt ? rec.updatedAt : nowIso,
    ...(typeof rec.approvedAt === "string" && rec.approvedAt ? { approvedAt: rec.approvedAt } : {}),
    ...(typeof rec.activatedAt === "string" && rec.activatedAt ? { activatedAt: rec.activatedAt } : {}),
  };
}

export function sanitizeActivationCodeRecord(raw: unknown): ActivationCodeRecord | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const code = normalizeActivationCodeInput(rec.code);
  const ownerPhone = sanitizeActivationPhoneDisplay(rec.ownerPhone);
  const normalizedPhone = normalizePhoneForWhatsApp(
    typeof rec.normalizedPhone === "string" && rec.normalizedPhone ? rec.normalizedPhone : ownerPhone,
  );
  if (!code || !ownerPhone || !normalizedPhone) return null;
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const activatedDevices: ActivationCodeDeviceEntry[] = [];
  if (Array.isArray(rec.activatedDevices)) {
    for (const entry of rec.activatedDevices) {
      if (typeof entry !== "object" || entry === null) continue;
      const e = entry as Record<string, unknown>;
      const deviceId =
        typeof e.deviceId === "string" ? e.deviceId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) : "";
      if (!deviceId || seen.has(deviceId)) continue;
      seen.add(deviceId);
      activatedDevices.push({
        deviceId,
        platform: normalizeActivationPlatform(e.platform),
        activatedAt: typeof e.activatedAt === "string" && e.activatedAt ? e.activatedAt : nowIso,
      });
    }
  }
  return {
    code,
    ownerPhone,
    normalizedPhone,
    ownerName: typeof rec.ownerName === "string" ? rec.ownerName.trim().slice(0, 80) : "",
    maxDevices: clampMaxDevices(rec.maxDevices),
    allowedPlatforms: normalizeAllowedPlatforms(rec.allowedPlatforms),
    activatedDevices,
    status: rec.status === "revoked" ? "revoked" : "active",
    createdAt: typeof rec.createdAt === "string" && rec.createdAt ? rec.createdAt : nowIso,
    updatedAt: typeof rec.updatedAt === "string" && rec.updatedAt ? rec.updatedAt : nowIso,
  };
}

export function activationStatusLabel(status: ActivationStatus): string {
  switch (status) {
    case "pending":
      return "بانتظار الموافقة";
    case "approved":
      return "تمت الموافقة (بانتظار إدخال الكود)";
    case "activated":
      return "مفعّل";
    case "blocked":
      return "موقوف / مرفوض";
    default:
      return "غير مسجّل";
  }
}
