import { revalidatePath } from "next/cache";
import {
  ADDON_OPTIONS,
  HallId,
  PRINT_PACK_OPTIONS,
  SetId,
  getAddonOptionsForHall,
} from "@/data/halls";
import { generateBookingId } from "@/lib/booking-id";
import {
  BookingRecord,
  GroupDbConflict,
  cancelBookingGroupInDb,
  confirmBookingGroupInDb,
  createBookingsGroup,
  deleteBookingsByGroup,
  listBookingsByGroup,
  setBookingGoogleEventId,
} from "@/lib/db";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  isGoogleCalendarConfigured,
} from "@/lib/google-calendar";
import { syncBookingGroupToGoogleSheets } from "@/lib/google-sheets";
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

const VALID_SET_PREFIXES: readonly SetId[] = ["morning", "day", "evening"];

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

interface ParsedGoogleEventRefs {
  bySet: Map<SetId, string>;
  legacyIds: string[];
  rawTokens: string[];
}

function parseGoogleEventRefs(raw: string | null | undefined): ParsedGoogleEventRefs {
  const bySet = new Map<SetId, string>();
  const legacyIds: string[] = [];
  const rawTokens = (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of rawTokens) {
    const eqIdx = token.indexOf("=");
    if (eqIdx > 0) {
      const candidateSet = token.slice(0, eqIdx) as SetId;
      const eventId = token.slice(eqIdx + 1).trim();
      if (
        (VALID_SET_PREFIXES as readonly string[]).includes(candidateSet) &&
        eventId.length > 0
      ) {
        bySet.set(candidateSet, eventId);
        continue;
      }
    }
    legacyIds.push(token);
  }

  return { bySet, legacyIds, rawTokens };
}

function serializeGoogleEventRefs(
  bySet: Map<SetId, string>,
  legacyIds: string[]
): string | null {
  const parts: string[] = [];
  for (const setId of VALID_SET_PREFIXES) {
    const evId = bySet.get(setId);
    if (evId) {
      parts.push(`${setId}=${evId}`);
    }
  }
  parts.push(...legacyIds);
  return parts.length > 0 ? parts.join(",") : null;
}

function extractEventIdFromToken(token: string): string {
  const eqIdx = token.indexOf("=");
  if (eqIdx > 0) {
    const candidateSet = token.slice(0, eqIdx);
    if ((VALID_SET_PREFIXES as readonly string[]).includes(candidateSet)) {
      return token.slice(eqIdx + 1).trim();
    }
  }
  return token.trim();
}

function rowHasMissingCalendarSets(row: BookingRecord): boolean {
  const rowSets = resolveRowSetIds(row);
  const parsed = parseGoogleEventRefs(row.googleEventId);
  if (parsed.legacyIds.length >= rowSets.length) return false;
  return rowSets.some((setId) => !parsed.bySet.has(setId));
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
 * Атомарно подтверждает все сеты заявки в БД и синхронизирует их с Google Calendar и Google Sheets.
 * - Идемпотентен: повторный клик не создаёт дублей, но досоздаёт недостающие сеты при прошлом частичном сбое.
 * - Ошибка внешнего Google API не откатывает подтверждение в PostgreSQL, а возвращает calendarWarning.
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
    return {
      ok: false,
      userMessage:
        dbRes.errorMessage || "Не удалось подтвердить заявку в базе данных.",
      calendarWarning: null,
    };
  }

  const resolvedGroupId = dbRes.groupId || bookingOrGroupId;
  const rows = await listBookingsByGroup(resolvedGroupId);

  const needsMissingCalendarSync =
    isGoogleCalendarConfigured() && rows.some(rowHasMissingCalendarSets);

  if (dbRes.code === "already_confirmed" && !needsMissingCalendarSync) {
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

  const totalBookingRub = rows.reduce((sum, r) => sum + r.totalRub, 0);
  const { addonsText, setupNote } = summarizeBookingAddons(rows);
  const calendarErrors: string[] = [];

  for (const row of rows) {
    const rowSets = resolveRowSetIds(row);
    const parsed = parseGoogleEventRefs(row.googleEventId);
    if (parsed.legacyIds.length >= rowSets.length) {
      continue;
    }

    let updated = false;
    for (const setId of rowSets) {
      if (parsed.bySet.has(setId)) {
        continue;
      }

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
        parsed.bySet.set(setId, eventId);
        updated = true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "ошибка Google Calendar API";
        console.error(
          JSON.stringify({
            scope: "googleCalendar.createError",
            groupId: resolvedGroupId,
            setId,
            message: msg,
          })
        );
        calendarErrors.push(msg);
      }
    }

    if (updated) {
      const serialized = serializeGoogleEventRefs(
        parsed.bySet,
        parsed.legacyIds
      );
      await setBookingGoogleEventId(row.id, serialized);
      row.googleEventId = serialized;
    }
  }

  const sheetsSync = await syncBookingGroupToGoogleSheets(
    rows,
    `Подтвердил: ${actorLabel}`
  );

  const warnings: string[] = [];
  if (calendarErrors.length > 0) {
    const uniqueErrors = Array.from(new Set(calendarErrors));
    warnings.push(`Календарь не обновился (${uniqueErrors[0]}).`);
  }
  if (sheetsSync.warning) {
    warnings.push(sheetsSync.warning);
  }
  const calendarWarning =
    warnings.length > 0
      ? `${warnings.join(" ")} Бронь в БД сохранена.`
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
 * из Google Календаря (404/410 = успех) и очищает google_event_id в БД
 * строго после подтверждённого удаления каждого события.
 */
export async function cancelBookingWorkflow(
  bookingOrGroupId: string,
  actorLabel: string
): Promise<CancelWorkflowResult> {
  const dbRes = await cancelBookingGroupInDb(bookingOrGroupId, actorLabel);
  if (!dbRes.ok) {
    if (dbRes.code === "not_found") {
      return {
        ok: false,
        userMessage: `Заявка ${bookingOrGroupId} не найдена.`,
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

  const rows = await listBookingsByGroup(resolvedGroupId);
  const calendarErrors: string[] = [];
  let deletedAnyOrphanedEvent = false;

  for (const row of rows) {
    const parsed = parseGoogleEventRefs(row.googleEventId);
    if (parsed.rawTokens.length === 0) {
      continue;
    }

    const remainingTokens: string[] = [];
    for (const token of parsed.rawTokens) {
      const eventId = extractEventIdFromToken(token);
      if (!eventId) continue;

      try {
        await deleteCalendarEvent(eventId);
        deletedAnyOrphanedEvent = true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "ошибка удаления из Google Календаря";
        console.error(
          JSON.stringify({
            scope: "googleCalendar.deleteError",
            groupId: resolvedGroupId,
            eventId,
            message: msg,
          })
        );
        calendarErrors.push(msg);
        remainingTokens.push(token);
      }
    }

    const nextStored =
      remainingTokens.length > 0 ? remainingTokens.join(",") : null;
    if (nextStored !== (row.googleEventId ?? null)) {
      await setBookingGoogleEventId(row.id, nextStored);
      row.googleEventId = nextStored;
    }
  }

  const sheetsSync =
    dbRes.code !== "already_cancelled" || deletedAnyOrphanedEvent
      ? await syncBookingGroupToGoogleSheets(rows, `Отменил: ${actorLabel}`)
      : { synced: false, warning: null };

  const warnings: string[] = [];
  if (calendarErrors.length > 0) {
    warnings.push(
      `Слот открыт на сайте, но событие в Google Календаре не удалилось (${calendarErrors[0]}).`
    );
  }
  if (sheetsSync.warning) {
    warnings.push(sheetsSync.warning);
  }
  const calendarWarning = warnings.length > 0 ? warnings.join(" ") : null;

  return {
    ok: true,
    alreadyCancelled:
      dbRes.code === "already_cancelled" &&
      !deletedAnyOrphanedEvent &&
      calendarErrors.length === 0,
    wasConfirmed: Boolean(dbRes.wasConfirmed),
    groupId: resolvedGroupId,
    userMessage:
      dbRes.code === "already_cancelled" && !deletedAnyOrphanedEvent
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
 * «Закрыть слот вручную» из /admin или Telegram:
 * создаёт confirmed-бронь в БД с атомарной проверкой конфликтов по всем сетам
 * и сразу синхронизирует её с Google Calendar и Google Sheets.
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

  const recordsToInsert: BookingRecord[] = breakdown.pools.map((pool, idx) => {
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

    return {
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
    };
  });

  try {
    await createBookingsGroup(recordsToInsert);
  } catch (err) {
    return {
      ok: false,
      userMessage:
        err instanceof Error ? err.message : "Не удалось сохранить ручную бронь",
      calendarWarning: null,
    };
  }

  const confirmed = await confirmBookingWorkflow(baseBookingId, actorLabel);
  if (!confirmed.ok) {
    await deleteBookingsByGroup(baseBookingId).catch(() => {});
    safeRevalidateHome();
    return confirmed;
  }

  return confirmed;
}
