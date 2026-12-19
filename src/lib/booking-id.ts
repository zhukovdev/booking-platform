import { randomBytes } from "node:crypto";

/**
 * Unambiguous Crockford-style Base32 alphabet (32 symbols: excludes 0, O, 1, I, L)
 * 8 symbols = 32^8 (~1.1 * 10^12 combinations) with zero internal hyphens,
 * keeping full compatibility with multi-pool suffix stripping (`SH8-XXXXXXXX-1` -> `SH8-XXXXXXXX`)
 * and Telegram's 64-byte `callback_data` limit.
 */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateBookingId(kind: "site" | "manual" = "site"): string {
  const bytes = randomBytes(8);
  let token = "";
  for (let i = 0; i < 8; i += 1) {
    token += ALPHABET[bytes[i] & 31];
  }
  return kind === "manual" ? `SH8-M${token}` : `SH8-${token}`;
}
