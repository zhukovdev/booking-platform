import { NextResponse } from "next/server";
import { processTelegramUpdate } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (secret) {
      const headerSecret = request.headers.get(
        "x-telegram-bot-api-secret-token"
      );
      if (headerSecret !== secret) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const update = await request.json();
    await processTelegramUpdate(update);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[TelegramWebhook:Error]", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
