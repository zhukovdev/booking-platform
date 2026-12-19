import { NextResponse } from "next/server";
import {
  CLEANING_FEE_RUB,
  HallId,
  PRINT_PACK_OPTIONS,
  RENTAL_SETS,
  SEATING_FORMATS,
  SeatingFormat,
  SetId,
} from "@/data/halls";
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
import { createBooking, isPrintPackEnabled } from "@/lib/db";
import { isRangeAvailable } from "@/lib/schedule";
import { getHallDayAvailability } from "@/lib/schedule.server";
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

const rateLimitMap = new Map<string, number[]>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 10;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const prev = (rateLimitMap.get(ip) ?? []).filter(
    (ts) => now - ts < WINDOW_MS
  );
  if (prev.length >= MAX_REQUESTS) {
    rateLimitMap.set(ip, prev);
    return false;
  }
  prev.push(now);
  rateLimitMap.set(ip, prev);
  return true;
}

function formatDateRu(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

export async function POST(request: Request) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    if (!checkRateLimit(ip)) {
      return NextResponse.json(
        {
          error:
            "Слишком много запросов. Подождите пару минут или позвоните нам.",
        },
        { status: 429 }
      );
    }

    const body = (await request.json()) as Partial<BookingPayload>;

    if (body.website && body.website.trim().length > 0) {
      return NextResponse.json({ error: "Spam detected" }, { status: 400 });
    }

    if (
      !body.hallId ||
      !["alpha", "beta", "maly"].includes(body.hallId)
    ) {
      return NextResponse.json({ error: "Некорректный зал" }, { status: 400 });
    }

    let rawSelections: DaySetSelection[] = [];
    if (Array.isArray(body.daySelections) && body.daySelections.length > 0) {
      rawSelections = body.daySelections;
    } else if (body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      const validSetIds = RENTAL_SETS.map((s) => s.id);
      const fallbackSets = Array.isArray(body.sets)
        ? body.sets.filter((s): s is SetId => validSetIds.includes(s))
        : (["morning"] as SetId[]);
      rawSelections = [
        {
          date: body.date,
          setIds: fallbackSets.length > 0 ? fallbackSets : ["morning"],
        },
      ];
    }

    const daySelections = normalizeDaySelections(rawSelections).slice(0, 7);
    if (daySelections.length === 0) {
      return NextResponse.json(
        { error: "Выберите дату и хотя бы один сет мероприятия" },
        { status: 400 }
      );
    }
    if (daySelections.some((d) => hasMiddayGap(d.setIds))) {
      return NextResponse.json(
        {
          error:
            "Бронирование в течение одного дня доступно только подряд, без разрыва в середине дня",
        },
        { status: 400 }
      );
    }

    if (!body.name || body.name.trim().length < 2) {
      return NextResponse.json({ error: "Укажите ваше имя" }, { status: 400 });
    }
    const phoneDigits = (body.phone ?? "").replace(/\D/g, "");
    if (phoneDigits.length < 10) {
      return NextResponse.json(
        { error: "Укажите корректный номер телефона" },
        { status: 400 }
      );
    }
    if (body.payerType === "company") {
      const innDigits = (body.inn ?? "").replace(/\D/g, "");
      if (innDigits.length !== 10 && innDigits.length !== 12) {
        return NextResponse.json(
          { error: "ИНН должен содержать 10 или 12 цифр" },
          { status: 400 }
        );
      }
    }

    const guests = Math.max(
      1,
      Math.min(60, Math.round(Number(body.guests ?? 18)))
    );
    const addons = Array.isArray(body.addons)
      ? body.addons.map(String).filter((a) => !a.startsWith("__meta:"))
      : [];
    const setupNote =
      addons.includes("custom_setup") && typeof body.setupNote === "string"
        ? body.setupNote.trim().slice(0, 400)
        : "";
    const printEnabled = await isPrintPackEnabled();
    const printItems =
      printEnabled && Array.isArray(body.printItems)
        ? body.printItems.map(String)
        : [];

    const breakdown = calculateSetRentalPrice(
      body.hallId,
      daySelections,
      addons,
      printItems
    );

    if (breakdown.pools.length === 0) {
      return NextResponse.json(
        { error: "Выберите хотя бы один сет аренды" },
        { status: 400 }
      );
    }

    // Verify availability of all selected dates & pools against live Supabase
    const uniqueDates = Array.from(
      new Set(breakdown.pools.map((p) => p.date))
    );
    const availabilityEntries = await Promise.all(
      uniqueDates.map(async (d) => ({
        date: d,
        availability: await getHallDayAvailability(body.hallId!, d),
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
          { status: 409 }
        );
      }
    }

    const baseBookingId = `SH8-${Date.now().toString().slice(-6)}`;
    const rawSeating = String(body.seating ?? "negotiations");
    const seating = (
      rawSeating === "roundtable" ? "negotiations" : rawSeating
    ) as SeatingFormat;
    const seatingLabel =
      SEATING_FORMATS.find((s) => s.id === seating)?.label ?? "Переговоры";
    const wantIndividualTerms =
      breakdown.qualifiesForIndividualTerms &&
      Boolean(body.requestIndividualTerms);

    const innClean =
      body.payerType === "company" ? (body.inn ?? "").replace(/\D/g, "") : null;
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

    const sumSecondary = nonPrimaryShares.reduce((a, b) => a + b, 0);
    const primaryTotalRub = Math.max(0, breakdown.grandTotal - sumSecondary);
    const createdAtIso = new Date().toISOString();

    for (let idx = 0; idx < breakdown.pools.length; idx++) {
      const pool = breakdown.pools[idx];
      const rowId =
        breakdown.pools.length === 1
          ? baseBookingId
          : `${baseBookingId}-${idx + 1}`;
      const rowTotal =
        idx === 0 ? primaryTotalRub : nonPrimaryShares[idx - 1];

      const encodedAddons = encodeBookingAddonsWithMeta({
        addonIds: addons,
        poolSetIds: pool.setIds,
        groupId: breakdown.pools.length > 1 ? baseBookingId : undefined,
        totalSetsInBooking: breakdown.totalSets,
        requestIndividualTerms: wantIndividualTerms,
        setupNote: idx === 0 ? setupNote : undefined,
      });

      await createBooking({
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
        payerType: body.payerType === "company" ? "company" : "individual",
        inn: innClean,
        companyName: companyNameClean,
        customerName: body.name.trim(),
        customerPhone: body.phone!,
        contactMethod: body.contactMethod ?? "telegram",
        totalRub: rowTotal,
        status: "pending",
        eventSlug: null,
        createdAt: createdAtIso,
      });
    }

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
      `Контакт: ${body.name.trim()}, ${body.phone} (${body.contactMethod})`,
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

    return NextResponse.json({
      ok: true,
      bookingId: baseBookingId,
      total: breakdown.grandTotal,
      summaryText,
      telegramDispatched,
    });
  } catch (err) {
    console.error("[BookingAdapter:Error]", err);
    return NextResponse.json(
      { error: "Не удалось обработать заявку. Попробуйте ещё раз." },
      { status: 500 }
    );
  }
}
