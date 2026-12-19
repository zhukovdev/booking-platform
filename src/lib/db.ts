import { HallId, RENTAL_SETS, SeatingFormat } from "@/data/halls";
import { getBookingGroupId, setIdsForTimeRange } from "@/lib/pricing";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import {
  BookingRecord,
  BookingStatus,
  GuestEventRecord,
  ManualBlockRecord,
  ProposalLogRecord,
  VipOfferRecord,
} from "@/types/records";

if (typeof window !== "undefined") {
  throw new Error("src/lib/db.ts must only be imported on the server");
}

export type {
  BookingRecord,
  BookingStatus,
  GuestEventRecord,
  ManualBlockRecord,
  ProposalLogRecord,
  VipOfferRecord,
};
export { isSupabaseConfigured };

function futureIsoDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

interface MemoryStore {
  bookings: BookingRecord[];
  blocks: ManualBlockRecord[];
  settings: Record<string, string>;
  proposals: ProposalLogRecord[];
  guestEvents: Record<string, GuestEventRecord>;
  vipOffers: Record<string, VipOfferRecord>;
  nextBlockId: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __bookingPlatformMem: MemoryStore | undefined;
}

function getMem(): MemoryStore {
  if (!globalThis.__bookingPlatformMem) {
    const now = new Date().toISOString();
    globalThis.__bookingPlatformMem = {
      bookings: [],
      blocks: [],
      settings: {
        enable_print_pack: "true",
      },
      proposals: [],
      guestEvents: {
        demo: {
          slug: "demo",
          bookingId: null,
          title: "Стратегическая сессия совета директоров и партнёров",
          hallId: "alpha",
          eventDate: futureIsoDays(7),
          startTime: "09:00",
          endTime: "19:00",
          organizerNote:
            "Сбор участников с 09:00 на 2 этаже исторического здания на ул. Примерная, 8.",
          createdAt: now,
        },
      },
      vipOffers: {
        demo: {
          slug: "demo",
          clientName: "ГК «Развитие» — Алексей Морозов",
          hallId: "beta",
          durationLabel:
            "Зал «Бета» (60 м², до 50 гостей) · Полный день: 3 сета (09:00–23:00)",
          customPriceRub: 27000,
          comment:
            "Индивидуальные условия при аренде от 3 сетов: подключение к Wi-Fi, проектор с экраном на все сеты, финальный клининг и парковка во дворе для спикера уже включены в фиксированную стоимость.",
          validUntil: futureIsoDays(5),
          status: "sent",
          clientContact: null,
          acceptedAt: null,
          createdAt: now,
        },
      },
      nextBlockId: 1,
    };
  }
  return globalThis.__bookingPlatformMem;
}

export class DatabaseOperationError extends Error {
  readonly scope: string;

  constructor(scope: string, cause?: unknown) {
    const detail =
      cause instanceof Error
        ? cause.message
        : typeof cause === "object" && cause !== null && "message" in cause
          ? String((cause as { message: unknown }).message)
          : String(cause ?? "Unknown database error");
    super(`[${scope}] ${detail}`);
    this.name = "DatabaseOperationError";
    this.scope = scope;
  }
}

function logDbError(scope: string, error: unknown): void {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error);
  console.error(`[SupabaseError:${scope}]`, msg);
}

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapBookingRow(row: Record<string, unknown>): BookingRecord {
  return {
    id: String(row.id),
    hallId: row.hall_id as HallId,
    date: String(row.date),
    startTime: String(row.start_time),
    hours: Number(row.hours),
    guests: Number(row.guests ?? 18),
    seating: row.seating as SeatingFormat,
    addons: parseJsonArray(row.addons_json),
    printItems: parseJsonArray(row.print_items_json),
    payerType: row.payer_type as "individual" | "company",
    inn: row.inn ? String(row.inn) : null,
    companyName: row.company_name ? String(row.company_name) : null,
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    contactMethod: row.contact_method as "telegram" | "whatsapp" | "call",
    totalRub: Number(row.total_rub),
    status: row.status as BookingStatus,
    eventSlug: row.event_slug ? String(row.event_slug) : null,
    createdAt: String(row.created_at),
    groupId: row.group_id ? String(row.group_id) : null,
    googleEventId: row.google_event_id ? String(row.google_event_id) : null,
    source: row.source === "manual" ? "manual" : "site",
    confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
    confirmedBy: row.confirmed_by ? String(row.confirmed_by) : null,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    cancelledBy: row.cancelled_by ? String(row.cancelled_by) : null,
  };
}

/** Postgres/PostgREST: колонка или функция ещё не созданы (миграция не применена) */
function isMissingSchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: unknown }).code ?? "");
  return (
    code === "PGRST204" ||
    code === "PGRST202" ||
    code === "42703" ||
    code === "42883"
  );
}

function bookingToRow(record: BookingRecord, withExtended: boolean) {
  const base: Record<string, unknown> = {
    id: record.id,
    hall_id: record.hallId,
    date: record.date,
    start_time: record.startTime,
    hours: record.hours,
    guests: record.guests,
    seating: record.seating,
    addons_json: record.addons,
    print_items_json: record.printItems,
    payer_type: record.payerType,
    inn: record.inn,
    company_name: record.companyName,
    customer_name: record.customerName,
    customer_phone: record.customerPhone,
    contact_method: record.contactMethod,
    total_rub: record.totalRub,
    status: record.status,
    event_slug: record.eventSlug,
    created_at: record.createdAt,
  };
  if (withExtended) {
    base.group_id = getBookingGroupId(record);
    base.source = record.source ?? "site";
  }
  return base;
}

function mapGuestEventRow(row: Record<string, unknown>): GuestEventRecord {
  return {
    slug: String(row.slug),
    bookingId: row.booking_id ? String(row.booking_id) : null,
    title: String(row.title),
    hallId: row.hall_id as HallId,
    eventDate: String(row.event_date),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    organizerNote: row.organizer_note ? String(row.organizer_note) : null,
    createdAt: String(row.created_at),
  };
}

function mapVipOfferRow(row: Record<string, unknown>): VipOfferRecord {
  return {
    slug: String(row.slug),
    clientName: String(row.client_name),
    hallId: row.hall_id as HallId,
    durationLabel: String(row.duration_label),
    customPriceRub: Number(row.custom_price_rub),
    comment: row.comment ? String(row.comment) : null,
    validUntil: String(row.valid_until),
    status: row.status === "accepted" ? "accepted" : "sent",
    clientContact: row.client_contact ? String(row.client_contact) : null,
    acceptedAt: row.accepted_at ? String(row.accepted_at) : null,
    createdAt: String(row.created_at),
  };
}

// ============================================================================
// Health check helper
// ============================================================================

export async function checkSupabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  error: string | null;
}> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return { configured: false, connected: false, error: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set" };
  }
  try {
    const { error } = await sb.from("settings").select("key").limit(1);
    if (error) {
      logDbError("healthCheck", error);
      return { configured: true, connected: false, error: error.message };
    }
    return { configured: true, connected: true, error: null };
  } catch (err) {
    logDbError("healthCheck", err);
    return {
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

// ============================================================================
// 1. Заявки (bookings)
// ============================================================================

export async function createBooking(
  record: BookingRecord
): Promise<BookingRecord> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    getMem().bookings.unshift(record);
    return record;
  }

  try {
    let { data, error } = await sb
      .from("bookings")
      .insert(bookingToRow(record, true))
      .select("*")
      .single();

    // До применения миграции колонок group_id/source ещё нет — пишем без них
    if (error && isMissingSchemaError(error)) {
      ({ data, error } = await sb
        .from("bookings")
        .insert(bookingToRow(record, false))
        .select("*")
        .single());
    }

    if (error || !data) {
      logDbError("createBooking", error);
      throw new DatabaseOperationError("createBooking", error);
    }
    return mapBookingRow(data);
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      throw err;
    }
    logDbError("createBooking", err);
    throw new DatabaseOperationError("createBooking", err);
  }
}

export async function getBookingById(id: string): Promise<BookingRecord | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().bookings.find((b) => b.id === id) ?? null;
  }

  try {
    const { data, error } = await sb
      .from("bookings")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      logDbError("getBookingById", error);
      return null;
    }
    return data ? mapBookingRow(data) : null;
  } catch (err) {
    logDbError("getBookingById", err);
    return null;
  }
}

export async function listBookings(limit = 100): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().bookings.slice(0, limit);
  }

  try {
    const { data, error } = await sb
      .from("bookings")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      logDbError("listBookings", error);
      return [];
    }
    return (data ?? []).map(mapBookingRow);
  } catch (err) {
    logDbError("listBookings", err);
    return [];
  }
}

export async function listActiveBookingsForHallDate(
  hallId: HallId,
  date: string
): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().bookings.filter(
      (b) => b.hallId === hallId && b.date === date && b.status !== "cancelled"
    );
  }

  try {
    const { data, error } = await sb
      .from("bookings")
      .select("*")
      .eq("hall_id", hallId)
      .eq("date", date)
      .neq("status", "cancelled");
    if (error) {
      logDbError("listActiveBookingsForHallDate", error);
      return [];
    }
    return (data ?? []).map(mapBookingRow);
  } catch (err) {
    logDbError("listActiveBookingsForHallDate", err);
    return [];
  }
}

export async function updateBookingStatus(
  id: string,
  status: BookingStatus
): Promise<BookingRecord | null> {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) return null;

  const sb = getSupabaseAdmin();
  if (!sb) {
    let primary: BookingRecord | null = null;
    for (const item of getMem().bookings) {
      if (item.id === safeId || item.id.startsWith(`${safeId}-`)) {
        item.status = status;
        if (!primary) primary = item;
      }
    }
    return primary;
  }

  try {
    const { data, error } = await sb
      .from("bookings")
      .update({ status })
      .or(`id.eq.${safeId},id.like.${safeId}-%`)
      .select("*");
    if (error) {
      logDbError("updateBookingStatus", error);
      return null;
    }
    const rows = data ?? [];
    return rows.length > 0 ? mapBookingRow(rows[0]) : null;
  } catch (err) {
    logDbError("updateBookingStatus", err);
    return null;
  }
}

/**
 * Строгая запись брони (для ручного закрытия слота в /admin):
 * без тихого отката в память — при ошибке Supabase бросает исключение.
 */
export async function insertBookingStrict(
  record: BookingRecord
): Promise<BookingRecord> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    getMem().bookings.unshift(record);
    return record;
  }
  const { data, error } = await sb
    .from("bookings")
    .insert(bookingToRow(record, true))
    .select("*")
    .single();
  if (error || !data) {
    logDbError("insertBookingStrict", error);
    if (isMissingSchemaError(error)) {
      throw new Error(
        "В Supabase не применена миграция supabase/migrations/20261207_calendar_sync_slot_locks.sql"
      );
    }
    throw new Error(error?.message || "Не удалось сохранить бронь");
  }
  return mapBookingRow(data);
}

export async function deleteBookingById(id: string): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const mem = getMem();
    mem.bookings = mem.bookings.filter((b) => b.id !== id);
    return;
  }
  try {
    const { error } = await sb.from("bookings").delete().eq("id", id);
    if (error) logDbError("deleteBookingById", error);
  } catch (err) {
    logDbError("deleteBookingById", err);
  }
}

// ============================================================================
// 1a. Заявка целиком (группа блоков сетов): атомарное подтверждение / отмена
// ============================================================================

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

function memGroupRows(idOrGroupId: string): BookingRecord[] {
  const mem = getMem();
  const match = mem.bookings.find(
    (b) => b.id === idOrGroupId || getBookingGroupId(b) === idOrGroupId
  );
  const resolved = match ? getBookingGroupId(match) : idOrGroupId;
  return mem.bookings.filter(
    (b) => b.id === resolved || getBookingGroupId(b) === resolved
  );
}

export async function listBookingsByGroup(
  groupId: string
): Promise<BookingRecord[]> {
  const g = sanitizeId(groupId);
  if (!g) return [];
  const sb = getSupabaseAdmin();
  if (!sb) return memGroupRows(g);

  try {
    // Снимаем только суффикс пула (-1, -2) у многопульных ID (SH8-693697-1 -> SH8-693697),
    // не трогая основной ID вида SH8-693697!
    const baseKey = g.replace(/^([^-]+-[^-]+)-\d+$/, "$1");
    let { data, error } = await sb
      .from("bookings")
      .select("*")
      .or(`group_id.eq.${g},id.eq.${g},group_id.eq.${baseKey},id.eq.${baseKey}`)
      .order("date", { ascending: true })
      .order("start_time", { ascending: true });
    if (error && isMissingSchemaError(error)) {
      ({ data, error } = await sb
        .from("bookings")
        .select("*")
        .or(`id.eq.${baseKey},id.like.${baseKey}-%`)
        .order("date", { ascending: true })
        .order("start_time", { ascending: true }));
    }
    if (error) {
      logDbError("listBookingsByGroup", error);
      return [];
    }
    return (data ?? []).map(mapBookingRow);
  } catch (err) {
    logDbError("listBookingsByGroup", err);
    return [];
  }
}

/** Все активные (pending + confirmed) брони на дату по всем залам */
export async function listActiveBookingsForDate(
  date: string
): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().bookings.filter(
      (b) => b.date === date && b.status !== "cancelled"
    );
  }
  try {
    const { data, error } = await sb
      .from("bookings")
      .select("*")
      .eq("date", date)
      .neq("status", "cancelled");
    if (error) {
      logDbError("listActiveBookingsForDate", error);
      return [];
    }
    return (data ?? []).map(mapBookingRow);
  } catch (err) {
    logDbError("listActiveBookingsForDate", err);
    return [];
  }
}

/** Ближайшие подтверждённые брони начиная с даты (YYYY-MM-DD) */
export async function listUpcomingConfirmedBookings(
  fromDate: string,
  limit = 60
): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem()
      .bookings.filter((b) => b.status === "confirmed" && b.date >= fromDate)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
      )
      .slice(0, limit);
  }
  try {
    const { data, error } = await sb
      .from("bookings")
      .select("*")
      .eq("status", "confirmed")
      .gte("date", fromDate)
      .order("date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(limit);
    if (error) {
      logDbError("listUpcomingConfirmedBookings", error);
      return [];
    }
    return (data ?? []).map(mapBookingRow);
  } catch (err) {
    logDbError("listUpcomingConfirmedBookings", err);
    return [];
  }
}

/** Ожидающие решения (pending) заявки для команды /pending в Telegram */
export async function listPendingBookings(limit = 40): Promise<BookingRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem()
      .bookings.filter((b) => b.status === "pending")
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
      )
      .slice(0, limit);
  }
  try {
    const { data, error } = await sb
      .from("bookings")
      .select("*")
      .eq("status", "pending")
      .order("date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(limit);
    if (error) {
      logDbError("listPendingBookings", error);
      return [];
    }
    return (data ?? []).map(mapBookingRow);
  } catch (err) {
    logDbError("listPendingBookings", err);
    return [];
  }
}

/**
 * Записывает / очищает google_event_id строки брони.
 * onlyIfEmpty=true — не перезаписывает уже сохранённый ID (защита от дублей).
 */
export async function setBookingGoogleEventId(
  rowId: string,
  eventId: string | null,
  options?: { onlyIfEmpty?: boolean }
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const row = getMem().bookings.find((b) => b.id === rowId);
    if (!row) return false;
    if (options?.onlyIfEmpty && row.googleEventId) return false;
    row.googleEventId = eventId;
    return true;
  }
  try {
    let query = sb
      .from("bookings")
      .update({ google_event_id: eventId })
      .eq("id", rowId);
    if (options?.onlyIfEmpty) query = query.is("google_event_id", null);
    const { data, error } = await query.select("id");
    if (error) {
      logDbError("setBookingGoogleEventId", error);
      return false;
    }
    return (data ?? []).length > 0;
  } catch (err) {
    logDbError("setBookingGoogleEventId", err);
    return false;
  }
}

export type GroupDbCode =
  | "confirmed"
  | "already_confirmed"
  | "cancelled"
  | "already_cancelled"
  | "is_cancelled"
  | "conflict"
  | "not_found"
  | "migration_missing"
  | "error";

export interface GroupDbConflict {
  kind: "booking" | "manual_block" | "race";
  groupId: string | null;
  hallId?: string;
  date?: string;
  setId?: string;
}

export interface GroupDbResult {
  ok: boolean;
  code: GroupDbCode;
  groupId?: string;
  conflict?: GroupDbConflict;
  wasConfirmed?: boolean;
  googleEventIds?: string[];
  errorMessage?: string;
}

function memConfirmGroup(groupId: string, actor: string): GroupDbResult {
  const mem = getMem();
  const rows = memGroupRows(groupId);
  if (rows.length === 0) return { ok: false, code: "not_found" };
  const resolvedGroupId = getBookingGroupId(rows[0]);
  if (rows.some((r) => r.status === "cancelled")) {
    return { ok: false, code: "is_cancelled", groupId: resolvedGroupId };
  }
  const pending = rows.filter((r) => r.status === "pending");
  if (pending.length === 0) {
    return { ok: true, code: "already_confirmed", groupId: resolvedGroupId };
  }

  for (const row of pending) {
    const wanted = setIdsForTimeRange(row.startTime, row.hours);
    for (const other of mem.bookings) {
      if (other.status !== "confirmed") continue;
      if (getBookingGroupId(other) === resolvedGroupId || other.id === resolvedGroupId) {
        continue;
      }
      if (other.hallId !== row.hallId || other.date !== row.date) continue;
      const busy = setIdsForTimeRange(other.startTime, other.hours);
      const hit = wanted.find((s) => busy.includes(s));
      if (hit) {
        return {
          ok: false,
          code: "conflict",
          groupId: resolvedGroupId,
          conflict: {
            kind: "booking",
            groupId: getBookingGroupId(other),
            hallId: row.hallId,
            date: row.date,
            setId: hit,
          },
        };
      }
    }
    for (const block of mem.blocks) {
      if (block.hallId !== row.hallId || block.date !== row.date) continue;
      const hit = RENTAL_SETS.find(
        (s) =>
          wanted.includes(s.id) &&
          block.startHour < s.endHour &&
          block.endHour > s.startHour
      );
      if (hit) {
        return {
          ok: false,
          code: "conflict",
          groupId: resolvedGroupId,
          conflict: {
            kind: "manual_block",
            groupId: `блокировка #${block.id}`,
            hallId: row.hallId,
            date: row.date,
            setId: hit.id,
          },
        };
      }
    }
  }

  const now = new Date().toISOString();
  for (const row of pending) {
    row.status = "confirmed";
    row.confirmedAt = now;
    row.confirmedBy = actor;
    row.cancelledAt = null;
    row.cancelledBy = null;
  }
  return { ok: true, code: "confirmed", groupId: resolvedGroupId };
}

function memCancelGroup(groupId: string, actor: string): GroupDbResult {
  const rows = memGroupRows(groupId);
  if (rows.length === 0) return { ok: false, code: "not_found" };
  const resolvedGroupId = getBookingGroupId(rows[0]);
  const active = rows.filter((r) => r.status !== "cancelled");
  const googleEventIds = rows
    .flatMap((r) => (r.googleEventId ?? "").split(","))
    .map((s) => s.trim())
    .filter(Boolean);

  if (active.length === 0 && googleEventIds.length === 0) {
    return {
      ok: true,
      code: "already_cancelled",
      groupId: resolvedGroupId,
      googleEventIds: [],
    };
  }
  const wasConfirmed = active.some((r) => r.status === "confirmed");
  const now = new Date().toISOString();
  for (const row of rows) {
    row.status = "cancelled";
    row.googleEventId = null;
    row.cancelledAt = row.cancelledAt ?? now;
    row.cancelledBy = actor || row.cancelledBy;
  }
  return {
    ok: true,
    code: active.length === 0 ? "already_cancelled" : "cancelled",
    groupId: resolvedGroupId,
    wasConfirmed,
    googleEventIds,
  };
}

function mapRpcResult(raw: unknown): GroupDbResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rawCode = String(r.code ?? "error");
  const conflict: GroupDbConflict | undefined =
    rawCode === "conflict"
      ? {
          kind:
            r.conflict_kind === "manual_block"
              ? "manual_block"
              : r.conflict_kind === "race"
                ? "race"
                : "booking",
          groupId: r.conflict_group_id ? String(r.conflict_group_id) : null,
          hallId: r.hall_id ? String(r.hall_id) : undefined,
          date: r.date ? String(r.date) : undefined,
          setId: r.set_id ? String(r.set_id) : undefined,
        }
      : undefined;
  const rawEventIds = Array.isArray(r.google_event_ids)
    ? r.google_event_ids
        .flatMap((v) => String(v ?? "").split(","))
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  return {
    ok: Boolean(r.ok),
    code: (rawCode as GroupDbCode) ?? "error",
    groupId: r.group_id ? String(r.group_id) : undefined,
    conflict,
    wasConfirmed: Boolean(r.was_confirmed),
    googleEventIds: rawEventIds,
  };
}

/**
 * Атомарно подтверждает ВСЕ сеты заявки (или ни одного).
 * В Supabase работает через SQL-функцию confirm_booking_group: проверка конфликтов,
 * блокировка строк и частичный уникальный индекс booking_slots.
 */
export async function confirmBookingGroupInDb(
  groupId: string,
  actor: string
): Promise<GroupDbResult> {
  const g = sanitizeId(groupId);
  if (!g) return { ok: false, code: "not_found" };
  const sb = getSupabaseAdmin();
  if (!sb) return memConfirmGroup(g, actor);

  try {
    const { data, error } = await sb.rpc("confirm_booking_group", {
      p_group_id: g,
      p_actor: actor,
    });
    if (error) {
      logDbError("confirmBookingGroupInDb", error);
      if (isMissingSchemaError(error)) {
        return { ok: false, code: "migration_missing" };
      }
      return { ok: false, code: "error", errorMessage: error.message };
    }
    const result = mapRpcResult(data);
    if (result.code === "cancelled") {
      return { ok: false, code: "is_cancelled" };
    }
    return result;
  } catch (err) {
    logDbError("confirmBookingGroupInDb", err);
    return {
      ok: false,
      code: "error",
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Атомарно отменяет все строки заявки (слоты сразу освобождаются триггером). */
export async function cancelBookingGroupInDb(
  groupId: string,
  actor: string
): Promise<GroupDbResult> {
  const g = sanitizeId(groupId);
  if (!g) return { ok: false, code: "not_found" };
  const sb = getSupabaseAdmin();
  if (!sb) return memCancelGroup(g, actor);

  try {
    const { data, error } = await sb.rpc("cancel_booking_group", {
      p_group_id: g,
      p_actor: actor,
    });
    if (error) {
      logDbError("cancelBookingGroupInDb", error);
      if (isMissingSchemaError(error)) {
        return { ok: false, code: "migration_missing" };
      }
      return { ok: false, code: "error", errorMessage: error.message };
    }
    return mapRpcResult(data);
  } catch (err) {
    logDbError("cancelBookingGroupInDb", err);
    return {
      ok: false,
      code: "error",
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

// ============================================================================
// 2. Ручные блокировки слотов (manual_blocks)
// ============================================================================

export async function createManualBlock(input: {
  hallId: HallId;
  date: string;
  startHour: number;
  endHour: number;
  note: string;
}): Promise<ManualBlockRecord> {
  const sb = getSupabaseAdmin();
  const createdAt = new Date().toISOString();

  if (!sb) {
    const mem = getMem();
    const rec: ManualBlockRecord = {
      id: mem.nextBlockId++,
      hallId: input.hallId,
      date: input.date,
      startHour: input.startHour,
      endHour: input.endHour,
      note: input.note,
      createdAt,
    };
    mem.blocks.unshift(rec);
    return rec;
  }

  const { data, error } = await sb
    .from("manual_blocks")
    .insert({
      hall_id: input.hallId,
      date: input.date,
      start_hour: input.startHour,
      end_hour: input.endHour,
      note: input.note,
      created_at: createdAt,
    })
    .select("*")
    .single();

  if (error || !data) {
    logDbError("createManualBlock", error);
    throw new Error(error?.message || "Не удалось сохранить блокировку слота");
  }

  return {
    id: Number(data.id),
    hallId: data.hall_id as HallId,
    date: String(data.date),
    startHour: Number(data.start_hour),
    endHour: Number(data.end_hour),
    note: String(data.note ?? ""),
    createdAt: String(data.created_at),
  };
}

export async function listManualBlocks(
  limit = 100
): Promise<ManualBlockRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().blocks.slice(0, limit);
  }

  try {
    const { data, error } = await sb
      .from("manual_blocks")
      .select("*")
      .order("date", { ascending: false })
      .order("start_hour", { ascending: true })
      .limit(limit);

    if (error) {
      logDbError("listManualBlocks", error);
      return [];
    }

    return (data ?? []).map((r) => ({
      id: Number(r.id),
      hallId: r.hall_id as HallId,
      date: String(r.date),
      startHour: Number(r.start_hour),
      endHour: Number(r.end_hour),
      note: String(r.note ?? ""),
      createdAt: String(r.created_at),
    }));
  } catch (err) {
    logDbError("listManualBlocks", err);
    return [];
  }
}

export async function listManualBlocksForHallDate(
  hallId: HallId,
  date: string
): Promise<ManualBlockRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().blocks.filter(
      (b) => b.hallId === hallId && b.date === date
    );
  }

  try {
    const { data, error } = await sb
      .from("manual_blocks")
      .select("*")
      .eq("hall_id", hallId)
      .eq("date", date)
      .order("start_hour", { ascending: true });

    if (error) {
      logDbError("listManualBlocksForHallDate", error);
      return [];
    }

    return (data ?? []).map((r) => ({
      id: Number(r.id),
      hallId: r.hall_id as HallId,
      date: String(r.date),
      startHour: Number(r.start_hour),
      endHour: Number(r.end_hour),
      note: String(r.note ?? ""),
      createdAt: String(r.created_at),
    }));
  } catch (err) {
    logDbError("listManualBlocksForHallDate", err);
    return [];
  }
}

export async function deleteManualBlock(id: number): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const mem = getMem();
    mem.blocks = mem.blocks.filter((b) => b.id !== id);
    return;
  }

  const { error } = await sb.from("manual_blocks").delete().eq("id", id);
  if (error) {
    logDbError("deleteManualBlock", error);
    throw new DatabaseOperationError("deleteManualBlock", error);
  }
}

// ============================================================================
// 3. Настройки (settings) + Telegram + тумблер полиграфии
// ============================================================================

export async function getSetting(key: string): Promise<string | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().settings[key] ?? null;
  }

  try {
    const { data, error } = await sb
      .from("settings")
      .select("value")
      .eq("key", key)
      .maybeSingle();

    if (error) {
      logDbError(`getSetting(${key})`, error);
      return getMem().settings[key] ?? null;
    }

    return data && typeof data.value === "string" && data.value.length > 0
      ? data.value
      : null;
  } catch (err) {
    logDbError(`getSetting(${key})`, err);
    return getMem().settings[key] ?? null;
  }
}

export async function setSetting(key: string, value: string): Promise<void> {
  const clean = value.trim();
  getMem().settings[key] = clean;

  const sb = getSupabaseAdmin();
  if (!sb) return;

  try {
    const { error } = await sb
      .from("settings")
      .upsert(
        { key, value: clean, updated_at: new Date().toISOString() },
        { onConflict: "key" }
      );
    if (error) {
      logDbError(`setSetting(${key})`, error);
      throw new Error(error.message);
    }
  } catch (err) {
    logDbError(`setSetting(${key})`, err);
    throw err;
  }
}

export async function isPrintPackEnabled(): Promise<boolean> {
  const val = await getSetting("enable_print_pack");
  if (val === null) return true;
  return val !== "false";
}

export async function getTelegramConfig(): Promise<{
  botToken: string | null;
  chatId: string | null;
}> {
  const [dbToken, dbChat] = await Promise.all([
    getSetting("telegram_bot_token"),
    getSetting("telegram_chat_id"),
  ]);
  const botToken =
    dbToken || process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
  const chatId = dbChat || process.env.TELEGRAM_CHAT_ID?.trim() || null;
  return { botToken, chatId };
}

// ============================================================================
// 4. Журнал коммерческих предложений (proposal_logs)
// ============================================================================

export async function logProposalEvent(
  input: ProposalLogRecord
): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    getMem().proposals.unshift({
      ...input,
      createdAt: new Date().toISOString(),
    });
    return;
  }

  try {
    const { error } = await sb.from("proposal_logs").insert({
      hall_id: input.hallId,
      event_date: input.eventDate,
      start_time: input.startTime,
      hours: input.hours,
      guests: input.guests,
      seating: input.seating,
      addons_json: input.addons,
      print_items_json: input.printItems,
      payer_type: input.payerType,
      inn: input.inn,
      company_name: input.companyName,
      total_rub: input.totalRub,
    });
    if (error) logDbError("logProposalEvent", error);
  } catch (err) {
    logDbError("logProposalEvent", err);
  }
}

// ============================================================================
// 5. Страницы-приглашения для гостей (/event/[slug])
// ============================================================================

export async function getGuestEventBySlug(
  slug: string
): Promise<GuestEventRecord | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().guestEvents[slug] ?? null;
  }

  try {
    const { data, error } = await sb
      .from("guest_events")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();

    if (error) {
      logDbError("getGuestEventBySlug", error);
      return slug === "demo" ? (getMem().guestEvents["demo"] ?? null) : null;
    }

    if (!data && slug === "demo") {
      return getMem().guestEvents["demo"] ?? null;
    }
    return data ? mapGuestEventRow(data) : null;
  } catch (err) {
    logDbError("getGuestEventBySlug", err);
    return slug === "demo" ? (getMem().guestEvents["demo"] ?? null) : null;
  }
}

export async function createOrUpdateGuestEvent(input: {
  slug: string;
  bookingId: string | null;
  title: string;
  hallId: HallId;
  eventDate: string;
  startTime: string;
  endTime: string;
  organizerNote?: string | null;
}): Promise<GuestEventRecord> {
  const sb = getSupabaseAdmin();
  const createdAt = new Date().toISOString();

  if (!sb) {
    const mem = getMem();
    const rec: GuestEventRecord = {
      slug: input.slug,
      bookingId: input.bookingId,
      title: input.title,
      hallId: input.hallId,
      eventDate: input.eventDate,
      startTime: input.startTime,
      endTime: input.endTime,
      organizerNote: input.organizerNote ?? null,
      createdAt,
    };
    mem.guestEvents[input.slug] = rec;
    if (input.bookingId) {
      const b = mem.bookings.find((item) => item.id === input.bookingId);
      if (b) b.eventSlug = input.slug;
    }
    return rec;
  }

  const { data, error } = await sb
    .from("guest_events")
    .upsert(
      {
        slug: input.slug,
        booking_id: input.bookingId,
        title: input.title,
        hall_id: input.hallId,
        event_date: input.eventDate,
        start_time: input.startTime,
        end_time: input.endTime,
        organizer_note: input.organizerNote ?? null,
      },
      { onConflict: "slug" }
    )
    .select("*")
    .single();

  if (error || !data) {
    logDbError("createOrUpdateGuestEvent", error);
    throw new Error(error?.message || "Не удалось сохранить страницу приглашения");
  }

  if (input.bookingId) {
    const { error: linkErr } = await sb
      .from("bookings")
      .update({ event_slug: input.slug })
      .eq("id", input.bookingId);
    if (linkErr) logDbError("linkBookingEventSlug", linkErr);
  }

  return mapGuestEventRow(data);
}

// ============================================================================
// 6. Персональные VIP-предложения (/offer/[slug])
// ============================================================================

export async function listVipOffers(limit = 50): Promise<VipOfferRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return Object.values(getMem().vipOffers)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  try {
    const { data, error } = await sb
      .from("vip_offers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      logDbError("listVipOffers", error);
      return [];
    }
    return (data ?? []).map(mapVipOfferRow);
  } catch (err) {
    logDbError("listVipOffers", err);
    return [];
  }
}

export async function getVipOfferBySlug(
  slug: string
): Promise<VipOfferRecord | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return getMem().vipOffers[slug] ?? null;
  }

  try {
    const { data, error } = await sb
      .from("vip_offers")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();

    if (error) {
      logDbError("getVipOfferBySlug", error);
      return slug === "demo" ? (getMem().vipOffers["demo"] ?? null) : null;
    }

    if (!data && slug === "demo") {
      return getMem().vipOffers["demo"] ?? null;
    }
    return data ? mapVipOfferRow(data) : null;
  } catch (err) {
    logDbError("getVipOfferBySlug", err);
    return slug === "demo" ? (getMem().vipOffers["demo"] ?? null) : null;
  }
}

export async function createVipOffer(input: {
  slug: string;
  clientName: string;
  hallId: HallId;
  durationLabel: string;
  customPriceRub: number;
  comment: string | null;
  validUntil: string;
}): Promise<VipOfferRecord> {
  const sb = getSupabaseAdmin();
  const createdAt = new Date().toISOString();

  if (!sb) {
    const rec: VipOfferRecord = {
      slug: input.slug,
      clientName: input.clientName,
      hallId: input.hallId,
      durationLabel: input.durationLabel,
      customPriceRub: input.customPriceRub,
      comment: input.comment,
      validUntil: input.validUntil,
      status: "sent",
      clientContact: null,
      acceptedAt: null,
      createdAt,
    };
    getMem().vipOffers[input.slug] = rec;
    return rec;
  }

  const { data, error } = await sb
    .from("vip_offers")
    .upsert(
      {
        slug: input.slug,
        client_name: input.clientName,
        hall_id: input.hallId,
        duration_label: input.durationLabel,
        custom_price_rub: input.customPriceRub,
        comment: input.comment,
        valid_until: input.validUntil,
        status: "sent",
      },
      { onConflict: "slug" }
    )
    .select("*")
    .single();

  if (error || !data) {
    logDbError("createVipOffer", error);
    throw new Error(error?.message || "Не удалось создать VIP-предложение");
  }
  return mapVipOfferRow(data);
}

export async function acceptVipOffer(
  slug: string,
  clientContact: string | null
): Promise<VipOfferRecord | null> {
  const acceptedAt = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (!sb) {
    const offer = getMem().vipOffers[slug];
    if (!offer) return null;
    offer.status = "accepted";
    offer.clientContact = clientContact;
    offer.acceptedAt = acceptedAt;
    return offer;
  }

  const { data, error } = await sb
    .from("vip_offers")
    .update({
      status: "accepted",
      client_contact: clientContact,
      accepted_at: acceptedAt,
    })
    .eq("slug", slug)
    .select("*")
    .maybeSingle();

  if (error) {
    logDbError("acceptVipOffer", error);
    throw new DatabaseOperationError("acceptVipOffer", error);
  }
  return data ? mapVipOfferRow(data) : null;
}
