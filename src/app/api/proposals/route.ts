import { NextResponse } from "next/server";
import {
  HallId,
  RENTAL_SETS,
  SEATING_FORMATS,
  SeatingFormat,
  SetId,
} from "@/data/halls";
import { isPrintPackEnabled, logProposalEvent } from "@/lib/db";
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
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const hallId = body.hallId as HallId;
    if (!["alpha", "beta", "maly"].includes(hallId)) {
      return NextResponse.json({ error: "Invalid hallId" }, { status: 400 });
    }

    let rawSelections: DaySetSelection[] = [];
    if (Array.isArray(body.daySelections) && body.daySelections.length > 0) {
      rawSelections = body.daySelections;
    } else if (body.date) {
      const validIds = RENTAL_SETS.map((s) => s.id);
      const fallbackSets = Array.isArray(body.sets)
        ? body.sets.filter((s: unknown): s is SetId =>
            validIds.includes(s as SetId)
          )
        : (["morning"] as SetId[]);
      rawSelections = [{ date: String(body.date), setIds: fallbackSets }];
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

    const guests = Math.max(
      1,
      Math.min(60, Math.round(Number(body.guests ?? 18)))
    );
    const rawSeating = String(body.seating ?? "negotiations");
    const seating = (
      rawSeating === "roundtable" ? "negotiations" : rawSeating
    ) as SeatingFormat;
    const addons = Array.isArray(body.addons)
      ? (body.addons as unknown[])
          .map(String)
          .filter((a: string) => !a.startsWith("__meta:"))
      : [];
    const setupNote =
      typeof body.setupNote === "string" ? body.setupNote.trim() : "";
    const requestIndividualTerms = Boolean(body.requestIndividualTerms);

    const printEnabled = await isPrintPackEnabled();
    const printItems =
      printEnabled && Array.isArray(body.printItems)
        ? body.printItems.map(String)
        : [];
    const payerType = body.payerType === "company" ? "company" : "individual";
    const inn = body.inn ? String(body.inn).replace(/\D/g, "") : null;
    const companyName = body.companyName ? String(body.companyName).trim() : null;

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
