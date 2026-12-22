import { NextResponse } from "next/server";
import { checkDatabaseHealth, getTelegramConfig } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const [db, tg] = await Promise.all([
    checkDatabaseHealth(),
    getTelegramConfig(),
  ]);

  const ok = db.configured && db.connected;

  return NextResponse.json(
    {
      ok,
      timestamp: new Date().toISOString(),
      db: {
        connected: db.connected,
      },
      telegram: {
        hasToken: Boolean(tg.botToken),
        hasChatId: Boolean(tg.chatId),
        ready: Boolean(tg.botToken && tg.chatId),
      },
    },
    {
      status: ok ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
