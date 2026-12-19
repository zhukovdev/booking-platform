import { describe, expect, it } from "vitest";
import {
  BusyInterval,
  findFirstAvailableSet,
  getSetAvailability,
  isRangeAvailable,
} from "@/lib/schedule";

describe("schedule interval availability", () => {
  const busy: BusyInterval[] = [
    { startHour: 9, endHour: 14, kind: "booked", label: "Занято" },
    { startHour: 19, endHour: 23, kind: "hold", label: "В резерве" },
  ];

  it("allows adjacent non-overlapping intervals and blocks overlapping ones", () => {
    expect(isRangeAvailable(14, 5, busy)).toBe(true);
    expect(isRangeAvailable(9, 5, busy)).toBe(false);
    expect(isRangeAvailable(13, 2, busy)).toBe(false);
    expect(isRangeAvailable(18, 2, busy)).toBe(false);
  });

  it("enforces venue opening hours (09:00–23:00)", () => {
    expect(isRangeAvailable(8, 2, [])).toBe(false);
    expect(isRangeAvailable(20, 4, [])).toBe(false);
    expect(isRangeAvailable(9, 14, [])).toBe(true);
  });

  it("prioritizes booked status over hold when multiple intervals overlap", () => {
    const state = getSetAvailability("morning", [
      { startHour: 9, endHour: 14, kind: "hold" },
      { startHour: 10, endHour: 12, kind: "booked" },
    ]);
    expect(state.available).toBe(false);
    expect(state.kind).toBe("booked");
  });

  it("finds first available set in chronological order", () => {
    expect(findFirstAvailableSet(busy)).toBe("day");
    expect(
      findFirstAvailableSet([
        ...busy,
        { startHour: 14, endHour: 19, kind: "booked" },
      ])
    ).toBeNull();
  });
});
