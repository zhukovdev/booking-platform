import { QueryResultRow } from "pg";
import { HallId, SeatingFormat } from "@/data/halls";
import {
  PgQueryable,
  isDatabaseConfigured,
  pgQuery,
  withPgTransaction,
} from "@/lib/pg";
import { getBookingGroupId } from "@/lib/pricing";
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

const VALID_HALL_IDS: readonly HallId[] = ["alpha", "beta", "maly"];
const VALID_STATUSES: readonly BookingStatus[] = [
  "pending",
  "confirmed",
  "cancelled",
];
const VALID_SEATING: readonly SeatingFormat[] = [
  "theater",
  "negotiations",
  "buffet",
  "groups",
];
const FORBIDDEN_SECRET_SETTING_KEYS = new Set(["telegram_bot_token"]);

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
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error);
  console.error(
    JSON.stringify({
      scope: "postgres",
      operation: scope,
      message,
    })
  );
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

// ============================================================================
// Strictly Typed PostgreSQL Row Contracts & Mappers
// ============================================================================

export interface BookingRow extends QueryResultRow {
  id: string;
  group_id: string | null;
  source: string;
  hall_id: string;
  date: string;
  start_time: string;
  hours: number | string;
  guests: number | string | null;
  seating: string;
  addons_json: unknown;
  print_items_json: unknown;
  payer_type: string;
  inn: string | null;
  company_name: string | null;
  customer_name: string;
  customer_phone: string;
  contact_method: string;
  total_rub: number | string;
  status: string;
  event_slug: string | null;
  google_event_id: string | null;
  confirmed_at: Date | string | null;
  confirmed_by: string | null;
  cancelled_at: Date | string | null;
  cancelled_by: string | null;
  created_at: Date | string;
}

export interface ManualBlockRow extends QueryResultRow {
  id: string | number;
  hall_id: string;
  date: string;
  start_hour: number | string;
  end_hour: number | string;
  note: string | null;
  created_at: Date | string;
}

export interface SettingRow extends QueryResultRow {
  key: string;
  value: string;
  updated_at: Date | string;
}

export interface GuestEventRow extends QueryResultRow {
  slug: string;
  booking_id: string | null;
  title: string;
  hall_id: string;
  event_date: string;
  start_time: string;
  end_time: string;
  organizer_note: string | null;
  created_at: Date | string;
}

export interface VipOfferRow extends QueryResultRow {
  slug: string;
  client_name: string;
  hall_id: string;
  duration_label: string;
  custom_price_rub: number | string;
  comment: string | null;
  valid_until: string;
  status: string;
  client_contact: string | null;
  accepted_at: Date | string | null;
  created_at: Date | string;
}

export interface GroupRpcPayload {
  ok?: boolean;
  code?: string;
  group_id?: string | null;
  conflict_kind?: string | null;
  conflict_group_id?: string | null;
  hall_id?: string | null;
  date?: string | null;
  set_id?: string | null;
  was_confirmed?: boolean;
  google_event_ids?: unknown;
}

interface GroupRpcRow extends QueryResultRow {
  payload: GroupRpcPayload | null;
}

export function toSafeInt(val: number | string, field: string): number {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isSafeInteger(num)) {
    throw new DatabaseOperationError(
      "rowMapper",
      `Invalid integer in column "${field}"`
    );
  }
  return num;
}

export function toIsoTimestamp(val: Date | string): string {
  if (val instanceof Date) {
    return val.toISOString();
  }
  const parsed = Date.parse(val);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }
  return String(val);
}

function toNullableIsoTimestamp(val: Date | string | null | undefined): string | null {
  if (val === null || val === undefined) return null;
  return toIsoTimestamp(val);
}

export function parseJsonStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string") {
    try {
      const parsed: unknown = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseHallId(raw: string): HallId {
  if ((VALID_HALL_IDS as readonly string[]).includes(raw)) {
    return raw as HallId;
  }
  throw new DatabaseOperationError("rowMapper", `Invalid hall_id "${raw}"`);
}

function parseBookingStatus(raw: string): BookingStatus {
  if ((VALID_STATUSES as readonly string[]).includes(raw)) {
    return raw as BookingStatus;
  }
  throw new DatabaseOperationError("rowMapper", `Invalid booking status "${raw}"`);
}

function parseSeatingFormat(raw: string): SeatingFormat {
  if ((VALID_SEATING as readonly string[]).includes(raw)) {
    return raw as SeatingFormat;
  }
  if (raw === "classroom") return "groups";
  if (raw === "free") return "buffet";
  return "negotiations";
}

function parsePayerType(raw: string): "individual" | "company" {
  return raw === "company" ? "company" : "individual";
}

function parseContactMethod(raw: string): "telegram" | "whatsapp" | "call" {
  if (raw === "whatsapp" || raw === "call") return raw;
  return "telegram";
}

export function mapBookingRow(row: BookingRow): BookingRecord {
  return {
    id: String(row.id),
    groupId: row.group_id ? String(row.group_id) : null,
    source: row.source === "manual" ? "manual" : "site",
    hallId: parseHallId(String(row.hall_id)),
    date: String(row.date),
    startTime: String(row.start_time),
    hours: toSafeInt(row.hours, "bookings.hours"),
    guests:
      row.guests === null || row.guests === undefined
        ? 18
        : toSafeInt(row.guests, "bookings.guests"),
    seating: parseSeatingFormat(String(row.seating)),
    addons: parseJsonStringArray(row.addons_json),
    printItems: parseJsonStringArray(row.print_items_json),
    payerType: parsePayerType(String(row.payer_type)),
    inn: row.inn ? String(row.inn) : null,
    companyName: row.company_name ? String(row.company_name) : null,
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    contactMethod: parseContactMethod(String(row.contact_method)),
    totalRub: toSafeInt(row.total_rub, "bookings.total_rub"),
    status: parseBookingStatus(String(row.status)),
    eventSlug: row.event_slug ? String(row.event_slug) : null,
    googleEventId: row.google_event_id ? String(row.google_event_id) : null,
    confirmedAt: toNullableIsoTimestamp(row.confirmed_at),
    confirmedBy: row.confirmed_by ? String(row.confirmed_by) : null,
    cancelledAt: toNullableIsoTimestamp(row.cancelled_at),
    cancelledBy: row.cancelled_by ? String(row.cancelled_by) : null,
    createdAt: toIsoTimestamp(row.created_at),
  };
}

export function mapManualBlockRow(row: ManualBlockRow): ManualBlockRecord {
  return {
    id: toSafeInt(row.id, "manual_blocks.id"),
    hallId: parseHallId(String(row.hall_id)),
    date: String(row.date),
    startHour: toSafeInt(row.start_hour, "manual_blocks.start_hour"),
    endHour: toSafeInt(row.end_hour, "manual_blocks.end_hour"),
    note: String(row.note ?? ""),
    createdAt: toIsoTimestamp(row.created_at),
  };
}

export function mapGuestEventRow(row: GuestEventRow): GuestEventRecord {
  return {
    slug: String(row.slug),
    bookingId: row.booking_id ? String(row.booking_id) : null,
    title: String(row.title),
    hallId: parseHallId(String(row.hall_id)),
    eventDate: String(row.event_date),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    organizerNote: row.organizer_note ? String(row.organizer_note) : null,
    createdAt: toIsoTimestamp(row.created_at),
  };
}

export function mapVipOfferRow(row: VipOfferRow): VipOfferRecord {
  return {
    slug: String(row.slug),
    clientName: String(row.client_name),
    hallId: parseHallId(String(row.hall_id)),
    durationLabel: String(row.duration_label),
    customPriceRub: toSafeInt(row.custom_price_rub, "vip_offers.custom_price_rub"),
    comment: row.comment ? String(row.comment) : null,
    validUntil: String(row.valid_until),
    status: row.status === "accepted" ? "accepted" : "sent",
    clientContact: row.client_contact ? String(row.client_contact) : null,
    acceptedAt: toNullableIsoTimestamp(row.accepted_at),
    createdAt: toIsoTimestamp(row.created_at),
  };
}

// ============================================================================
// Health check helper
// ============================================================================

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
}> {
  if (!isDatabaseConfigured()) {
    return { configured: false, connected: false };
  }
  try {
    await pgQuery<{ ok: number }>("SELECT 1 AS ok");
    return { configured: true, connected: true };
  } catch (err) {
    logDbError("healthCheck", err);
    return { configured: true, connected: false };
  }
}

// ============================================================================
// 1. Заявки (bookings)
// ============================================================================

const INSERT_BOOKING_SQL = `
  INSERT INTO bookings (
    id,
    group_id,
    source,
    hall_id,
    date,
    start_time,
    hours,
    guests,
    seating,
    addons_json,
    print_items_json,
    payer_type,
    inn,
    company_name,
    customer_name,
    customer_phone,
    contact_method,
    total_rub,
    status,
    event_slug,
    created_at
  )
  VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9,
    $10::jsonb, $11::jsonb,
    $12, $13, $14, $15, $16, $17, $18, $19, $20, $21::timestamptz
  )
  RETURNING *
`;

function bookingInsertParams(record: BookingRecord): unknown[] {
  return [
    record.id,
    getBookingGroupId(record),
    record.source === "manual" ? "manual" : "site",
    record.hallId,
    record.date,
    record.startTime,
    record.hours,
    record.guests,
    record.seating,
    JSON.stringify(record.addons),
    JSON.stringify(record.printItems),
    record.payerType,
    record.inn,
    record.companyName,
    record.customerName,
    record.customerPhone,
    record.contactMethod,
    record.totalRub,
    record.status,
    record.eventSlug,
    record.createdAt,
  ];
}

async function insertBookingWithExecutor(
  executor: PgQueryable,
  record: BookingRecord
): Promise<BookingRecord> {
  const res = await executor.query<BookingRow>(
    INSERT_BOOKING_SQL,
    bookingInsertParams(record)
  );
  const row = res.rows[0];
  if (!row) {
    throw new DatabaseOperationError("insertBooking", "No row returned");
  }
  return mapBookingRow(row);
}

export async function createBooking(
  record: BookingRecord
): Promise<BookingRecord> {
  try {
    return await insertBookingWithExecutor({ query: pgQuery }, record);
  } catch (err) {
    logDbError("createBooking", err);
    if (err instanceof DatabaseOperationError) throw err;
    throw new DatabaseOperationError("createBooking", err);
  }
}

/**
 * Atomically inserts all pool rows of a booking inside a single PostgreSQL transaction.
 */
export async function createBookingsGroup(
  records: BookingRecord[]
): Promise<BookingRecord[]> {
  if (records.length === 0) return [];
  try {
    return await withPgTransaction(async (tx) => {
      const inserted: BookingRecord[] = [];
      for (const rec of records) {
        inserted.push(await insertBookingWithExecutor(tx, rec));
      }
      return inserted;
    });
  } catch (err) {
    logDbError("createBookingsGroup", err);
    if (err instanceof DatabaseOperationError) throw err;
    throw new DatabaseOperationError("createBookingsGroup", err);
  }
}

export async function insertBookingStrict(
  record: BookingRecord
): Promise<BookingRecord> {
  return createBooking(record);
}

export async function getBookingById(id: string): Promise<BookingRecord | null> {
  try {
    const res = await pgQuery<BookingRow>(
      "SELECT * FROM bookings WHERE id = $1 LIMIT 1",
      [id]
    );
    return res.rows[0] ? mapBookingRow(res.rows[0]) : null;
  } catch (err) {
    logDbError("getBookingById", err);
    throw new DatabaseOperationError("getBookingById", err);
  }
}

export async function listBookings(limit = 100): Promise<BookingRecord[]> {
  try {
    const res = await pgQuery<BookingRow>(
      "SELECT * FROM bookings ORDER BY created_at DESC LIMIT $1",
      [limit]
    );
    return res.rows.map(mapBookingRow);
  } catch (err) {
    logDbError("listBookings", err);
    throw new DatabaseOperationError("listBookings", err);
  }
}

export async function listActiveBookingsForHallDate(
  hallId: HallId,
  date: string
): Promise<BookingRecord[]> {
  try {
    const res = await pgQuery<BookingRow>(
      `SELECT * FROM bookings
       WHERE hall_id = $1 AND date = $2 AND status <> 'cancelled'
       ORDER BY start_time ASC`,
      [hallId, date]
    );
    return res.rows.map(mapBookingRow);
  } catch (err) {
    logDbError("listActiveBookingsForHallDate", err);
    throw new DatabaseOperationError("listActiveBookingsForHallDate", err);
  }
}

export async function updateBookingStatus(
  id: string,
  status: BookingStatus
): Promise<BookingRecord | null> {
  const safeId = sanitizeId(id);
  if (!safeId) return null;

  try {
    const res = await pgQuery<BookingRow>(
      `UPDATE bookings
       SET status = $2
       WHERE id = $1 OR group_id = $1 OR id LIKE $3
       RETURNING *`,
      [safeId, status, `${safeId}-%`]
    );
    return res.rows[0] ? mapBookingRow(res.rows[0]) : null;
  } catch (err) {
    logDbError("updateBookingStatus", err);
    throw new DatabaseOperationError("updateBookingStatus", err);
  }
}

export async function deleteBookingById(id: string): Promise<void> {
  try {
    await pgQuery("DELETE FROM bookings WHERE id = $1", [id]);
  } catch (err) {
    logDbError("deleteBookingById", err);
    throw new DatabaseOperationError("deleteBookingById", err);
  }
}

export async function deleteBookingsByGroup(groupId: string): Promise<void> {
  const clean = sanitizeId(groupId);
  if (!clean) return;
  try {
    await pgQuery("DELETE FROM bookings WHERE group_id = $1 OR id = $1", [
      clean,
    ]);
  } catch (err) {
    logDbError("deleteBookingsByGroup", err);
    throw new DatabaseOperationError("deleteBookingsByGroup", err);
  }
}

// ============================================================================
// 1a. Заявка целиком (группа блоков сетов): атомарное подтверждение / отмена
// ============================================================================

export async function listBookingsByGroup(
  groupId: string
): Promise<BookingRecord[]> {
  const g = sanitizeId(groupId);
  if (!g) return [];
  const baseKey = g.replace(/^([^-]+-[^-]+)-\d+$/, "$1");

  try {
    const res = await pgQuery<BookingRow>(
      `SELECT * FROM bookings
       WHERE group_id = $1 OR id = $1 OR group_id = $2 OR id = $2
       ORDER BY date ASC, start_time ASC`,
      [g, baseKey]
    );
    return res.rows.map(mapBookingRow);
  } catch (err) {
    logDbError("listBookingsByGroup", err);
    throw new DatabaseOperationError("listBookingsByGroup", err);
  }
}

export async function listActiveBookingsForDate(
  date: string
): Promise<BookingRecord[]> {
  try {
    const res = await pgQuery<BookingRow>(
      `SELECT * FROM bookings
       WHERE date = $1 AND status <> 'cancelled'
       ORDER BY hall_id ASC, start_time ASC`,
      [date]
    );
    return res.rows.map(mapBookingRow);
  } catch (err) {
    logDbError("listActiveBookingsForDate", err);
    throw new DatabaseOperationError("listActiveBookingsForDate", err);
  }
}

export async function listUpcomingConfirmedBookings(
  fromDate: string,
  limit = 60
): Promise<BookingRecord[]> {
  try {
    const res = await pgQuery<BookingRow>(
      `SELECT * FROM bookings
       WHERE status = 'confirmed' AND date >= $1
       ORDER BY date ASC, start_time ASC
       LIMIT $2`,
      [fromDate, limit]
    );
    return res.rows.map(mapBookingRow);
  } catch (err) {
    logDbError("listUpcomingConfirmedBookings", err);
    throw new DatabaseOperationError("listUpcomingConfirmedBookings", err);
  }
}

export async function listPendingBookings(limit = 40): Promise<BookingRecord[]> {
  try {
    const res = await pgQuery<BookingRow>(
      `SELECT * FROM bookings
       WHERE status = 'pending'
       ORDER BY date ASC, start_time ASC
       LIMIT $1`,
      [limit]
    );
    return res.rows.map(mapBookingRow);
  } catch (err) {
    logDbError("listPendingBookings", err);
    throw new DatabaseOperationError("listPendingBookings", err);
  }
}

export async function setBookingGoogleEventId(
  rowId: string,
  eventId: string | null,
  options?: { onlyIfEmpty?: boolean }
): Promise<boolean> {
  try {
    const sql = options?.onlyIfEmpty
      ? "UPDATE bookings SET google_event_id = $2 WHERE id = $1 AND google_event_id IS NULL RETURNING id"
      : "UPDATE bookings SET google_event_id = $2 WHERE id = $1 RETURNING id";
    const res = await pgQuery<{ id: string }>(sql, [rowId, eventId]);
    return res.rows.length > 0;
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

function mapRpcPayload(raw: GroupRpcPayload | null | undefined): GroupDbResult {
  const r: GroupRpcPayload = raw ?? {};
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

  const validCodes: readonly GroupDbCode[] = [
    "confirmed",
    "already_confirmed",
    "cancelled",
    "already_cancelled",
    "is_cancelled",
    "conflict",
    "not_found",
    "error",
  ];
  const code: GroupDbCode = (validCodes as readonly string[]).includes(rawCode)
    ? (rawCode as GroupDbCode)
    : "error";

  return {
    ok: Boolean(r.ok),
    code,
    groupId: r.group_id ? String(r.group_id) : undefined,
    conflict,
    wasConfirmed: Boolean(r.was_confirmed),
    googleEventIds: rawEventIds,
  };
}

export async function confirmBookingGroupInDb(
  groupId: string,
  actor: string
): Promise<GroupDbResult> {
  const g = sanitizeId(groupId);
  if (!g) return { ok: false, code: "not_found" };

  try {
    const res = await pgQuery<GroupRpcRow>(
      "SELECT confirm_booking_group($1, $2) AS payload",
      [g, actor]
    );
    const result = mapRpcPayload(res.rows[0]?.payload);
    if (result.code === "cancelled") {
      return { ok: false, code: "is_cancelled", groupId: result.groupId };
    }
    return result;
  } catch (err) {
    logDbError("confirmBookingGroupInDb", err);
    return {
      ok: false,
      code: "error",
      errorMessage: "Ошибка базы данных при подтверждении заявки.",
    };
  }
}

export async function cancelBookingGroupInDb(
  groupId: string,
  actor: string
): Promise<GroupDbResult> {
  const g = sanitizeId(groupId);
  if (!g) return { ok: false, code: "not_found" };

  try {
    const res = await pgQuery<GroupRpcRow>(
      "SELECT cancel_booking_group($1, $2) AS payload",
      [g, actor]
    );
    return mapRpcPayload(res.rows[0]?.payload);
  } catch (err) {
    logDbError("cancelBookingGroupInDb", err);
    return {
      ok: false,
      code: "error",
      errorMessage: "Ошибка базы данных при отмене заявки.",
    };
  }
}

// ============================================================================
// 2. Ручные блокировки слотов (manual_blocks)
// ============================================================================

export class ManualBlockConflictError extends Error {
  readonly bookingId: string;
  readonly setId: string;

  constructor(bookingId: string, setId: string) {
    super(
      `Интервал пересекается с уже подтверждённой бронью ${bookingId} (сет ${setId}).`
    );
    this.name = "ManualBlockConflictError";
    this.bookingId = bookingId;
    this.setId = setId;
  }
}

export async function createManualBlock(input: {
  hallId: HallId;
  date: string;
  startHour: number;
  endHour: number;
  note: string;
}): Promise<ManualBlockRecord> {
  try {
    return await withPgTransaction(async (tx) => {
      const conflictRes = await tx.query<{ booking_id: string; set_id: string }>(
        `SELECT s.booking_id, s.set_id
         FROM booking_slots s
         WHERE s.hall_id = $1
           AND s.date = $2
           AND s.status = 'confirmed'
           AND $3 < (CASE s.set_id WHEN 'morning' THEN 14 WHEN 'day' THEN 19 ELSE 23 END)
           AND $4 > (CASE s.set_id WHEN 'morning' THEN 9  WHEN 'day' THEN 14 ELSE 19 END)
         LIMIT 1`,
        [input.hallId, input.date, input.startHour, input.endHour]
      );
      if (conflictRes.rows[0]) {
        throw new ManualBlockConflictError(
          String(conflictRes.rows[0].booking_id),
          String(conflictRes.rows[0].set_id)
        );
      }

      const res = await tx.query<ManualBlockRow>(
        `INSERT INTO manual_blocks (hall_id, date, start_hour, end_hour, note)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [input.hallId, input.date, input.startHour, input.endHour, input.note]
      );
      const row = res.rows[0];
      if (!row) {
        throw new DatabaseOperationError("createManualBlock", "No row returned");
      }
      return mapManualBlockRow(row);
    });
  } catch (err) {
    if (err instanceof ManualBlockConflictError) throw err;
    logDbError("createManualBlock", err);
    if (err instanceof DatabaseOperationError) throw err;
    throw new DatabaseOperationError("createManualBlock", err);
  }
}

export async function listManualBlocks(
  limit = 100
): Promise<ManualBlockRecord[]> {
  try {
    const res = await pgQuery<ManualBlockRow>(
      `SELECT * FROM manual_blocks
       ORDER BY date DESC, start_hour ASC
       LIMIT $1`,
      [limit]
    );
    return res.rows.map(mapManualBlockRow);
  } catch (err) {
    logDbError("listManualBlocks", err);
    throw new DatabaseOperationError("listManualBlocks", err);
  }
}

export async function listManualBlocksForHallDate(
  hallId: HallId,
  date: string
): Promise<ManualBlockRecord[]> {
  try {
    const res = await pgQuery<ManualBlockRow>(
      `SELECT * FROM manual_blocks
       WHERE hall_id = $1 AND date = $2
       ORDER BY start_hour ASC`,
      [hallId, date]
    );
    return res.rows.map(mapManualBlockRow);
  } catch (err) {
    logDbError("listManualBlocksForHallDate", err);
    throw new DatabaseOperationError("listManualBlocksForHallDate", err);
  }
}

export async function deleteManualBlock(id: number): Promise<void> {
  try {
    await pgQuery("DELETE FROM manual_blocks WHERE id = $1", [id]);
  } catch (err) {
    logDbError("deleteManualBlock", err);
    throw new DatabaseOperationError("deleteManualBlock", err);
  }
}

// ============================================================================
// 3. Настройки (settings) + Telegram + тумблер полиграфии
// ============================================================================

export async function getSetting(key: string): Promise<string | null> {
  if (FORBIDDEN_SECRET_SETTING_KEYS.has(key)) {
    throw new Error(
      `Reading secret key "${key}" from settings table is forbidden; use environment variables`
    );
  }

  try {
    const res = await pgQuery<Pick<SettingRow, "value">>(
      "SELECT value FROM settings WHERE key = $1 LIMIT 1",
      [key]
    );
    const val = res.rows[0]?.value;
    return typeof val === "string" && val.length > 0 ? val : null;
  } catch (err) {
    logDbError(`getSetting(${key})`, err);
    throw new DatabaseOperationError(`getSetting(${key})`, err);
  }
}

export async function setSetting(key: string, value: string): Promise<void> {
  if (FORBIDDEN_SECRET_SETTING_KEYS.has(key)) {
    throw new Error(
      `Storing secret key "${key}" in settings table is forbidden; configure it in .env`
    );
  }

  const clean = value.trim();
  try {
    await pgQuery(
      `INSERT INTO settings (key, value, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value,
           updated_at = EXCLUDED.updated_at`,
      [key, clean]
    );
  } catch (err) {
    logDbError(`setSetting(${key})`, err);
    throw new DatabaseOperationError(`setSetting(${key})`, err);
  }
}

export async function isPrintPackEnabled(): Promise<boolean> {
  try {
    const val = await getSetting("enable_print_pack");
    if (val === null) return true;
    return val !== "false";
  } catch {
    // Public storefront SSR falls back to static default constant without storing anything in RAM
    return true;
  }
}

/**
 * Секретный токен бота читается строго из серверного окружения (TELEGRAM_BOT_TOKEN).
 * Несекретный ID чата уведомлений берётся из TELEGRAM_CHAT_ID или таблицы settings.
 */
export async function getTelegramConfig(): Promise<{
  botToken: string | null;
  chatId: string | null;
}> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
  const envChatId = process.env.TELEGRAM_CHAT_ID?.trim() || null;

  let dbChatId: string | null = null;
  if (isDatabaseConfigured()) {
    try {
      dbChatId = await getSetting("telegram_chat_id");
    } catch {
      dbChatId = null;
    }
  }

  return {
    botToken,
    chatId: dbChatId || envChatId,
  };
}

// ============================================================================
// 4. Журнал коммерческих предложений (proposal_logs)
// ============================================================================

export async function logProposalEvent(
  input: ProposalLogRecord
): Promise<void> {
  try {
    await pgQuery(
      `INSERT INTO proposal_logs (
         hall_id,
         event_date,
         start_time,
         hours,
         guests,
         seating,
         addons_json,
         print_items_json,
         payer_type,
         inn,
         company_name,
         total_rub
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12)`,
      [
        input.hallId,
        input.eventDate,
        input.startTime,
        input.hours,
        input.guests,
        input.seating,
        JSON.stringify(input.addons),
        JSON.stringify(input.printItems),
        input.payerType,
        input.inn,
        input.companyName,
        input.totalRub,
      ]
    );
  } catch (err) {
    logDbError("logProposalEvent", err);
    throw new DatabaseOperationError("logProposalEvent", err);
  }
}

// ============================================================================
// 5. Страницы-приглашения для гостей (/event/[slug])
// ============================================================================

export async function getGuestEventBySlug(
  slug: string
): Promise<GuestEventRecord | null> {
  try {
    const res = await pgQuery<GuestEventRow>(
      "SELECT * FROM guest_events WHERE slug = $1 LIMIT 1",
      [slug]
    );
    return res.rows[0] ? mapGuestEventRow(res.rows[0]) : null;
  } catch (err) {
    logDbError("getGuestEventBySlug", err);
    throw new DatabaseOperationError("getGuestEventBySlug", err);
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
  try {
    return await withPgTransaction(async (tx) => {
      const res = await tx.query<GuestEventRow>(
        `INSERT INTO guest_events (
           slug,
           booking_id,
           title,
           hall_id,
           event_date,
           start_time,
           end_time,
           organizer_note
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (slug) DO UPDATE
         SET booking_id = EXCLUDED.booking_id,
             title = EXCLUDED.title,
             hall_id = EXCLUDED.hall_id,
             event_date = EXCLUDED.event_date,
             start_time = EXCLUDED.start_time,
             end_time = EXCLUDED.end_time,
             organizer_note = EXCLUDED.organizer_note
         RETURNING *`,
        [
          input.slug,
          input.bookingId,
          input.title,
          input.hallId,
          input.eventDate,
          input.startTime,
          input.endTime,
          input.organizerNote ?? null,
        ]
      );

      const row = res.rows[0];
      if (!row) {
        throw new DatabaseOperationError(
          "createOrUpdateGuestEvent",
          "No row returned"
        );
      }

      if (input.bookingId) {
        await tx.query("UPDATE bookings SET event_slug = $1 WHERE id = $2", [
          input.slug,
          input.bookingId,
        ]);
      }

      return mapGuestEventRow(row);
    });
  } catch (err) {
    logDbError("createOrUpdateGuestEvent", err);
    if (err instanceof DatabaseOperationError) throw err;
    throw new DatabaseOperationError("createOrUpdateGuestEvent", err);
  }
}

// ============================================================================
// 6. Персональные VIP-предложения (/offer/[slug])
// ============================================================================

export async function listVipOffers(limit = 50): Promise<VipOfferRecord[]> {
  try {
    const res = await pgQuery<VipOfferRow>(
      "SELECT * FROM vip_offers ORDER BY created_at DESC LIMIT $1",
      [limit]
    );
    return res.rows.map(mapVipOfferRow);
  } catch (err) {
    logDbError("listVipOffers", err);
    throw new DatabaseOperationError("listVipOffers", err);
  }
}

export async function getVipOfferBySlug(
  slug: string
): Promise<VipOfferRecord | null> {
  try {
    const res = await pgQuery<VipOfferRow>(
      "SELECT * FROM vip_offers WHERE slug = $1 LIMIT 1",
      [slug]
    );
    return res.rows[0] ? mapVipOfferRow(res.rows[0]) : null;
  } catch (err) {
    logDbError("getVipOfferBySlug", err);
    throw new DatabaseOperationError("getVipOfferBySlug", err);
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
  try {
    const res = await pgQuery<VipOfferRow>(
      `INSERT INTO vip_offers (
         slug,
         client_name,
         hall_id,
         duration_label,
         custom_price_rub,
         comment,
         valid_until,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'sent')
       ON CONFLICT (slug) DO UPDATE
       SET client_name = EXCLUDED.client_name,
           hall_id = EXCLUDED.hall_id,
           duration_label = EXCLUDED.duration_label,
           custom_price_rub = EXCLUDED.custom_price_rub,
           comment = EXCLUDED.comment,
           valid_until = EXCLUDED.valid_until,
           status = 'sent'
       RETURNING *`,
      [
        input.slug,
        input.clientName,
        input.hallId,
        input.durationLabel,
        input.customPriceRub,
        input.comment,
        input.validUntil,
      ]
    );
    const row = res.rows[0];
    if (!row) {
      throw new DatabaseOperationError("createVipOffer", "No row returned");
    }
    return mapVipOfferRow(row);
  } catch (err) {
    logDbError("createVipOffer", err);
    if (err instanceof DatabaseOperationError) throw err;
    throw new DatabaseOperationError("createVipOffer", err);
  }
}

export async function acceptVipOffer(
  slug: string,
  clientContact: string | null
): Promise<VipOfferRecord | null> {
  try {
    const res = await pgQuery<VipOfferRow>(
      `UPDATE vip_offers
       SET status = 'accepted',
           client_contact = $2,
           accepted_at = now()
       WHERE slug = $1
       RETURNING *`,
      [slug, clientContact]
    );
    return res.rows[0] ? mapVipOfferRow(res.rows[0]) : null;
  } catch (err) {
    logDbError("acceptVipOffer", err);
    throw new DatabaseOperationError("acceptVipOffer", err);
  }
}
