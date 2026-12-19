import { NextResponse } from "next/server";
import { getSetting, getTelegramConfig, setSetting } from "@/lib/db";
import { readJsonBodyWithLimit } from "@/lib/http";
import { processTelegramUpdate } from "@/lib/telegram";
import {
  deriveTelegramWebhookSecret,
  verifyTelegramSecretHeader,
} from "@/lib/telegram-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { botToken } = await getTelegramConfig();
    if (!botToken) {
      return NextResponse.json({ ok: true });
    }

    const expectedSecret = deriveTelegramWebhookSecret(botToken);
    const explicitSecretConfigured = Boolean(
      process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
    );
    const secretEnabledInDb =
      (await getSetting("telegram_webhook_secret_enabled")) === "true";

    const headerSecret = request.headers.get("x-telegram-bot-api-secret-token");

    if (explicitSecretConfigured || secretEnabledInDb) {
      if (!verifyTelegramSecretHeader(headerSecret, expectedSecret)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    } else if (headerSecret) {
      if (!verifyTelegramSecretHeader(headerSecret, expectedSecret)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      await setSetting("telegram_webhook_secret_enabled", "true").catch(
        () => {}
      );
    } else {
      // Transparent one-time upgrade for webhooks registered prior to secret_token enforcement
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim()?.replace(
        /\/+$/,
        ""
      );
      if (
        siteUrl &&
        siteUrl.startsWith("https://") &&
        !siteUrl.includes("localhost")
      ) {
        try {
          const whRes = await fetch(
            `https://api.telegram.org/bot${botToken}/setWebhook`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                url: `${siteUrl}/api/telegram/webhook`,
                secret_token: expectedSecret,
              }),
            }
          );
          const whJson = await whRes.json();
          if (whJson?.ok) {
            await setSetting("telegram_webhook_secret_enabled", "true").catch(
              () => {}
            );
          }
        } catch {
          // Best-effort transparent upgrade
        }
      }
    }

    const parsedBody = await readJsonBodyWithLimit(request, 128 * 1024);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { error: parsedBody.error },
        { status: parsedBody.status }
      );
    }

    if (
      !parsedBody.data ||
      typeof parsedBody.data !== "object" ||
      Array.isArray(parsedBody.data)
    ) {
      return NextResponse.json({ error: "Invalid update" }, { status: 400 });
    }

    await processTelegramUpdate(parsedBody.data as Record<string, unknown>, botToken);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[TelegramWebhook:Error]", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
