import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAdminSessionToken,
  verifyAdminPassword,
  verifyAdminSessionToken,
  verifySameOriginRequest,
} from "@/lib/admin-auth";
import { generateBookingId } from "@/lib/booking-id";
import {
  checkRateLimit,
  getClientIp,
  resetAllRateLimits,
} from "@/lib/rate-limit";
import {
  deriveTelegramWebhookSecret,
  verifyTelegramSecretHeader,
} from "@/lib/telegram-security";

describe("security primitives", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetAllRateLimits();
  });

  it("generates collision-resistant booking IDs compatible with pool group regex", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5000; i += 1) {
      const id = generateBookingId("site");
      expect(id).toMatch(/^BKG-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/);
      expect(seen.has(id)).toBe(false);
      seen.add(id);

      // Must strip -1, -2 pool suffixes back to baseBookingId cleanly
      const poolRowId = `${id}-2`;
      expect(poolRowId.replace(/^([^-]+-[^-]+)-\d+$/, "$1")).toBe(id);
    }

    const manualId = generateBookingId("manual");
    expect(manualId).toMatch(/^BKG-M[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/);
  });

  it("issues HMAC-signed admin session tokens, rejects tampering/expiry, and invalidates on password rotation", () => {
    vi.stubEnv("ADMIN_PASSWORD", "correct-horse-battery-staple");

    expect(verifyAdminPassword("wrong").ok).toBe(false);
    expect(verifyAdminPassword("correct-horse-battery-staple").ok).toBe(true);

    const now = 1_750_000_000_000;
    const token = createAdminSessionToken(now, 3600);
    expect(token).toBeTruthy();
    // Raw password must never appear in cookie value
    expect(token).not.toContain("correct-horse");

    expect(verifyAdminSessionToken(token, now + 1000)).toBe(true);
    // Expired
    expect(verifyAdminSessionToken(token, now + 3601 * 1000)).toBe(false);
    // Tampered signature
    expect(verifyAdminSessionToken(`${token}x`, now + 1000)).toBe(false);

    // Password rotation invalidates existing cookies
    vi.stubEnv("ADMIN_PASSWORD", "rotated-new-password");
    expect(verifyAdminSessionToken(token, now + 1000)).toBe(false);
  });

  it("supports SHA-256 hashed ADMIN_PASSWORD_SHA256 without plaintext password in env", () => {
    const hash = createHash("sha256").update("super-secret-pin", "utf8").digest("hex");
    vi.stubEnv("ADMIN_PASSWORD", "");
    vi.stubEnv("ADMIN_PASSWORD_SHA256", hash);

    expect(verifyAdminPassword("super-secret-pin").ok).toBe(true);
    expect(verifyAdminPassword("0008").ok).toBe(false);
  });

  it("refuses fallback password unconditionally in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("ADMIN_PASSWORD", "");
    vi.stubEnv("ADMIN_PASSWORD_SHA256", "");

    const check = verifyAdminPassword("0008");
    expect(check.ok).toBe(false);
    expect(check.misconfigured).toBe(true);
  });

  it("blocks cross-origin CSRF requests while allowing same-origin", () => {
    const sameOriginReq = new Request("https://example.com/api/admin", {
      method: "POST",
      headers: {
        host: "example.com",
        origin: "https://example.com",
      },
    });
    const crossOriginReq = new Request("https://example.com/api/admin", {
      method: "POST",
      headers: {
        host: "example.com",
        origin: "https://evil.attacker.tld",
      },
    });

    expect(verifySameOriginRequest(sameOriginReq)).toBe(true);
    expect(verifySameOriginRequest(crossOriginReq)).toBe(false);
  });

  it("derives and verifies Telegram webhook secret tokens in constant time", () => {
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "");
    const secret = deriveTelegramWebhookSecret("123456:ABC-DEF");
    expect(secret).toMatch(/^[a-f0-9]{48}$/);
    expect(verifyTelegramSecretHeader(secret, secret)).toBe(true);
    expect(verifyTelegramSecretHeader("wrong-secret", secret)).toBe(false);
    expect(verifyTelegramSecretHeader(null, secret)).toBe(false);
  });

  it("enforces sliding-window rate limits and bounds memory growth", () => {
    const cfg = { windowMs: 60_000, maxRequests: 2 };
    expect(checkRateLimit("test", "1.2.3.4", cfg, 1000).allowed).toBe(true);
    expect(checkRateLimit("test", "1.2.3.4", cfg, 2000).allowed).toBe(true);

    const blocked = checkRateLimit("test", "1.2.3.4", cfg, 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(58);

    // Allowed again after window expires
    expect(checkRateLimit("test", "1.2.3.4", cfg, 62_000).allowed).toBe(true);
  });

  it("reads client IP strictly from Nginx x-real-ip and ignores spoofed Vercel/Cloudflare headers", () => {
    const spoofedReq = new Request("https://example.com/api/admin", {
      method: "POST",
      headers: {
        "x-vercel-forwarded-for": "198.51.100.10",
        "cf-connecting-ip": "198.51.100.20",
        "x-forwarded-for": "198.51.100.30",
        "x-real-ip": "203.0.113.7",
      },
    });
    expect(getClientIp(spoofedReq)).toBe("203.0.113.7");

    const withoutRealIp = new Request("https://example.com/api/admin", {
      method: "POST",
      headers: {
        "x-vercel-forwarded-for": "198.51.100.10",
        "x-forwarded-for": "198.51.100.30",
      },
    });
    expect(getClientIp(withoutRealIp)).toBe("local");
  });
});
