/**
 * Admin-controlled Phone / WhatsApp Activation Gate.
 *
 * When enabled by the administrator (`activationGate.enabled === true`):
 * - Users must register their phone number and contact the admin on WhatsApp.
 * - After the admin approves the request in the admin panel, a unique 6-digit
 *   activation code is generated along with a ready-to-send WhatsApp link
 *   addressed to the user's phone number.
 * - Entering the code in the app permanently activates downloading on that device.
 * - The admin can toggle this gate ON or OFF at any time without losing any
 *   settings, ads, or previously activated devices.
 */

export type ActivationStatus = "none" | "pending" | "approved" | "activated" | "blocked";

export type ActivationGateConfig = {
  enabled: boolean;
  adminWhatsapp: string;
  message: string;
};

export type ActivationRequestRecord = {
  deviceId: string;
  phone: string;
  normalizedPhone: string;
  name: string;
  platform: string;
  status: Exclude<ActivationStatus, "none">;
  activationCode?: string;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  activatedAt?: string;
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
};

function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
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
    params.platform ? `• النوع: ${params.platform === "windows" ? "كمبيوتر (Windows)" : "جوال (Android)"}` : "",
  ].filter(Boolean);
  return `https://wa.me/${target}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildAdminToUserCodeWhatsAppUrl(params: {
  userPhone: string;
  code: string;
  name?: string;
  deviceId: string;
}): string {
  const target = normalizePhoneForWhatsApp(params.userPhone);
  if (!target) return "";
  const greeting = params.name ? `مرحبًا ${params.name}،` : "مرحبًا،";
  const lines = [
    greeting,
    "تمت الموافقة على طلب تفعيل تطبيق عواد تحميل.",
    `كود التفعيل الخاص بك: *${params.code}*`,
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
  return {
    deviceId,
    phone,
    normalizedPhone,
    name: typeof rec.name === "string" ? rec.name.trim().slice(0, 80) : "",
    platform: typeof rec.platform === "string" && rec.platform.trim() ? rec.platform.trim().slice(0, 24) : "android",
    status,
    ...(activationCode ? { activationCode } : {}),
    createdAt: typeof rec.createdAt === "string" && rec.createdAt ? rec.createdAt : nowIso,
    updatedAt: typeof rec.updatedAt === "string" && rec.updatedAt ? rec.updatedAt : nowIso,
    ...(typeof rec.approvedAt === "string" && rec.approvedAt ? { approvedAt: rec.approvedAt } : {}),
    ...(typeof rec.activatedAt === "string" && rec.activatedAt ? { activatedAt: rec.activatedAt } : {}),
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
