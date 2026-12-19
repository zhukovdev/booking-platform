import { revalidatePath } from "next/cache";
import { generateBookingId } from "@/lib/booking-id";
import {
  ADDON_OPTIONS,
  HallId,
  PRINT_PACK_OPTIONS,
  SetId,
  getAddonOptionsForHall,
} from "@/data/halls";
import {
  BookingRecord,
  GroupDbConflict,
  cancelBookingGroupInDb,
  confirmBookingGroupInDb,
  deleteBookingById,
  insertBookingStrict,
  listBookingsByGroup,
  setBookingGoogleEventId,
} from "@/lib/db";
import {
  createCalendarEvent,
  deleteCalendarEvent,
} from "@/lib/google-calendar";
import {
  calculateSetRentalPrice,
  decodeBookingAddonsWithMeta,
  encodeBookingAddonsWithMeta,
  formatRub,
  getBookingGroupId,
  getHallById,
  getSetById,
  hasMiddayGap,
  setIdsForTimeRange,
  sortSetIds,
} from "@/lib/pricing";

if (typeof window !== "undefined") {
  throw new Error("src/lib/booking-actions.ts must only be imported on the server");
}

function safeRevalidateHome(): void {
  try {
    revalidatePath("/");
  } catch {
    // Ignore outside Next.js request context
  }
}

export function formatDateRuShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

function describeConflict(conflict?: GroupDbConflict): string {
  const hallLabel = conflict?.hallId
    ? `зал «${getHallById(conflict.hallId as HallId).name}»`
    : "выбранный зал";
  const dateLabel = conflict?.date ? formatDateRuShort(conflict.date) : "";
  const setSpec = conflict?.setId
    ? getSetById(conflict.setId as SetId)
    : null;
  const setLabel = setSpec
    ? `сет ${setSpec.shortLabel} (${setSpec.timeLabel})`
    : "выбранный сет";
  const ownerLabel = conflict?.groupId
    ? conflict.kind === "manual_block"
      ? `(${conflict.groupId})`
      : `подтверждённой бронью ${conflict.groupId}`
    : "другой подтверждённой бронью";

  const slotPart = [hallLabel, dateLabel, setLabel].filter(Boolean).join(", ");
  return `Конфликт слотов: ${slotPart} уже занят ${ownerLabel}. Ни один сет заявки не подтверждён.`;
}

function summarizeBookingAddons(rows: BookingRecord[]): {
  addonsText: string;
  setupNote: string | null;
} {
  if (rows.length === 0) return { addonsText: "", setupNote: null };
  const primaryMeta = decodeBookingAddonsWithMeta(rows[0].addons);
  const hallAddons = getAddonOptionsForHall(rows[0].hallId);
  const addonTitles = hallAddons
    .filter((a) => primaryMeta.addonIds.includes(a.id))
    .map((a) => a.title);
  const printTitles = PRINT_PACK_OPTIONS.filter((p) =>
    rows[0].printItems.includes(p.id)
  ).map((p) => p.title);
  const combined = [...addonTitles, ...printTitles];
  return {
    addonsText: combined.join(", "),
    setupNote: primaryMeta.setupNote,
  };
}

function resolveRowSetIds(row: BookingRecord): SetId[] {
  const meta = decodeBookingAddonsWithMeta(row.addons);
  if (meta.poolSetIds.length > 0) {
    return sortSetIds(meta.poolSetIds);
  }
  return sortSetIds(setIdsForTimeRange(row.startTime, row.hours));
}

export interface ConfirmWorkflowResult {
  ok: boolean;
  alreadyConfirmed?: boolean;
  conflict?: boolean;
  groupId?: string;
  rows?: BookingRecord[];
  userMessage: string;
  calendarWarning: string | null;
}

/**
 * Атомарно подтверждает все сеты заявки в БД и синхронизирует их с Google Календарём.
 * - Идемпотентен: повторный клик (уже confirmed или google_event_id уже записан) не создаёт дублей.
 * - Ошибка Google API не откатывает подтверждение в БД, а возвращает calendarWarning.
 */
export async function confirmBookingWorkflow(
  bookingOrGroupId: string,
  actorLabel: string
): Promise<ConfirmWorkflowResult> {
  const dbRes = await confirmBookingGroupInDb(bookingOrGroupId, actorLabel);

  if (!dbRes.ok) {
    if (dbRes.code === "conflict") {
      return {
        ok: false,
        conflict: true,
        groupId: dbRes.groupId,
        userMessage: describeConflict(dbRes.conflict),
        calendarWarning: null,
      };
    }
    if (dbRes.code === "is_cancelled") {
      return {
        ok: false,
        groupId: dbRes.groupId,
        userMessage: "Эта заявка уже была отменена.",
        calendarWarning: null,
      };
    }
    if (dbRes.code === "not_found") {
      return {
        ok: false,
        userMessage: `Заявка ${bookingOrGroupId} не найдена в базе данных.`,
        calendarWarning: null,
      };
    }
    if (dbRes.code === "migration_missing") {
      return {
        ok: false,
        userMessage:
          "В Supabase ещё не выполнена SQL-миграция (confirm_booking_group). Выполните скрипт миграции в SQL Editor.",
        calendarWarning: null,
      };
    }
    return {
      ok: false,
      userMessage:
        dbRes.errorMessage || "Не удалось подтвердить заявку в базе данных.",
      calendarWarning: null,
    };
  }

  const resolvedGroupId = dbRes.groupId || bookingOrGroupId;
  const rows = await listBookingsByGroup(resolvedGroupId);

  // Идемпотентность: если заявка уже была подтверждена ранее — просто игнорируем без создания дублей
  if (dbRes.code === "already_confirmed") {
    return {
      ok: true,
      alreadyConfirmed: true,
      groupId: resolvedGroupId,
      rows,
      userMessage: `Заявка ${resolvedGroupId} уже подтверждена.`,
      calendarWarning: null,
    };
  }

  safeRevalidateHome();

  // Синхронизация с Google Календарём (зеркало БД)
  const totalBookingRub = rows.reduce((sum, r) => sum + r.totalRub, 0);
  const { addonsText, setupNote } = summarizeBookingAddons(rows);
  const calendarErrors: string[] = [];

  for (const row of rows) {
    // Дополнительная защита от дублей: если google_event_id уже записан — пропускаем
    if (row.googleEventId && row.googleEventId.trim().length > 0) {
      continue;
    }

    const rowSets = resolveRowSetIds(row);
    const createdIds: string[] = [];

    for (const setId of rowSets) {
      try {
        const eventId = await createCalendarEvent({
          bookingId: getBookingGroupId(row),
          hallId: row.hallId,
          date: row.date,
          setId,
          customerName: row.customerName,
          customerPhone: row.customerPhone,
          companyName: row.companyName,
          addonsText,
          setupNote,
          totalRub: totalBookingRub,
        });
        createdIds.push(eventId);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "ошибка Google Calendar API";
        console.error("[GoogleCalendar:createError]", resolvedGroupId, setId, msg);
        calendarErrors.push(msg);
      }
    }

    if (createdIds.length > 0) {
      const joined = createdIds.join(",");
      await setBookingGoogleEventId(row.id, joined, { onlyIfEmpty: true });
      row.googleEventId = joined;
    }
  }

  const uniqueErrors = Array.from(new Set(calendarErrors));
  const calendarWarning =
    uniqueErrors.length > 0
      ? `Календарь не обновился (${uniqueErrors[0]}). Бронь в БД сохранена.`
      : null;

  return {
    ok: true,
    alreadyConfirmed: false,
    groupId: resolvedGroupId,
    rows,
    userMessage: `Заявка ${resolvedGroupId} подтверждена (${formatRub(totalBookingRub)}).`,
    calendarWarning,
  };
}

export interface CancelWorkflowResult {
  ok: boolean;
  alreadyCancelled?: boolean;
  wasConfirmed?: boolean;
  groupId?: string;
  userMessage: string;
  calendarWarning: string | null;
}

/**
 * Переводит бронь в cancelled, открывает слот на сайте, удаляет событие(я)
 * из Google Календаря (404/410 = успех) и чистит google_event_id в БД.
 */
export async function cancelBookingWorkflow(
  bookingOrGroupId: string,
  actorLabel: string
): Promise<CancelWorkflowResult> {
  // Читаем строки заранее на случай, если в памяти или до очистки есть google_event_id
  const beforeRows = await listBookingsByGroup(bookingOrGroupId);
  const preEventIds = beforeRows
    .flatMap((r) => (r.googleEventId ?? "").split(","))
    .map((s) => s.trim())
    .filter(Boolean);

  const dbRes = await cancelBookingGroupInDb(bookingOrGroupId, actorLabel);
  if (!dbRes.ok) {
    if (dbRes.code === "not_found") {
      return {
        ok: false,
        userMessage: `Заявка ${bookingOrGroupId} не найдена.`,
        calendarWarning: null,
      };
    }
    if (dbRes.code === "migration_missing") {
      return {
        ok: false,
        userMessage:
          "В Supabase ещё не выполнена SQL-миграция (cancel_booking_group). Выполните скрипт миграции в SQL Editor.",
        calendarWarning: null,
      };
    }
    return {
      ok: false,
      userMessage: dbRes.errorMessage || "Не удалось отменить заявку в БД.",
      calendarWarning: null,
    };
  }

  const resolvedGroupId = dbRes.groupId || bookingOrGroupId;
  safeRevalidateHome();

  const allEventIds = Array.from(
    new Set([...(dbRes.googleEventIds ?? []), ...preEventIds])
  );

  const calendarErrors: string[] = [];
  for (const eventId of allEventIds) {
    try {
      await deleteCalendarEvent(eventId);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "ошибка удаления из Google Календаря";
      console.error("[GoogleCalendar:deleteError]", resolvedGroupId, eventId, msg);
      calendarErrors.push(msg);
    }
  }

  const calendarWarning =
    calendarErrors.length > 0
      ? `Слот открыт на сайте, но событие в Google Календаре не удалилось (${calendarErrors[0]}).`
      : null;

  return {
    ok: true,
    alreadyCancelled: dbRes.code === "already_cancelled",
    wasConfirmed: Boolean(dbRes.wasConfirmed),
    groupId: resolvedGroupId,
    userMessage:
      dbRes.code === "already_cancelled"
        ? `Заявка ${resolvedGroupId} уже отменена.`
        : `Бронь ${resolvedGroupId} отменена, слот открыт на сайте.`,
    calendarWarning,
  };
}

export interface CreateManualBookingInput {
  hallId: HallId;
  date: string;
  setIds: SetId[];
  customerName?: string;
  customerPhone?: string;
  addons?: string[];
  note?: string;
}

/**
 * «Закрыть слот вручную» из /admin (для броней по телефону):
 * создаёт confirmed-бронь в БД с атомарной проверкой конфликтов по всем сетам
 * и сразу отправляет событие(я) в Google Календарь.
 */
export async function createManualConfirmedBookingWorkflow(
  input: CreateManualBookingInput,
  actorLabel: string
): Promise<ConfirmWorkflowResult> {
  const cleanSets = sortSetIds(input.setIds);
  if (cleanSets.length === 0) {
    return {
      ok: false,
      userMessage: "Выберите хотя бы один сет (Утро, День или Вечер).",
      calendarWarning: null,
    };
  }
  if (hasMiddayGap(cleanSets)) {
    return {
      ok: false,
      userMessage:
        "Бронирование в течение одного дня доступно только подряд, без разрыва в середине дня.",
      calendarWarning: null,
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    return {
      ok: false,
      userMessage: "Укажите корректную дату в формате ГГГГ-ММ-ДД.",
      calendarWarning: null,
    };
  }

  const addonIds = (input.addons ?? []).filter((id) =>
    ADDON_OPTIONS.some((a) => a.id === id)
  );
  const breakdown = calculateSetRentalPrice(
    input.hallId,
    [{ date: input.date, setIds: cleanSets }],
    addonIds,
    []
  );

  const baseBookingId = generateBookingId("manual");
  const customerName =
    (input.customerName ?? "").trim() || "Бронь по телефону";
  const customerPhone =
    (input.customerPhone ?? "").trim() || "По телефону";
  const note = (input.note ?? "").trim().slice(0, 300);
  const createdAt = new Date().toISOString();

  // Распределяем итог по пулам (например, если выбраны Утро + Вечер с разрывом)
  const perSetRate = breakdown.addonLines
    .filter((l) => l.option.billingMode === "per_set")
    .reduce((s, l) => s + l.option.price, 0);
  const nonPrimaryShares: number[] = [];
  for (let idx = 1; idx < breakdown.pools.length; idx++) {
    const p = breakdown.pools[idx];
    nonPrimaryShares.push(
      p.setsSubtotal + p.cleaningFee + perSetRate * p.setIds.length
    );
  }
  const sumSecondary = nonPrimaryShares.reduce((a, b) => a + b, 0);
  const primaryTotal = Math.max(0, breakdown.grandTotal - sumSecondary);

  const insertedIds: string[] = [];
  try {
    for (let idx = 0; idx < breakdown.pools.length; idx++) {
      const pool = breakdown.pools[idx];
      const rowId =
        breakdown.pools.length === 1
          ? baseBookingId
          : `${baseBookingId}-${idx + 1}`;
      const rowTotal = idx === 0 ? primaryTotal : nonPrimaryShares[idx - 1];

      const encodedAddons = encodeBookingAddonsWithMeta({
        addonIds,
        poolSetIds: pool.setIds,
        groupId: breakdown.pools.length > 1 ? baseBookingId : undefined,
        totalSetsInBooking: breakdown.totalSets,
        setupNote: idx === 0 && note ? note : undefined,
      });

      await insertBookingStrict({
        id: rowId,
        groupId: baseBookingId,
        source: "manual",
        hallId: input.hallId,
        date: pool.date,
        startTime: pool.startTime,
        hours: pool.hours,
        guests: 15,
        seating: input.hallId === "maly" ? "negotiations" : "theater",
        addons: encodedAddons,
        printItems: [],
        payerType: "individual",
        inn: null,
        companyName: null,
        customerName,
        customerPhone,
        contactMethod: "call",
        totalRub: rowTotal,
        status: "pending",
        eventSlug: null,
        createdAt,
      });
      insertedIds.push(rowId);
    }
  } catch (err) {
    for (const id of insertedIds) {
      await deleteBookingById(id);
    }
    return {
      ok: false,
      userMessage:
        err instanceof Error ? err.message : "Не удалось сохранить ручную бронь",
      calendarWarning: null,
    };
  }

  const confirmed = await confirmBookingWorkflow(baseBookingId, actorLabel);
  if (!confirmed.ok) {
    // Если слот оказался занят — удаляем черновик, чтобы не оставлять ложный pending-холд
    for (const id of insertedIds) {
      await deleteBookingById(id);
    }
    safeRevalidateHome();
    return confirmed;
  }

  return confirmed;
}
