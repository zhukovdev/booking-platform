import { describe, expect, it } from "vitest";
import { BookingRequestSchema } from "@/lib/schemas";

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
});
