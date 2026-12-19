import { NextResponse } from "next/server";
import { checkSupabaseHealth, getTelegramConfig } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const [supabase, tg] = await Promise.all([
    checkSupabaseHealth(),
    getTelegramConfig(),
  ]);

  return NextResponse.json({
    ok: supabase.connected || !supabase.configured,
    timestamp: new Date().toISOString(),
    supabase,
    telegram: {
      hasToken: Boolean(tg.botToken),
      hasChatId: Boolean(tg.chatId),
      ready: Boolean(tg.botToken && tg.chatId),
    },
  });
}
