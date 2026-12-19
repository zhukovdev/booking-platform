import { NextResponse } from "next/server";
import { SEATING_FORMATS, SetId } from "@/data/halls";
import { isPrintPackEnabled, logProposalEvent } from "@/lib/db";
import { readJsonBodyWithLimit } from "@/lib/http";
import { normalizeInn } from "@/lib/inn";
import {
  DaySetSelection,
  calculateSetRentalPrice,
  encodeBookingAddonsWithMeta,
  formatRub,
  formatSetsRu,
  getSetById,
  hasMiddayGap,
  normalizeDaySelections,
} from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  ProposalRequestSchema,
  normalizeSeatingInput,
} from "@/lib/schemas";
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const PROPOSAL_RATE_LIMIT = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 15,
};

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit("proposals", ip, PROPOSAL_RATE_LIMIT);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Слишком много запросов формирования КП" },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSeconds) },
        }
      );
    }

    const rawBody = await readJsonBodyWithLimit(request, 64 * 1024);
    if (!rawBody.ok) {
      return NextResponse.json(
        { error: rawBody.error },
        { status: rawBody.status }
      );
    }

    const parsed = ProposalRequestSchema.safeParse(rawBody.data);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? "Некорректные параметры КП";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const body = parsed.data;
    const hallId = body.hallId;

    let rawSelections: DaySetSelection[] = [];
    if (body.daySelections && body.daySelections.length > 0) {
      rawSelections = body.daySelections;
    } else if (body.date) {
      const fallbackSets: SetId[] =
        body.sets && body.sets.length > 0 ? body.sets : ["morning"];
      rawSelections = [{ date: body.date, setIds: fallbackSets }];
    }

    const daySelections = normalizeDaySelections(rawSelections);
    if (daySelections.length === 0) {
      return NextResponse.json({ error: "Empty schedule" }, { status: 400 });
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

    const guests = body.guests;
    const seating = normalizeSeatingInput(body.seating);
    const addons = body.addons.filter((a) => !a.startsWith("__meta:"));
    const setupNote = body.setupNote ? body.setupNote.trim() : "";
    const requestIndividualTerms = Boolean(body.requestIndividualTerms);

    const printEnabled = await isPrintPackEnabled();
    const printItems = printEnabled ? body.printItems : [];
    const payerType = body.payerType;
    const inn = body.inn ? normalizeInn(body.inn) || null : null;
    const companyName = body.companyName ? body.companyName.trim() : null;

    const breakdown = calculateSetRentalPrice(
      hallId,
      daySelections,
      addons,
      printItems
    );
    const firstPool = breakdown.pools[0];
    const seatingLabel =
      SEATING_FORMATS.find((s) => s.id === seating)?.label ?? seating;

    await logProposalEvent({
      hallId,
      eventDate: firstPool?.date ?? daySelections[0].date,
      startTime: firstPool?.startTime ?? "09:00",
      hours: breakdown.totalHours,
      guests,
      seating,
      addons: encodeBookingAddonsWithMeta({
        addonIds: addons,
        poolSetIds: firstPool?.setIds ?? ["morning"],
        totalSetsInBooking: breakdown.totalSets,
        requestIndividualTerms:
          breakdown.qualifiesForIndividualTerms && requestIndividualTerms,
        setupNote,
      }),
      printItems,
      payerType,
      inn,
      companyName,
      totalRub: breakdown.grandTotal,
    });

    const scheduleBrief = breakdown.daySelections
      .map((d) => {
        const setsStr = d.setIds
          .map((id) => getSetById(id).shortLabel)
          .join("+");
        return `${d.date} (${setsStr})`;
      })
      .join(", ");

    const tgText = [
      `📄 Собрано КП на сумму ${
        breakdown.hasFromPriceAddons ? "от " : ""
      }${formatRub(breakdown.grandTotal)}`,
      `Зал: «${breakdown.hall.name}» · ${
        breakdown.pools.length === 1
          ? `${formatSetsRu(breakdown.totalSets)} · ${breakdown.pools[0].startTime}–${breakdown.pools[0].endTime}`
          : formatSetsRu(breakdown.totalSets)
      }`,
      `График: ${scheduleBrief}`,
      `Формат: ${seatingLabel} (~${guests} чел.)${
        companyName ? ` · ${companyName}` : inn ? ` · ИНН ${inn}` : ""
      }`,
      breakdown.qualifiesForIndividualTerms
        ? `Отметка: объём от 3 сетов (доступны спецусловия управляющего)`
        : null,
      printItems.length > 0 ? `Включена полиграфия к утру` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const telegramDispatched = await sendTelegramMessage(tgText);

    return NextResponse.json({
      ok: true,
      totalRub: breakdown.grandTotal,
      telegramDispatched,
    });
  } catch (err) {
    console.error("[ProposalsAPI:Error]", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
