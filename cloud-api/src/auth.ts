import crypto from "node:crypto";

export type AdminAuthEnv = {
  adminEmail: string;
  adminPasswordHash?: string;
  adminPassword?: string;
  tokenSecret: string;
  tokenTtlSeconds: number;
};

export function safeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashAdminPassword(password: string, saltHex = crypto.randomBytes(16).toString("hex")): string {
  const derived = crypto.scryptSync(password, saltHex, 64).toString("hex");
  return `scrypt$${saltHex}$${derived}`;
}

export function isAdminAuthConfigured(env: AdminAuthEnv): boolean {
  return Boolean(env.adminEmail.trim() && (env.adminPasswordHash?.trim() || env.adminPassword?.trim()) && env.tokenSecret.trim());
}

export function verifyAdminCredentials(email: string, password: string, env: AdminAuthEnv): boolean {
  if (!isAdminAuthConfigured(env)) return false;
  const cleanEmail = email.trim().toLowerCase();
  const expectedEmail = env.adminEmail.trim().toLowerCase();
  if (!cleanEmail || !password) return false;
  const emailOk = safeEqualStr(cleanEmail, expectedEmail);

  let passOk = false;
  const storedHash = env.adminPasswordHash?.trim() || "";
  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length === 3 && parts[1] && parts[2]) {
      try {
        const derived = crypto.scryptSync(password, parts[1], 64).toString("hex");
        passOk = safeEqualStr(derived, parts[2]);
      } catch {
        passOk = false;
      }
    }
  } else if (env.adminPassword) {
    const a = crypto.createHash("sha256").update(password).digest("hex");
    const b = crypto.createHash("sha256").update(env.adminPassword).digest("hex");
    passOk = safeEqualStr(a, b);
  }

  return emailOk && passOk;
}

export function issueAdminJwt(
  email: string,
  secret: string,
  ttlSeconds = 12 * 3600,
  nowMs = Date.now(),
): { token: string; expiresAt: string } {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.max(1, Math.floor(ttlSeconds));
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: email.trim().toLowerCase(),
      role: "admin",
      iat,
      exp,
    }),
  ).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const sig = crypto.createHmac("sha256", secret).update(signingInput).digest("base64url");
  return {
    token: `${signingInput}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAdminJwt(
  token: string,
  expectedEmail: string,
  secret: string,
  nowMs = Date.now(),
): { ok: true; email: string; exp: number } | { ok: false; reason: string } {
  if (!token || !expectedEmail || !secret) {
    return { ok: false, reason: "missing" };
  }
  const parts = token.trim().split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [headerB64, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest("base64url");
  if (!safeEqualStr(sigB64, expectedSig)) {
    return { ok: false, reason: "invalid_signature" };
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      sub?: string;
      role?: string;
      exp?: number;
    };
    if (payload.role !== "admin") return { ok: false, reason: "invalid_role" };
    if (!payload.sub || !safeEqualStr(payload.sub.toLowerCase(), expectedEmail.trim().toLowerCase())) {
      return { ok: false, reason: "invalid_subject" };
    }
    const nowSec = Math.floor(nowMs / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
      return { ok: false, reason: "expired" };
    }
    return { ok: true, email: payload.sub, exp: payload.exp };
  } catch {
    return { ok: false, reason: "invalid_payload" };
  }
}

export class LoginAttemptLimiter {
  private readonly buckets = new Map<string, number[]>();
  constructor(
    private readonly maxAttempts = 5,
    private readonly windowMs = 15 * 60 * 1000,
  ) {}

  check(key: string, nowMs = Date.now()): { allowed: boolean; remainingAttempts: number; retryAfterSeconds: number } {
    const recent = (this.buckets.get(key) || []).filter((t) => nowMs - t < this.windowMs);
    this.buckets.set(key, recent);
    if (recent.length >= this.maxAttempts) {
      const oldest = recent[0] ?? nowMs;
      const retryMs = Math.max(1000, this.windowMs - (nowMs - oldest));
      return {
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds: Math.ceil(retryMs / 1000),
      };
    }
    return {
      allowed: true,
      remainingAttempts: this.maxAttempts - recent.length,
      retryAfterSeconds: 0,
    };
  }

  recordFailure(key: string, nowMs = Date.now()): { remainingAttempts: number; locked: boolean; retryAfterSeconds: number } {
    const recent = (this.buckets.get(key) || []).filter((t) => nowMs - t < this.windowMs);
    recent.push(nowMs);
    this.buckets.set(key, recent);
    if (this.buckets.size > 500) {
      const first = this.buckets.keys().next().value;
      if (first) this.buckets.delete(first);
    }
    const status = this.check(key, nowMs);
    return {
      remainingAttempts: status.remainingAttempts,
      locked: !status.allowed,
      retryAfterSeconds: status.retryAfterSeconds,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}
