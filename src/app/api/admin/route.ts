import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { HALLS, HallId, RENTAL_SETS, SetId } from "@/data/halls";
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionToken,
  verifyAdminPassword,
  verifyAdminSessionToken,
  verifySameOriginRequest,
} from "@/lib/admin-auth";
import {
  cancelBookingWorkflow,
  confirmBookingWorkflow,
  createManualConfirmedBookingWorkflow,
  formatDateRuShort,
} from "@/lib/booking-actions";
import {
  BookingStatus,
  createManualBlock,
  createOrUpdateGuestEvent,
  createVipOffer,
  deleteManualBlock,
  getBookingById,
  getTelegramConfig,
  isPrintPackEnabled,
  isSupabaseConfigured,
  listBookings,
  listManualBlocks,
  listVipOffers,
  setSetting,
} from "@/lib/db";
import { readJsonBodyWithLimit } from "@/lib/http";
import { isGoogleCalendarConfigured } from "@/lib/google-calendar";
import { formatRub, getHallById, getSetById } from "@/lib/pricing";
import {
  checkRateLimit,
  clearRateLimitKey,
  getClientIp,
} from "@/lib/rate-limit";
import {
  autoDiscoverTelegramChatId,
  sendTelegramMessage,
} from "@/lib/telegram";
import { deriveTelegramWebhookSecret } from "@/lib/telegram-security";

const ADMIN_LOGIN_LIMIT = {
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
};

async function isAuthorized(): Promise<boolean> {
  const store = await cookies();
  const val = store.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(val);
}

function maskToken(token: string | null): string {
  if (!token) return "";
  if (token.length <= 12) return "••••••••";
  return `${token.slice(0, 8)}••••••••${token.slice(-4)}`;
}

function computeEndTimeHm(startTime: string, hours: number): string {
  const [hStr, mStr] = (startTime || "09:00").split(":");
  const totalMinutes = Number(hStr) * 60 + Number(mStr || 0) + hours * 60;
  const endH = Math.min(23, Math.floor(totalMinutes / 60));
  const endM = endH === 23 ? 0 : totalMinutes % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

/**
 * Автоматически собирает публичный HTTPS-домен для Telegram Webhook
 * из NEXT_PUBLIC_SITE_URL или заголовков Vercel (x-forwarded-host / host).
 */
function resolveHttpsSiteOrigin(request: Request, fallbackOrigin?: string): string | null {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envUrl && envUrl.startsWith("https://") && !envUrl.includes("localhost")) {
    return envUrl.replace(/\/+$/, "");
  }

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim() || "";
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";

  if (
    host &&
    !host.startsWith("localhost") &&
    !host.startsWith("127.0.0.1") &&
    !host.startsWith("192.168.")
  ) {
    return `${proto === "http" ? "https" : proto}://${host}`;
  }

  if (
    fallbackOrigin &&
    fallbackOrigin.startsWith("https://") &&
    !fallbackOrigin.includes("localhost")
  ) {
    return fallbackOrigin.replace(/\/+$/, "");
  }

  return null;
}

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthorized())) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const [bookings, blocks, vipOffers, tg, printPackEnabled] = await Promise.all([
    listBookings(150),
    listManualBlocks(150),
    listVipOffers(100),
    getTelegramConfig(),
    isPrintPackEnabled(),
  ]);

  return NextResponse.json({
    authenticated: true,
    storageMode: isSupabaseConfigured() ? "supabase" : "memory",
    printPackEnabled,
    bookings,
    blocks,
    vipOffers,
    telegram: {
      configured: Boolean(tg.botToken && tg.chatId),
      maskedToken: maskToken(tg.botToken),
      chatId: tg.chatId ?? "",
    },
    googleCalendar: {
      configured: isGoogleCalendarConfigured(),
    },
  });
}

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const parsedBody = await readJsonBodyWithLimit(request, 64 * 1024);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }
  const body = (
    parsedBody.data && typeof parsedBody.data === "object" && !Array.isArray(parsedBody.data)
      ? parsedBody.data
      : {}
  ) as Record<string, unknown>;
  const store = await cookies();

  if (body.action === "logout") {
    store.delete(ADMIN_COOKIE_NAME);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "login") {
    const clientIp = getClientIp(request);
    const loginLimit = checkRateLimit("admin_login", clientIp, ADMIN_LOGIN_LIMIT);
    if (!loginLimit.allowed) {
      return NextResponse.json(
        {
          error: `Слишком много попыток входа. Повторите через ${loginLimit.retryAfterSeconds} сек.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(loginLimit.retryAfterSeconds) },
        }
      );
    }

    const authCheck = verifyAdminPassword(String(body.password ?? ""));
    if (authCheck.misconfigured) {
      return NextResponse.json(
        {
          error:
            "В переменных окружения сервера не задан ADMIN_PASSWORD (или ADMIN_PASSWORD_SHA256).",
        },
        { status: 503 }
      );
    }
    if (!authCheck.ok) {
      return NextResponse.json(
        { error: "Неверный код доступа" },
        { status: 401 }
      );
    }

    const sessionToken = createAdminSessionToken();
    if (!sessionToken) {
      return NextResponse.json(
        { error: "Ошибка инициализации сессии администратора" },
        { status: 503 }
      );
    }

    clearRateLimitKey("admin_login", clientIp);
    store.set(ADMIN_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: ADMIN_SESSION_TTL_SECONDS,
    });
    return NextResponse.json({ ok: true });
  }

  if (!(await isAuthorized())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 1. Toggle "Полиграфия к утру на стол" block on homepage
  if (body.action === "toggle_print_pack") {
    const enabled = Boolean(body.enabled);
    await setSetting("enable_print_pack", enabled ? "true" : "false");
    revalidatePath("/");
    return NextResponse.json({ ok: true, printPackEnabled: enabled });
  }

  // 2. Create public guest invitation page /event/[slug] from a booking
  if (body.action === "create_guest_event") {
    const bookingId = String(body.bookingId ?? "").trim();
    const booking = await getBookingById(bookingId);
    if (!booking) {
      return NextResponse.json({ error: "Заявка не найдена" }, { status: 404 });
    }

    const hall = HALLS.find((h) => h.id === booking.hallId) ?? HALLS[0];
    const slug =
      booking.eventSlug ||
      `ev-${bookingId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}`;
    const customTitle = String(body.title ?? "").trim();
    const title =
      customTitle ||
      (booking.companyName
        ? `Мероприятие ${booking.companyName}`
        : `Деловая встреча в зале «${hall.name}»`);

    const endTime = computeEndTimeHm(booking.startTime, booking.hours);

    const created = await createOrUpdateGuestEvent({
      slug,
      bookingId: booking.id,
      title,
      hallId: booking.hallId,
      eventDate: booking.date,
      startTime: booking.startTime,
      endTime,
      organizerNote:
        String(body.organizerNote ?? "").trim() ||
        `Ждём вас на ${hall.floor} этаже исторического здания в зале «${hall.name}».`,
    });

    return NextResponse.json({ ok: true, event: created });
  }

  // 3. Create personal VIP offer /offer/[slug]
  if (body.action === "create_vip_offer") {
    const clientName = String(body.clientName ?? "").trim();
    const hallId = (body.hallId ?? "beta") as HallId;
    const customPriceRub = Math.max(
      500,
      Math.round(Number(body.customPriceRub ?? 0))
    );
    const durationLabel = String(body.durationLabel ?? "").trim();
    const comment = String(body.comment ?? "").trim() || null;
    const validUntil = String(body.validUntil ?? "").trim();

    if (!clientName || !durationLabel || !validUntil || !customPriceRub) {
      return NextResponse.json(
        { error: "Заполните имя клиента, пакет, спеццену и срок действия" },
        { status: 400 }
      );
    }

    const randomCode = randomBytes(6).toString("hex");
    const customSlug = String(body.slug ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "");
    const slug = customSlug || `vip-${randomCode}`;

    const offer = await createVipOffer({
      slug,
      clientName,
      hallId: ["alpha", "beta", "maly"].includes(hallId)
        ? hallId
        : "beta",
      durationLabel,
      customPriceRub,
      comment,
      validUntil,
    });

    return NextResponse.json({ ok: true, offer });
  }

  // 4. Auto-detect Chat ID from latest /start sent to the bot (safely handles active Webhook)
  if (body.action === "detect_chat_id") {
    const currentTg = await getTelegramConfig();
    const rawToken = String(body.botToken ?? "").trim();
    const token = rawToken || currentTg.botToken;
    if (!token) {
      return NextResponse.json(
        { error: "Сначала введите токен бота от @BotFather" },
        { status: 400 }
      );
    }

    if (rawToken) {
      await setSetting("telegram_bot_token", rawToken);
    }

    const httpsOrigin = resolveHttpsSiteOrigin(request, String(body.origin ?? ""));
    const discovered = await autoDiscoverTelegramChatId(token, {
      keepWebhookDeleted: !httpsOrigin,
    });

    if (!discovered.ok) {
      const refreshedTg = await getTelegramConfig();
      if (refreshedTg.chatId) {
        return NextResponse.json({
          ok: true,
          chatId: refreshedTg.chatId,
          chatTitle: "Привязан через /start в Telegram",
          maskedToken: maskToken(token),
        });
      }
      return NextResponse.json({ error: discovered.error }, { status: 404 });
    }

    await setSetting("telegram_chat_id", discovered.chatId);

    return NextResponse.json({
      ok: true,
      chatId: discovered.chatId,
      chatTitle: discovered.chatTitle,
      maskedToken: maskToken(token),
    });
  }

  // 5. Save Telegram credentials + auto-discover Chat ID if empty + auto-configure HTTPS webhook
  if (body.action === "save_telegram") {
    const currentTg = await getTelegramConfig();
    const rawToken = String(body.botToken ?? "").trim();
    const nextToken = rawToken || currentTg.botToken || "";
    let nextChatId = String(body.chatId ?? "").trim() || currentTg.chatId || "";

    if (!nextToken) {
      return NextResponse.json(
        { error: "Укажите токен бота от @BotFather" },
        { status: 400 }
      );
    }

    if (rawToken) {
      await setSetting("telegram_bot_token", rawToken);
    }

    const httpsOrigin = resolveHttpsSiteOrigin(request, String(body.origin ?? ""));

    // On localhost, ensure no stale remote webhook blocks dev polling
    if (!httpsOrigin) {
      await fetch(`https://api.telegram.org/bot${nextToken}/deleteWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drop_pending_updates: false }),
      }).catch(() => {});
    }

    // Auto-discover Chat ID if user only pasted token without Chat ID
    if (!nextChatId) {
      const discovered = await autoDiscoverTelegramChatId(nextToken, {
        keepWebhookDeleted: !httpsOrigin,
      });
      if (discovered.ok) {
        nextChatId = discovered.chatId;
      }
    }

    if (!nextChatId) {
      return NextResponse.json({
        ok: true,
        testSent: false,
        webhookSet: false,
        webhookUrl: null,
        chatId: "",
        tgError:
          "Токен сохранён! Теперь откройте @example_booking_bot в Telegram, нажмите «Запустить» (/start) — бот сразу ответит вам и сам привяжет ваш Chat ID.",
        maskedToken: maskToken(nextToken),
      });
    }

    await setSetting("telegram_chat_id", nextChatId);

    let webhookSet = false;
    let webhookUrl: string | null = null;
    if (httpsOrigin) {
      webhookUrl = `${httpsOrigin}/api/telegram/webhook`;
      const webhookPayload: Record<string, string> = {
        url: webhookUrl,
        secret_token: deriveTelegramWebhookSecret(nextToken),
      };

      try {
        const whRes = await fetch(
          `https://api.telegram.org/bot${nextToken}/setWebhook`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(webhookPayload),
          }
        );
        const whJson = await whRes.json();
        webhookSet = Boolean(whJson.ok);
        if (webhookSet) {
          await setSetting("telegram_webhook_secret_enabled", "true").catch(
            () => {}
          );
        }
      } catch {
        webhookSet = false;
      }
    }

    let testSent = false;
    let tgError: string | null = null;
    if (body.sendTest) {
      try {
        const testRes = await fetch(
          `https://api.telegram.org/bot${nextToken}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: nextChatId,
              text: [
                "✅ Площадка — Telegram-уведомления активны!",
                webhookSet && webhookUrl
                  ? `Webhook подключён: ${webhookUrl}`
                  : "Локальный режим: уведомления о заявках, КП и VIP-офферах работают.",
              ].join("\n"),
            }),
          }
        );
        const testJson = await testRes.json();
        testSent = Boolean(testJson.ok);
        if (!testSent) {
          tgError = testJson.description || "Telegram отклонил отправку";
        }
      } catch {
        tgError = "Нет соединения с api.telegram.org";
      }
    }

    return NextResponse.json({
      ok: true,
      testSent,
      webhookSet,
      webhookUrl,
      chatId: nextChatId,
      tgError,
      maskedToken: maskToken(nextToken),
    });
  }

  // 6. Close slot manually (phone booking -> confirmed in DB + Google Calendar)
  if (body.action === "create_manual_booking") {
    const hallId = body.hallId as HallId;
    const date = String(body.date ?? "").trim();
    const validSetIds = RENTAL_SETS.map((s) => s.id);
    const setIds: SetId[] = Array.isArray(body.setIds)
      ? body.setIds.filter((s: unknown): s is SetId =>
          validSetIds.includes(s as SetId)
        )
      : [];
    const customerName = String(body.customerName ?? "").trim();
    const customerPhone = String(body.customerPhone ?? "").trim();
    const note = String(body.note ?? "").trim();
    const addons = Array.isArray(body.addons)
      ? body.addons.map(String)
      : [];

    if (!["alpha", "beta", "maly"].includes(hallId)) {
      return NextResponse.json({ error: "Выберите зал" }, { status: 400 });
    }

    const res = await createManualConfirmedBookingWorkflow(
      {
        hallId,
        date,
        setIds,
        customerName,
        customerPhone,
        addons,
        note,
      },
      "Админ (/admin)"
    );

    if (!res.ok) {
      return NextResponse.json(
        { error: res.userMessage },
        { status: res.conflict ? 409 : 400 }
      );
    }

    // Синхронное уведомление в Telegram (и предупреждение, если календарь не обновился)
    const hall = getHallById(hallId);
    const setsLabel = setIds
      .map((id) => {
        const s = getSetById(id);
        return `${s.shortLabel} (${s.timeLabel})`;
      })
      .join(" + ");
    const totalRub = (res.rows ?? []).reduce((s, r) => s + r.totalRub, 0);

    const tgLines = [
      `📞 Слот закрыт вручную в /admin — ${res.groupId}`,
      `Зал: «${hall.name}»`,
      `Дата и сеты: ${formatDateRuShort(date)} · ${setsLabel}`,
      `Клиент: ${customerName || "Бронь по телефону"}${
        customerPhone ? `, ${customerPhone}` : ""
      }`,
      note ? `Комментарий: ${note}` : null,
      `Расчётная сумма: ${formatRub(totalRub)}`,
      res.calendarWarning
        ? `⚠️ Google Календарь: ${res.calendarWarning}`
        : `📅 Событие добавлено в Google Календарь`,
    ]
      .filter(Boolean)
      .join("\n");

    await sendTelegramMessage(
      tgLines,
      res.groupId
        ? [
            [
              {
                text: "🗑 Отменить бронь",
                callback_data: `ask_cancel:${res.groupId}`,
              },
            ],
          ]
        : undefined
    ).catch(() => {});

    return NextResponse.json({
      ok: true,
      groupId: res.groupId,
      message: res.userMessage,
      calendarWarning: res.calendarWarning,
    });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function PATCH(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }
  if (!(await isAuthorized())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsedBody = await readJsonBodyWithLimit(request, 32 * 1024);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }
  const body = (parsedBody.data ?? {}) as Record<string, unknown>;
  const bookingId = String(body.bookingId ?? "");
  const status = body.status as BookingStatus;

  if (!bookingId || !["confirmed", "cancelled"].includes(status)) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  if (status === "confirmed") {
    const res = await confirmBookingWorkflow(bookingId, "Админ (/admin)");
    if (!res.ok) {
      return NextResponse.json(
        { error: res.userMessage },
        { status: res.conflict ? 409 : 400 }
      );
    }
    if (res.calendarWarning && !res.alreadyConfirmed) {
      await sendTelegramMessage(
        `⚠️ Бронь ${res.groupId} подтверждена через /admin, но Google Календарь не обновился:\n${res.calendarWarning}`
      ).catch(() => {});
    }
    return NextResponse.json({
      ok: true,
      groupId: res.groupId,
      alreadyConfirmed: Boolean(res.alreadyConfirmed),
      message: res.userMessage,
      calendarWarning: res.calendarWarning,
    });
  }

  const res = await cancelBookingWorkflow(bookingId, "Админ (/admin)");
  if (!res.ok) {
    return NextResponse.json({ error: res.userMessage }, { status: 400 });
  }
  if (res.calendarWarning) {
    await sendTelegramMessage(
      `⚠️ Бронь ${res.groupId} отменена через /admin, но при удалении из Google Календаря возникла ошибка:\n${res.calendarWarning}`
    ).catch(() => {});
  }
  return NextResponse.json({
    ok: true,
    groupId: res.groupId,
    message: res.userMessage,
    calendarWarning: res.calendarWarning,
  });
}

export async function PUT(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }
  if (!(await isAuthorized())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsedBody = await readJsonBodyWithLimit(request, 32 * 1024);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }
  const body = (parsedBody.data ?? {}) as Record<string, unknown>;
  const hallId = body.hallId as HallId;
  const date = String(body.date ?? "");
  const startHour = Number(body.startHour);
  const endHour = Number(body.endHour);
  const note = String(body.note ?? "").trim();

  if (
    !["alpha", "beta", "maly"].includes(hallId) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    startHour < 8 ||
    endHour > 23 ||
    endHour <= startHour
  ) {
    return NextResponse.json(
      { error: "Проверьте зал, дату и интервал часов (09:00–23:00)" },
      { status: 400 }
    );
  }

  const created = await createManualBlock({
    hallId,
    date,
    startHour,
    endHour,
    note,
  });
  return NextResponse.json({ ok: true, block: created });
}

export async function DELETE(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }
  if (!(await isAuthorized())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const blockId = Number(searchParams.get("id"));
  if (!blockId) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  await deleteManualBlock(blockId);
  return NextResponse.json({ ok: true });
}
