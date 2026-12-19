/**
 * В локальном dev-режиме (localhost) внешние серверы Telegram не могут достучаться до Webhook,
 * поэтому запускаем лёгкий фоновый поллер (раз в 2.5 сек), если активного Webhook на боте нет.
 * На Vercel (NODE_ENV === "production") этот поллер НЕ запускается — там работает /api/telegram/webhook.
 */
declare global {
  // eslint-disable-next-line no-var
  var __sh8TelegramDevPollerStarted: boolean | undefined;
}

export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  if (process.env.NODE_ENV !== "development") return;
  if (globalThis.__sh8TelegramDevPollerStarted) return;
  globalThis.__sh8TelegramDevPollerStarted = true;

  const { getTelegramConfig } = await import("@/lib/db");
  const { processTelegramUpdate } = await import("@/lib/telegram");

  let offset = 0;
  let polling = false;

  setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const { botToken } = await getTelegramConfig();
      if (!botToken) return;

      const res = await fetch(
        `https://api.telegram.org/bot${botToken}/getUpdates?offset=${offset}&timeout=0`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!json.ok || !Array.isArray(json.result)) return;

      for (const upd of json.result) {
        offset = Math.max(offset, Number(upd.update_id) + 1);
        await processTelegramUpdate(upd, botToken);
      }
    } catch {
      // Ignore transient network errors in dev poller
    } finally {
      polling = false;
    }
  }, 2500);
}
