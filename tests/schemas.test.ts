import { describe, expect, it } from "vitest";
import {
  AdminPostActionSchema,
  AdminPutManualBlockSchema,
  BookingRequestSchema,
  TelegramUpdateSchema,
  isNotPastMoscowDate,
  todayMoscowIso,
} from "@/lib/schemas";

describe("BookingRequestSchema validation", () => {
  it("accepts a valid individual booking payload", () => {
    const res = BookingRequestSchema.safeParse({
      hallId: "alpha",
      daySelections: [{ date: "2026-12-25", setIds: ["morning", "day"] }],
      guests: 24,
      seating: "theater",
      addons: [],
      payerType: "individual",
      name: "Алексей Смирнов",
      phone: "+7 (999) 123-45-67",
      contactMethod: "telegram",
    });

    expect(res.success).toBe(true);
  });

  it("rejects impossible calendar dates such as 2026-02-30", () => {
    const res = BookingRequestSchema.safeParse({
      hallId: "maly",
      daySelections: [{ date: "2026-02-30", setIds: ["morning"] }],
      payerType: "individual",
      name: "Иван",
      phone: "+79991234567",
    });

    expect(res.success).toBe(false);
  });

  it("enforces valid Russian INN checksum on company bookings", () => {
    const badInn = BookingRequestSchema.safeParse({
      hallId: "beta",
      daySelections: [{ date: "2026-12-25", setIds: ["morning"] }],
      payerType: "company",
      inn: "7707083899",
      name: "ООО Ромашка",
      phone: "+79991234567",
    });
    expect(badInn.success).toBe(false);

    const validInn = BookingRequestSchema.safeParse({
      hallId: "beta",
      daySelections: [{ date: "2026-12-25", setIds: ["morning"] }],
      payerType: "company",
      inn: "7707083893",
      companyName: "ПАО Сбербанк",
      name: "Мария",
      phone: "+79991234567",
    });
    expect(validInn.success).toBe(true);
  });

  it("rejects guest counts exceeding the selected hall maxCapacity", () => {
    const overMaly = BookingRequestSchema.safeParse({
      hallId: "maly", // maxCapacity = 20
      daySelections: [{ date: "2026-12-25", setIds: ["morning"] }],
      guests: 25,
      payerType: "individual",
      name: "Ольга",
      phone: "+79991234567",
    });
    expect(overMaly.success).toBe(false);

    const okBeta = BookingRequestSchema.safeParse({
      hallId: "beta", // maxCapacity = 50
      daySelections: [{ date: "2026-12-25", setIds: ["morning"] }],
      guests: 50,
      payerType: "individual",
      name: "Ольга",
      phone: "+79991234567",
    });
    expect(okBeta.success).toBe(true);
  });

  it("evaluates past/today dates strictly in Europe/Moscow across UTC midnight boundary", () => {
    // 2026-12-22 21:30 UTC == 2026-12-23 00:30 MSK
    const utcLateEvening = new Date("2026-12-22T21:30:00.000Z");
    expect(todayMoscowIso(utcLateEvening)).toBe("2026-12-23");
    expect(isNotPastMoscowDate("2026-12-22", utcLateEvening)).toBe(false);
    expect(isNotPastMoscowDate("2026-12-23", utcLateEvening)).toBe(true);
  });

  it("rejects NaN, Infinity, and out-of-range hours in Admin schemas and validates Telegram updates", () => {
    expect(
      AdminPutManualBlockSchema.safeParse({
        hallId: "maly",
        date: "2026-12-28",
        startHour: Number.NaN,
        endHour: 14,
      }).success
    ).toBe(false);

    expect(
      AdminPutManualBlockSchema.safeParse({
        hallId: "maly",
        date: "2026-12-28",
        startHour: 8, // venue opens at 09:00
        endHour: 14,
      }).success
    ).toBe(false);

    expect(
      AdminPutManualBlockSchema.safeParse({
        hallId: "maly",
        date: "2026-12-28",
        startHour: 14,
        endHour: 19,
        note: "Техперерыв",
      }).success
    ).toBe(true);

    expect(
      AdminPostActionSchema.safeParse({
        action: "create_vip_offer",
        clientName: "ООО Тест",
        durationLabel: "Полный день",
        customPriceRub: Number.POSITIVE_INFINITY,
        validUntil: "2026-12-30",
      }).success
    ).toBe(false);

    expect(TelegramUpdateSchema.safeParse({ foo: "bar" }).success).toBe(false);
    expect(
      TelegramUpdateSchema.safeParse({
        update_id: 1001,
        message: { chat: { id: 123 }, text: "/start" },
      }).success
    ).toBe(true);
  });
});
