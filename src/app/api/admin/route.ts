import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { HALLS } from "@/data/halls";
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
  DatabaseOperationError,
  ManualBlockConflictError,
  createManualBlock,
  createOrUpdateGuestEvent,
  createVipOffer,
  deleteManualBlock,
  getBookingById,
  getTelegramConfig,
  getVipOfferBySlug,
  isPrintPackEnabled,
  listBookings,
  listManualBlocks,
  listVipOffers,
  setSetting,
} from "@/lib/db";
import { isGoogleCalendarConfigured } from "@/lib/google-calendar";
import { isGoogleSheetsConfigured } from "@/lib/google-sheets";
import { readJsonBodyWithLimit } from "@/lib/http";
import { formatRub, getHallById, getSetById } from "@/lib/pricing";
import {
  checkRateLimit,
  clearRateLimitKey,
  getClientIp,
} from "@/lib/rate-limit";
import {
  AdminDeleteBlockQuerySchema,
  AdminPatchBookingSchema,
  AdminPostActionSchema,
  AdminPutManualBlockSchema,
  isNotPastMoscowDate,
} from "@/lib/schemas";
import {
  autoDiscoverTelegramChatId,
  sendTelegramMessage,
} from "@/lib/telegram";
import { deriveTelegramWebhookSecret } from "@/lib/telegram-security";

const ADMIN_LOGIN_LIMIT = {
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
};
const TELEGRAM_ADMIN_TIMEOUT_MS = 8_000;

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

function resolveHttpsSiteOrigin(
  request: Request,
  fallbackOrigin?: string
): string | null {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (
    envUrl &&
    envUrl.startsWith("https://") &&
    !envUrl.includes("localhost")
  ) {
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

  try {
    const [bookings, blocks, vipOffers, tg, printPackEnabled] =
      await Promise.all([
        listBookings(150),
        listManualBlocks(150),
        listVipOffers(100),
        getTelegramConfig(),
        isPrintPackEnabled(),
      ]);

    return NextResponse.json({
      authenticated: true,
      storageMode: "postgres",
      printPackEnabled,
      bookings,
      blocks,
      vipOffers,
      telegram: {
        configured: Boolean(tg.botToken && tg.chatId),
        hasEnvToken: Boolean(tg.botToken),
        maskedToken: maskToken(tg.botToken),
        chatId: tg.chatId ?? "",
      },
      googleCalendar: {
        configured: isGoogleCalendarConfigured(),
      },
      googleSheets: {
        configured: isGoogleSheetsConfigured(),
      },
    });
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        { error: "База данных PostgreSQL временно недоступна" },
        { status: 503 }
      );
    }
    throw err;
  }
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

  const parsedAction = AdminPostActionSchema.safeParse(parsedBody.data);
  if (!parsedAction.success) {
    const firstMsg =
      parsedAction.error.issues[0]?.message ?? "Некорректные параметры запроса";
    return NextResponse.json({ error: firstMsg }, { status: 400 });
  }

  const body = parsedAction.data;
  const store = await cookies();

  if (body.action === "logout") {
    store.delete(ADMIN_COOKIE_NAME);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "login") {
    const clientIp = getClientIp(request);
    const loginLimit = checkRateLimit(
      "admin_login",
      clientIp,
      ADMIN_LOGIN_LIMIT
    );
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

    const authCheck = verifyAdminPassword(body.password);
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

  try {
    // 1. Toggle "Полиграфия к утру на стол" block on homepage
    if (body.action === "toggle_print_pack") {
      await setSetting("enable_print_pack", body.enabled ? "true" : "false");
      revalidatePath("/");
      return NextResponse.json({ ok: true, printPackEnabled: body.enabled });
    }

    // 2. Create public guest invitation page /event/[slug] from a booking
    if (body.action === "create_guest_event") {
      const booking = await getBookingById(body.bookingId);
      if (!booking) {
        return NextResponse.json(
          { error: "Заявка не найдена" },
          { status: 404 }
        );
      }

      const hall = HALLS.find((h) => h.id === booking.hallId) ?? HALLS[0];
      const slug =
        booking.eventSlug ||
        `ev-${body.bookingId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}`;
      const title =
        body.title ||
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
          body.organizerNote ||
          `Ждём вас на ${hall.floor} этаже исторического здания в зале «${hall.name}».`,
      });

      return NextResponse.json({ ok: true, event: created });
    }

    // 3. Create personal VIP offer /offer/[slug]
    if (body.action === "create_vip_offer") {
      if (!isNotPastMoscowDate(body.validUntil)) {
        return NextResponse.json(
          { error: "Срок действия предложения не может быть в прошлом" },
          { status: 400 }
        );
      }

      const customSlug = (body.slug ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "");

      if (customSlug) {
        const existingOffer = await getVipOfferBySlug(customSlug);
        if (existingOffer) {
          return NextResponse.json(
            {
              error: `Предложение с кодом "${customSlug}" уже существует. Укажите другой код ссылки.`,
            },
            { status: 409 }
          );
        }
      }

      const slug = customSlug || `vip-${randomBytes(6).toString("hex")}`;
      const offer = await createVipOffer({
        slug,
        clientName: body.clientName,
        hallId: body.hallId,
        durationLabel: body.durationLabel,
        customPriceRub: body.customPriceRub,
        comment: body.comment?.trim() || null,
        validUntil: body.validUntil,
      });

      return NextResponse.json({ ok: true, offer });
    }

    // 4. Auto-detect Chat ID from latest /start sent to the bot (token strictly from .env)
    if (body.action === "detect_chat_id") {
      if (body.botToken && body.botToken.length > 0) {
        return NextResponse.json(
          {
            error:
              "Токен Telegram-бота задаётся только в серверном .env (TELEGRAM_BOT_TOKEN) и не сохраняется в БД.",
          },
          { status: 400 }
        );
      }

      const currentTg = await getTelegramConfig();
      const token = currentTg.botToken;
      if (!token) {
        return NextResponse.json(
          {
            error:
              "В серверном .env не задан TELEGRAM_BOT_TOKEN. Укажите токен в переменных окружения контейнера.",
          },
          { status: 400 }
        );
      }

      const httpsOrigin = resolveHttpsSiteOrigin(request, body.origin);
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

    // 5. Save Telegram Chat ID + auto-configure HTTPS webhook (token strictly from .env)
    if (body.action === "save_telegram") {
      if (body.botToken && body.botToken.length > 0) {
        return NextResponse.json(
          {
            error:
              "Токен Telegram-бота задаётся только в серверном .env (TELEGRAM_BOT_TOKEN) и не сохраняется в БД.",
          },
          { status: 400 }
        );
      }

      const currentTg = await getTelegramConfig();
      const nextToken = currentTg.botToken || "";
      let nextChatId = body.chatId || currentTg.chatId || "";

      if (!nextToken) {
        return NextResponse.json(
          {
            error:
              "В серверном .env не задан TELEGRAM_BOT_TOKEN. Укажите токен в переменных окружения контейнера.",
          },
          { status: 400 }
        );
      }

      const httpsOrigin = resolveHttpsSiteOrigin(request, body.origin);

      if (!httpsOrigin) {
        await fetch(`https://api.telegram.org/bot${nextToken}/deleteWebhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ drop_pending_updates: false }),
          signal: AbortSignal.timeout(TELEGRAM_ADMIN_TIMEOUT_MS),
        }).catch(() => {});
      }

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
            "Откройте Telegram-бота площадки, нажмите «Запустить» (/start) — бот ответит и автоматически привяжет Chat ID.",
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
              signal: AbortSignal.timeout(TELEGRAM_ADMIN_TIMEOUT_MS),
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
              signal: AbortSignal.timeout(TELEGRAM_ADMIN_TIMEOUT_MS),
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

    // 6. Close slot manually (phone booking -> confirmed in DB + Google Calendar + Google Sheets)
    if (body.action === "create_manual_booking") {
      if (!isNotPastMoscowDate(body.date)) {
        return NextResponse.json(
          { error: "Нельзя закрыть слот на прошедшую дату" },
          { status: 400 }
        );
      }

      const res = await createManualConfirmedBookingWorkflow(
        {
          hallId: body.hallId,
          date: body.date,
          setIds: body.setIds,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          addons: body.addons,
          note: body.note,
        },
        "Админ (/admin)"
      );

      if (!res.ok) {
        return NextResponse.json(
          { error: res.userMessage },
          { status: res.conflict ? 409 : 400 }
        );
      }

      const hall = getHallById(body.hallId);
      const setsLabel = body.setIds
        .map((id) => {
          const s = getSetById(id);
          return `${s.shortLabel} (${s.timeLabel})`;
        })
        .join(" + ");
      const totalRub = (res.rows ?? []).reduce((s, r) => s + r.totalRub, 0);

      const tgLines = [
        `📞 Слот закрыт вручную в /admin — ${res.groupId}`,
        `Зал: «${hall.name}»`,
        `Дата и сеты: ${formatDateRuShort(body.date)} · ${setsLabel}`,
        `Клиент: ${body.customerName || "Бронь по телефону"}${
          body.customerPhone ? `, ${body.customerPhone}` : ""
        }`,
        body.note ? `Комментарий: ${body.note}` : null,
        `Расчётная сумма: ${formatRub(totalRub)}`,
        res.calendarWarning
          ? `⚠️ Синхронизация Google: ${res.calendarWarning}`
          : `📅 Синхронизировано с Google сервисами`,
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
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        { error: "База данных PostgreSQL временно недоступна" },
        { status: 503 }
      );
    }
    throw err;
  }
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

  const parsed = AdminPatchBookingSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
      { status: 400 }
    );
  }

  const { bookingId, status } = parsed.data;

  try {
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
          `⚠️ Бронь ${res.groupId} подтверждена через /admin, но внешняя синхронизация вернула предупреждение:\n${res.calendarWarning}`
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
        `⚠️ Бронь ${res.groupId} отменена через /admin, но внешняя синхронизация вернула предупреждение:\n${res.calendarWarning}`
      ).catch(() => {});
    }
    return NextResponse.json({
      ok: true,
      groupId: res.groupId,
      message: res.userMessage,
      calendarWarning: res.calendarWarning,
    });
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        { error: "База данных PostgreSQL временно недоступна" },
        { status: 503 }
      );
    }
    throw err;
  }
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

  const parsed = AdminPutManualBlockSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Проверьте зал, дату и интервал часов (09:00–23:00)",
      },
      { status: 400 }
    );
  }

  try {
    const created = await createManualBlock(parsed.data);
    return NextResponse.json({ ok: true, block: created });
  } catch (err) {
    if (err instanceof ManualBlockConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        { error: "База данных PostgreSQL временно недоступна" },
        { status: 503 }
      );
    }
    throw err;
  }
}

export async function DELETE(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }
  if (!(await isAuthorized())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const parsed = AdminDeleteBlockQuerySchema.safeParse({
    id: searchParams.get("id") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Missing id" },
      { status: 400 }
    );
  }

  try {
    await deleteManualBlock(parsed.data.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        { error: "База данных PostgreSQL временно недоступна" },
        { status: 503 }
      );
    }
    throw err;
  }
}
