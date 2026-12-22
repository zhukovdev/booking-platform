import { NextResponse } from "next/server";
import {
  CLEANING_FEE_RUB,
  HallId,
  PRINT_PACK_OPTIONS,
  SEATING_FORMATS,
  SeatingFormat,
  SetId,
} from "@/data/halls";
import { generateBookingId } from "@/lib/booking-id";
import {
  BookingRecord,
  DatabaseOperationError,
  createBookingsGroup,
  isPrintPackEnabled,
} from "@/lib/db";
import { readJsonBodyWithLimit } from "@/lib/http";
import { syncBookingGroupToGoogleSheets } from "@/lib/google-sheets";
import { normalizeInn } from "@/lib/inn";
import {
  DaySetSelection,
  calculateSetRentalPrice,
  encodeBookingAddonsWithMeta,
  formatPoolsRu,
  formatRub,
  formatSetsRu,
  getSetById,
  hasMiddayGap,
  normalizeDaySelections,
} from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isRangeAvailable } from "@/lib/schedule";
import { getHallDayAvailability } from "@/lib/schedule.server";
import {
  BookingRequestSchema,
  isNotPastMoscowDate,
  normalizeSeatingInput,
} from "@/lib/schemas";
import {
  buildVenueCrossBookingDigest,
  sendTelegramMessage,
} from "@/lib/telegram";

export const dynamic = "force-dynamic";

export interface BookingPayload {
  hallId: HallId;
  daySelections?: DaySetSelection[];
  /** Legacy fallback fields */
  date?: string;
  sets?: SetId[];
  guests?: number;
  seating: SeatingFormat;
  addons: string[];
  setupNote?: string;
  requestIndividualTerms?: boolean;
  printItems?: string[];
  payerType: "individual" | "company";
  inn?: string;
  companyName?: string;
  name: string;
  phone: string;
  contactMethod: "telegram" | "whatsapp" | "call";
  website?: string;
}

const BOOKING_RATE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
};

function formatDateRu(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();

  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit("booking", ip, BOOKING_RATE_LIMIT);
    const baseHeaders: Record<string, string> = {
      "X-Request-Id": requestId,
      "X-RateLimit-Limit": String(limit.limit),
      "X-RateLimit-Remaining": String(limit.remaining),
    };

    if (!limit.allowed) {
      return NextResponse.json(
        {
          error:
            "Слишком много запросов. Подождите пару минут или позвоните нам.",
        },
        {
          status: 429,
          headers: {
            ...baseHeaders,
            "Retry-After": String(limit.retryAfterSeconds),
          },
        }
      );
    }

    const rawBody = await readJsonBodyWithLimit(request, 64 * 1024);
    if (!rawBody.ok) {
      return NextResponse.json(
        { error: rawBody.error },
        { status: rawBody.status, headers: baseHeaders }
      );
    }

    // Honeypot check before schema validation
    if (
      rawBody.data &&
      typeof rawBody.data === "object" &&
      "website" in rawBody.data &&
      typeof (rawBody.data as { website?: unknown }).website === "string" &&
      (rawBody.data as { website: string }).website.trim().length > 0
    ) {
      return NextResponse.json(
        { error: "Spam detected" },
        { status: 400, headers: baseHeaders }
      );
    }

    const parsed = BookingRequestSchema.safeParse(rawBody.data);
    if (!parsed.success) {
      const firstError =
        parsed.error.issues[0]?.message ?? "Проверьте заполненные поля формы";
      return NextResponse.json(
        { error: firstError },
        { status: 400, headers: baseHeaders }
      );
    }

    const body = parsed.data;

    let rawSelections: DaySetSelection[] = [];
    if (body.daySelections && body.daySelections.length > 0) {
      rawSelections = body.daySelections;
    } else if (body.date) {
      const fallbackSets: SetId[] =
        body.sets && body.sets.length > 0 ? body.sets : ["morning"];
      rawSelections = [{ date: body.date, setIds: fallbackSets }];
    }

    const daySelections = normalizeDaySelections(rawSelections).slice(0, 7);
    if (daySelections.length === 0) {
      return NextResponse.json(
        { error: "Выберите дату и хотя бы один сет мероприятия" },
        { status: 400, headers: baseHeaders }
      );
    }
    if (daySelections.some((d) => !isNotPastMoscowDate(d.date))) {
      return NextResponse.json(
        {
          error:
            "Нельзя забронировать зал на прошедшую дату. Выберите сегодняшнюю или будущую дату.",
        },
        { status: 400, headers: baseHeaders }
      );
    }
    if (daySelections.some((d) => hasMiddayGap(d.setIds))) {
      return NextResponse.json(
        {
          error:
            "Бронирование в течение одного дня доступно только подряд, без разрыва в середине дня",
        },
        { status: 400, headers: baseHeaders }
      );
    }

    const guests = body.guests;
    const addons = body.addons.filter((a) => !a.startsWith("__meta:"));
    const setupNote =
      addons.includes("custom_setup") && body.setupNote
        ? body.setupNote.trim().slice(0, 400)
        : "";
    const printEnabled = await isPrintPackEnabled();
    const printItems = printEnabled ? body.printItems : [];

    const breakdown = calculateSetRentalPrice(
      body.hallId,
      daySelections,
      addons,
      printItems
    );

    if (breakdown.pools.length === 0) {
      return NextResponse.json(
        { error: "Выберите хотя бы один сет аренды" },
        { status: 400, headers: baseHeaders }
      );
    }

    // Verify availability of all selected dates & pools against live PostgreSQL
    const uniqueDates = Array.from(
      new Set(breakdown.pools.map((p) => p.date))
    );
    const availabilityEntries = await Promise.all(
      uniqueDates.map(async (d) => ({
        date: d,
        availability: await getHallDayAvailability(body.hallId, d),
      }))
    );
    const availabilityMap = new Map(
      availabilityEntries.map((item) => [item.date, item.availability])
    );

    for (const pool of breakdown.pools) {
      const dayAvail = availabilityMap.get(pool.date);
      if (
        !dayAvail ||
        !isRangeAvailable(pool.startHour, pool.hours, dayAvail.busyIntervals)
      ) {
        return NextResponse.json(
          {
            error: `К сожалению, сет ${pool.startTime}–${pool.endTime} на ${formatDateRu(
              pool.date
            )} только что заняли или поставили в резерв. Обновите выбор сетов.`,
          },
          { status: 409, headers: baseHeaders }
        );
      }
    }

    const baseBookingId = generateBookingId("site");
    const seating = normalizeSeatingInput(body.seating);
    const seatingLabel =
      SEATING_FORMATS.find((s) => s.id === seating)?.label ?? "Переговоры";
    const wantIndividualTerms =
      breakdown.qualifiesForIndividualTerms &&
      Boolean(body.requestIndividualTerms);

    const innClean =
      body.payerType === "company" ? normalizeInn(body.inn ?? "") : null;
    const companyNameClean =
      body.payerType === "company" && body.companyName?.trim()
        ? body.companyName.trim()
        : null;

    // Split grandTotal cleanly across pool rows so sum(total_rub) === grandTotal
    const perSetAddonsRate = breakdown.addonLines
      .filter((l) => l.option.billingMode === "per_set")
      .reduce((s, l) => s + l.option.price, 0);
    const perDayAddonsRate = breakdown.addonLines
      .filter((l) => l.option.billingMode === "per_day")
      .reduce((s, l) => s + l.option.price, 0);

    const seenDatesForPerDay = new Set<string>();
    const nonPrimaryShares: number[] = [];

    for (let idx = 0; idx < breakdown.pools.length; idx++) {
      const pool = breakdown.pools[idx];
      const isFirstPoolOfDay = !seenDatesForPerDay.has(pool.date);
      seenDatesForPerDay.add(pool.date);

      if (idx > 0) {
        const share =
          pool.setsSubtotal +
          pool.cleaningFee +
          perSetAddonsRate * pool.setIds.length +
          (isFirstPoolOfDay ? perDayAddonsRate : 0);
        nonPrimaryShares.push(share);
      }
    }

    const sumNonPrimary = nonPrimaryShares.reduce((a, b) => a + b, 0);
    const primaryTotal = Math.max(0, breakdown.grandTotal - sumNonPrimary);
    const createdAtIso = new Date().toISOString();

    const recordsToInsert: BookingRecord[] = breakdown.pools.map(
      (pool, idx) => {
        const rowId =
          breakdown.pools.length === 1
            ? baseBookingId
            : `${baseBookingId}-${idx + 1}`;
        const rowTotal = idx === 0 ? primaryTotal : nonPrimaryShares[idx - 1];

        const encodedAddons = encodeBookingAddonsWithMeta({
          addonIds: addons,
          poolSetIds: pool.setIds,
          groupId: breakdown.pools.length > 1 ? baseBookingId : undefined,
          totalSetsInBooking: breakdown.totalSets,
          requestIndividualTerms: wantIndividualTerms,
          setupNote: idx === 0 ? setupNote : undefined,
        });

        return {
          id: rowId,
          groupId: baseBookingId,
          source: "site",
          hallId: body.hallId,
          date: pool.date,
          startTime: pool.startTime,
          hours: pool.hours,
          guests,
          seating,
          addons: encodedAddons,
          printItems: idx === 0 ? printItems : [],
          payerType: body.payerType,
          inn: innClean,
          companyName: companyNameClean,
          customerName: body.name,
          customerPhone: body.phone,
          contactMethod: body.contactMethod,
          totalRub: rowTotal,
          status: "pending",
          eventSlug: null,
          createdAt: createdAtIso,
        };
      }
    );

    const insertedRows = await createBookingsGroup(recordsToInsert);
    await syncBookingGroupToGoogleSheets(insertedRows, "Новая заявка с сайта");

    const scheduleLines = breakdown.daySelections.map((d) => {
      if (d.setIds.length === 3) {
        return `  • ${formatDateRu(d.date)}: Весь день — 3 сета (09:00–23:00)`;
      }
      const names = d.setIds
        .map((id) => {
          const s = getSetById(id);
          return `${s.shortLabel} (${s.timeLabel})`;
        })
        .join(" + ");
      return `  • ${formatDateRu(d.date)}: ${names}`;
    });

    const addonDescriptions = breakdown.addonLines.map(
      (l) =>
        `${l.option.title}${
          l.quantity > 1 ? ` × ${l.quantityLabel}` : ""
        } (${l.displayPrice})`
    );
    const printTitles = PRINT_PACK_OPTIONS.filter((p) =>
      printItems.includes(p.id)
    ).map((p) => `${p.title} (+${formatRub(p.price)})`);

    const venueDigest = await buildVenueCrossBookingDigest({
      bookingGroupId: baseBookingId,
      hallId: body.hallId,
      daySelections: breakdown.daySelections,
    }).catch(() => "");

    const summaryText = [
      `🏛 Заявка ${baseBookingId} — Площадка`,
      wantIndividualTerms
        ? `🔥 ЗАПРОС ИНДИВИДУАЛЬНЫХ УСЛОВИЙ (${formatSetsRu(breakdown.totalSets)})`
        : null,
      `Зал: «${breakdown.hall.name}» (${breakdown.hall.areaSqm} м²)`,
      `Выбранные сеты (${
        breakdown.pools.length === 1
          ? `${formatSetsRu(breakdown.totalSets)} · ${breakdown.pools[0].startTime}–${breakdown.pools[0].endTime}`
          : formatSetsRu(breakdown.totalSets)
      }):`,
      ...scheduleLines,
      `Участников: ~${guests} чел. · Формат: ${seatingLabel}`,
      `Аренда сетов: ${formatRub(breakdown.setsTotal)}`,
      `Финальная уборка (${formatPoolsRu(breakdown.poolsCount)}): +${formatRub(
        breakdown.cleaningTotal
      )} (${formatRub(CLEANING_FEE_RUB)}/блок)`,
      addonDescriptions.length > 0
        ? `Доп. оснащение: ${addonDescriptions.join("; ")}`
        : null,
      setupNote ? `ТЗ по подготовке зала: ${setupNote}` : null,
      printTitles.length > 0
        ? `Полиграфия к утру: ${printTitles.join(", ")}`
        : null,
      `Оплата: ${
        body.payerType === "company"
          ? `Юрлицо (${companyNameClean ? companyNameClean + ", " : ""}ИНН ${innClean})`
          : "Физлицо (карта / СБП)"
      }`,
      `Итого расчёт: ${breakdown.hasFromPriceAddons ? "от " : ""}${formatRub(
        breakdown.grandTotal
      )}${breakdown.hasOnRequestAddons ? " + опции по запросу" : ""}`,
      `Контакт: ${body.name}, ${body.phone} (${body.contactMethod})`,
      venueDigest ? `\n${venueDigest}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const primaryDate = breakdown.daySelections[0]?.date;
    const telegramDispatched = await sendTelegramMessage(summaryText, [
      [
        {
          text: "✅ Подтвердить сеты",
          callback_data: `confirm:${baseBookingId}`,
        },
        {
          text: "❌ Отклонить",
          callback_data: `reject:${baseBookingId}`,
        },
      ],
      ...(primaryDate
        ? [
            [
              {
                text: `📅 Сетка залов на ${formatDateRu(primaryDate)}`,
                callback_data: `day_view:${primaryDate}`,
              },
            ],
          ]
        : []),
    ]);

    return NextResponse.json(
      {
        ok: true,
        bookingId: baseBookingId,
        total: breakdown.grandTotal,
        summaryText,
        telegramDispatched,
      },
      { headers: baseHeaders }
    );
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      console.error(
        JSON.stringify({
          scope: "api.booking.dbUnavailable",
          requestId,
          operation: err.scope,
        })
      );
      return NextResponse.json(
        {
          error:
            "Сервис бронирования временно недоступен. Пожалуйста, повторите отправку через минуту или позвоните нам.",
        },
        { status: 503, headers: { "X-Request-Id": requestId } }
      );
    }
    console.error(
      JSON.stringify({
        scope: "api.booking.unhandledError",
        requestId,
        message: err instanceof Error ? err.message : "Unknown error",
      })
    );
    return NextResponse.json(
      { error: "Не удалось обработать заявку. Попробуйте ещё раз." },
      { status: 500, headers: { "X-Request-Id": requestId } }
    );
  }
}
