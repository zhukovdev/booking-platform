import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { QueryResultRow } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as getHealth } from "@/app/api/health/route";
import {
  BookingRecord,
  DatabaseOperationError,
  cancelBookingGroupInDb,
  confirmBookingGroupInDb,
  createBooking,
  createBookingsGroup,
  createManualBlock,
  createOrUpdateGuestEvent,
  getBookingById,
  getGuestEventBySlug,
  getSetting,
  getVipOfferBySlug,
  listBookingsByGroup,
  mapManualBlockRow,
  setBookingGoogleEventId,
  setSetting,
  toIsoTimestamp,
  toSafeInt,
} from "@/lib/db";
import { PgDriver, PgQueryable, setPgDriverForTests } from "@/lib/pg";
import { runMigrations } from "../scripts/migrate.mjs";

function createPgliteDriver(pglite: PGlite): PgDriver {
  return {
    async query<R extends QueryResultRow = QueryResultRow>(
      text: string,
      values?: unknown[]
    ) {
      const res = await pglite.query<R>(text, values);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
    async withTransaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T> {
      return pglite.transaction(async (tx) =>
        fn({
          async query<R extends QueryResultRow = QueryResultRow>(
            text: string,
            values?: unknown[]
          ) {
            const res = await tx.query<R>(text, values);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
        })
      );
    },
  };
}

function sampleBooking(overrides: Partial<BookingRecord> = {}): BookingRecord {
  const id = overrides.id ?? "BKG-TEST2345";
  return {
    id,
    groupId: overrides.groupId ?? id,
    source: "site",
    hallId: "alpha",
    date: "2026-12-28",
    startTime: "09:00",
    hours: 5,
    guests: 18,
    seating: "negotiations",
    addons: ["projector", "__meta:sets:morning"],
    printItems: [],
    payerType: "individual",
    inn: null,
    companyName: null,
    customerName: "Иван Петров",
    customerPhone: "+79990001122",
    contactMethod: "telegram",
    totalRub: 13000,
    status: "pending",
    eventSlug: null,
    createdAt: "2026-12-22T12:00:00.000Z",
    ...overrides,
  };
}

describe("PostgreSQL migrations, strict row mappers, slot locks & healthcheck", () => {
  let pglite: PGlite;
  let driver: PgDriver;
  const migrationsDir = path.resolve(import.meta.dirname, "../db/migrations");

  beforeAll(async () => {
    pglite = new PGlite();
    driver = createPgliteDriver(pglite);
    setPgDriverForTests(driver);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    setPgDriverForTests(driver);
  });

  afterAll(async () => {
    setPgDriverForTests(null);
    await pglite.close();
  });

  it("applies 001_initial_schema.sql idempotently without demo seed pollution", async () => {
    const clientAdapter = {
      query: (sql: string, params?: unknown[]) =>
        pglite.query<Record<string, unknown>>(sql, params),
      exec: (sql: string) => pglite.exec(sql),
    };

    const firstRun = await runMigrations(clientAdapter, migrationsDir);
    expect(firstRun.applied).toEqual([
      "001_initial_schema.sql",
      "002_preserve_gcal_id_until_deleted.sql",
    ]);
    expect(firstRun.skipped).toEqual([]);

    const secondRun = await runMigrations(clientAdapter, migrationsDir);
    expect(secondRun.applied).toEqual([]);
    expect(secondRun.skipped).toEqual([
      "001_initial_schema.sql",
      "002_preserve_gcal_id_until_deleted.sql",
    ]);

    // Default non-secret setting is seeded, demo pages are NOT
    expect(await getSetting("enable_print_pack")).toBe("true");
    expect(await getGuestEventBySlug("demo")).toBeNull();
    expect(await getVipOfferBySlug("demo")).toBeNull();
  });

  it("strictly validates BIGINT strings, TIMESTAMPTZ Dates, and rejects malformed row values", () => {
    expect(toSafeInt("42", "id")).toBe(42);
    expect(() => toSafeInt("not-an-int", "id")).toThrow(DatabaseOperationError);
    expect(() => toSafeInt("99999999999999999999", "id")).toThrow(
      DatabaseOperationError
    );

    const ts = new Date("2026-12-22T15:30:00.000Z");
    expect(toIsoTimestamp(ts)).toBe("2026-12-22T15:30:00.000Z");

    const mappedBlock = mapManualBlockRow({
      id: "105",
      hall_id: "maly",
      date: "2026-12-29",
      start_hour: "9",
      end_hour: "14",
      note: "Техперерыв",
      created_at: ts,
    });
    expect(mappedBlock.id).toBe(105);
    expect(mappedBlock.startHour).toBe(9);
    expect(mappedBlock.endHour).toBe(14);
    expect(mappedBlock.createdAt).toBe("2026-12-22T15:30:00.000Z");
  });

  it("rolls back entire createBookingsGroup transaction if a pool row fails", async () => {
    const duplicateId = "BKG-ROLLBACK1";
    await expect(
      createBookingsGroup([
        sampleBooking({
          id: duplicateId,
          groupId: "BKG-GRP1",
          date: "2026-12-29",
        }),
        sampleBooking({
          id: duplicateId, // Primary key collision forces rollback of row 1 too
          groupId: "BKG-GRP1",
          date: "2026-12-30",
        }),
      ])
    ).rejects.toThrow(DatabaseOperationError);

    expect(await getBookingById(duplicateId)).toBeNull();
    expect(await listBookingsByGroup("BKG-GRP1")).toEqual([]);
  });

  it("enforces atomic slot locking (confirm -> conflict -> cancel -> re-confirm) via Postgres trigger & unique index", async () => {
    // Booking A wants Morning + Day (09:00–19:00, 10h)
    await createBookingsGroup([
      sampleBooking({
        id: "BKG-LOCKAAAA-1",
        groupId: "BKG-LOCKAAAA",
        hallId: "beta",
        date: "2026-12-30",
        startTime: "09:00",
        hours: 10,
      }),
      sampleBooking({
        id: "BKG-LOCKAAAA-2",
        groupId: "BKG-LOCKAAAA",
        hallId: "beta",
        date: "2026-12-31",
        startTime: "19:00",
        hours: 4,
      }),
    ]);

    // Booking B overlaps on Day set (14:00–23:00, 9h) on 2026-12-30
    await createBooking(
      sampleBooking({
        id: "BKG-LOCKBBBB",
        groupId: "BKG-LOCKBBBB",
        hallId: "beta",
        date: "2026-12-30",
        startTime: "14:00",
        hours: 9,
      })
    );

    const confirmA = await confirmBookingGroupInDb("BKG-LOCKAAAA", "tester");
    expect(confirmA.ok).toBe(true);
    expect(confirmA.code).toBe("confirmed");

    // Idempotent repeat confirm
    const repeatA = await confirmBookingGroupInDb("BKG-LOCKAAAA", "tester");
    expect(repeatA.ok).toBe(true);
    expect(repeatA.code).toBe("already_confirmed");

    // Overlapping Booking B must fail with conflict on 'day' set
    const confirmB = await confirmBookingGroupInDb("BKG-LOCKBBBB", "tester");
    expect(confirmB.ok).toBe(false);
    expect(confirmB.code).toBe("conflict");
    expect(confirmB.conflict?.groupId).toBe("BKG-LOCKAAAA");
    expect(confirmB.conflict?.setId).toBe("day");

    // Raw SQL bypass attempt must ALSO be blocked by uq_booking_slots_confirmed_hall_date_set
    await expect(
      driver.query("UPDATE bookings SET status = 'confirmed' WHERE id = $1", [
        "BKG-LOCKBBBB",
      ])
    ).rejects.toThrow();

    // Attach google_event_id and cancel Booking A -> slots are freed & event IDs returned
    await setBookingGoogleEventId("BKG-LOCKAAAA-1", "gcal-evt-1", {
      onlyIfEmpty: true,
    });
    const cancelA = await cancelBookingGroupInDb("BKG-LOCKAAAA", "tester");
    expect(cancelA.ok).toBe(true);
    expect(cancelA.code).toBe("cancelled");
    expect(cancelA.wasConfirmed).toBe(true);
    expect(cancelA.googleEventIds).toEqual(["gcal-evt-1"]);

    // Now Booking B can be confirmed cleanly
    const confirmBAfterCancel = await confirmBookingGroupInDb(
      "BKG-LOCKBBBB",
      "tester"
    );
    expect(confirmBAfterCancel.ok).toBe(true);
    expect(confirmBAfterCancel.code).toBe("confirmed");
  });

  it("links guest_events and bookings.event_slug inside a transaction and detects manual_blocks conflicts", async () => {
    await createBooking(
      sampleBooking({
        id: "BKG-GUEST111",
        groupId: "BKG-GUEST111",
        hallId: "maly",
        date: "2027-01-10",
        startTime: "09:00",
        hours: 5,
      })
    );

    const block = await createManualBlock({
      hallId: "maly",
      date: "2027-01-10",
      startHour: 10,
      endHour: 12,
      note: "Осмотр зала",
    });
    expect(typeof block.id).toBe("number");

    const blockedConfirm = await confirmBookingGroupInDb(
      "BKG-GUEST111",
      "admin"
    );
    expect(blockedConfirm.ok).toBe(false);
    expect(blockedConfirm.code).toBe("conflict");
    expect(blockedConfirm.conflict?.kind).toBe("manual_block");

    const ev = await createOrUpdateGuestEvent({
      slug: "ev-guest111",
      bookingId: "BKG-GUEST111",
      title: "Рабочая встреча",
      hallId: "maly",
      eventDate: "2027-01-10",
      startTime: "09:00",
      endTime: "14:00",
    });
    expect(ev.slug).toBe("ev-guest111");
    expect((await getBookingById("BKG-GUEST111"))?.eventSlug).toBe(
      "ev-guest111"
    );
  });

  it("forbids storing telegram_bot_token in settings and returns 200/503 on GET /api/health without leaking errors", async () => {
    await expect(
      setSetting("telegram_bot_token", "123456:SECRET")
    ).rejects.toThrow(/forbidden/i);
    await expect(getSetting("telegram_bot_token")).rejects.toThrow(
      /forbidden/i
    );

    // Connected Postgres -> HTTP 200
    const healthyRes = await getHealth();
    expect(healthyRes.status).toBe(200);
    const healthyJson = await healthyRes.json();
    expect(healthyJson.ok).toBe(true);
    expect(healthyJson.db).toEqual({ connected: true });

    // Unconfigured / Down Postgres -> HTTP 503, no internal error string, and fail-fast on createBooking
    setPgDriverForTests(null);
    vi.stubEnv("DATABASE_URL", "");

    const downRes = await getHealth();
    expect(downRes.status).toBe(503);
    const downJson = await downRes.json();
    expect(downJson.ok).toBe(false);
    expect(downJson.db).toEqual({ connected: false });
    expect("error" in downJson).toBe(false);
    expect("error" in downJson.db).toBe(false);

    await expect(
      createBooking(sampleBooking({ id: "BKG-NORAM123" }))
    ).rejects.toThrow(DatabaseOperationError);
  });
});
