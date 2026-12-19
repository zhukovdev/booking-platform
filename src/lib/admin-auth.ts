import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isSupabaseConfigured } from "@/lib/supabase";

export const ADMIN_COOKIE_NAME = "sh8_admin_auth";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const DEV_ONLY_DEMO_PASSWORD = "demo-admin";

function sha256Buffer(input: string): Buffer {
  return createHash("sha256").update(input, "utf8").digest();
}

function getExpectedPasswordDigest(): Buffer | null {
  const configuredHash = process.env.ADMIN_PASSWORD_SHA256?.trim();
  if (configuredHash && /^[a-fA-F0-9]{64}$/.test(configuredHash)) {
    return Buffer.from(configuredHash.toLowerCase(), "hex");
  }

  const configuredPassword = process.env.ADMIN_PASSWORD?.trim();
  if (configuredPassword) {
    return sha256Buffer(configuredPassword);
  }

  // Never allow a fallback password in production when Supabase is connected
  if (process.env.NODE_ENV === "production" && isSupabaseConfigured()) {
    return null;
  }

  // Local dev / memory-only demo fallback
  if (process.env.NODE_ENV !== "production") {
    return sha256Buffer(DEV_ONLY_DEMO_PASSWORD);
  }

  return null;
}

function getSessionSigningKey(): Buffer | null {
  const expectedDigest = getExpectedPasswordDigest();
  if (!expectedDigest) return null;

  const explicitSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  const keyMaterial = explicitSecret
    ? Buffer.concat([sha256Buffer(explicitSecret), expectedDigest])
    : expectedDigest;

  return createHmac("sha256", keyMaterial)
    .update("sh8-admin-session-signing-key-v1", "utf8")
    .digest();
}

export function verifyAdminPassword(candidate: string): {
  ok: boolean;
  misconfigured: boolean;
} {
  const expectedDigest = getExpectedPasswordDigest();
  if (!expectedDigest) {
    return { ok: false, misconfigured: true };
  }

  const candidateDigest = sha256Buffer(candidate);
  const ok = timingSafeEqual(candidateDigest, expectedDigest);
  return { ok, misconfigured: false };
}

export function createAdminSessionToken(
  nowMs: number = Date.now(),
  ttlSeconds: number = ADMIN_SESSION_TTL_SECONDS
): string | null {
  const signingKey = getSessionSigningKey();
  if (!signingKey) return null;

  const expiresAtSec = Math.floor(nowMs / 1000) + ttlSeconds;
  const nonce = randomBytes(16).toString("hex");
  const payload = `v1.${expiresAtSec}.${nonce}`;
  const sig = createHmac("sha256", signingKey)
    .update(payload, "utf8")
    .digest("base64url");

  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(
  token: string | undefined | null,
  nowMs: number = Date.now()
): boolean {
  if (!token) return false;

  const signingKey = getSessionSigningKey();
  if (!signingKey) return false;

  const parts = token.split(".");
  if (parts.length !== 4) return false;

  const [version, expStr, nonce, providedSig] = parts;
  if (version !== "v1") return false;
  if (!/^\d{10,12}$/.test(expStr)) return false;
  if (!/^[a-f0-9]{32}$/.test(nonce)) return false;
  if (!providedSig || providedSig.length > 64) return false;

  const expiresAtSec = Number(expStr);
  if (!Number.isFinite(expiresAtSec) || expiresAtSec * 1000 <= nowMs) {
    return false;
  }

  const payload = `${version}.${expStr}.${nonce}`;
  const expectedSig = createHmac("sha256", signingKey)
    .update(payload, "utf8")
    .digest("base64url");

  const a = sha256Buffer(providedSig);
  const b = sha256Buffer(expectedSig);
  return timingSafeEqual(a, b);
}

/**
 * Defense-in-depth CSRF check for state-mutating cookie-authenticated requests.
 */
export function verifySameOriginRequest(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    // Non-browser or same-origin requests without Origin; SameSite=Strict protects cookies
    return true;
  }

  let originHost: string;
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    return false;
  }

  const allowedHosts = new Set<string>();

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedHost) allowedHosts.add(forwardedHost);

  const host = request.headers.get("host")?.trim().toLowerCase();
  if (host) allowedHosts.add(host);

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      allowedHosts.add(new URL(siteUrl).host.toLowerCase());
    } catch {
      // Ignore malformed NEXT_PUBLIC_SITE_URL
    }
  }

  if (allowedHosts.size === 0) return true;
  return allowedHosts.has(originHost);
}
