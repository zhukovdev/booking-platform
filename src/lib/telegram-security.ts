import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Returns the explicit TELEGRAM_WEBHOOK_SECRET from env if configured,
 * or deterministically derives a 48-char secret token ([a-f0-9]) from the bot token.
 */
export function deriveTelegramWebhookSecret(botToken: string): string {
  const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (explicit) return explicit;

  return createHmac("sha256", botToken.trim())
    .update("bkg-telegram-webhook-secret-v1", "utf8")
    .digest("hex")
    .slice(0, 48);
}

/**
 * Constant-time verification of Telegram's `X-Telegram-Bot-Api-Secret-Token` header.
 */
export function verifyTelegramSecretHeader(
  receivedHeader: string | null | undefined,
  expectedSecret: string
): boolean {
  if (!receivedHeader || !expectedSecret) return false;
  const a = createHash("sha256").update(receivedHeader, "utf8").digest();
  const b = createHash("sha256").update(expectedSecret, "utf8").digest();
  return timingSafeEqual(a, b);
}
