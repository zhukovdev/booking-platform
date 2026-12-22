import { NextResponse } from "next/server";
import { getSetting, getTelegramConfig, setSetting } from "@/lib/db";
import { readJsonBodyWithLimit } from "@/lib/http";
import { TelegramUpdateSchema } from "@/lib/schemas";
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
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json(
          { error: "Telegram bot is not configured" },
          { status: 503 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    const expectedSecret = deriveTelegramWebhookSecret(botToken);
    const headerSecret = request.headers.get("x-telegram-bot-api-secret-token");

    if (process.env.NODE_ENV === "production") {
      if (!verifyTelegramSecretHeader(headerSecret, expectedSecret)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    } else {
      const explicitSecretConfigured = Boolean(
        process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
      );
      const secretEnabledInDb = await getSetting(
        "telegram_webhook_secret_enabled"
      )
        .then((v) => v === "true")
        .catch(() => false);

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
                signal: AbortSignal.timeout(8_000),
              }
            );
            const whJson = await whRes.json();
            if (whJson?.ok) {
              await setSetting("telegram_webhook_secret_enabled", "true").catch(
                () => {}
              );
            }
          } catch {
            // Best-effort transparent upgrade in non-production environment
          }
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

    const parsedUpdate = TelegramUpdateSchema.safeParse(parsedBody.data);
    if (!parsedUpdate.success) {
      return NextResponse.json({ error: "Invalid update" }, { status: 400 });
    }

    await processTelegramUpdate(
      parsedUpdate.data as Record<string, unknown>,
      botToken
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(
      JSON.stringify({
        scope: "api.telegram.webhookError",
        message: err instanceof Error ? err.message : "Unknown error",
      })
    );
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
