import { describe, expect, it } from "vitest";
import { CLEANING_FEE_RUB, PRINT_PACK_OPTIONS, getAddonOptionsForHall } from "@/data/halls";
import {
  calculateSetRentalPrice,
  decodeBookingAddonsWithMeta,
  encodeBookingAddonsWithMeta,
  getBookingGroupId,
  getHallById,
  hasMiddayGap,
  normalizeDaySelections,
  setIdsForTimeRange,
} from "@/lib/pricing";

describe("pricing & rental pools", () => {
  it("detects midday gap (morning + evening without day)", () => {
    expect(hasMiddayGap(["morning", "evening"])).toBe(true);
    expect(hasMiddayGap(["evening", "morning"])).toBe(true);
    expect(hasMiddayGap(["morning"])).toBe(false);
    expect(hasMiddayGap(["morning", "day"])).toBe(false);
    expect(hasMiddayGap(["day", "evening"])).toBe(false);
    expect(hasMiddayGap(["morning", "day", "evening"])).toBe(false);
  });

  it("merges contiguous sets on the same date into a single pool with one cleaning fee", () => {
    const hall = getHallById("alpha");
    const breakdown = calculateSetRentalPrice(
      "alpha",
      [{ date: "2026-12-24", setIds: ["day", "morning"] }],
      [],
      []
    );

    expect(breakdown.poolsCount).toBe(1);
    expect(breakdown.totalSets).toBe(2);
    expect(breakdown.pools[0].startTime).toBe("09:00");
    expect(breakdown.pools[0].endTime).toBe("19:00");
    expect(breakdown.pools[0].hours).toBe(10);
    expect(breakdown.cleaningTotal).toBe(CLEANING_FEE_RUB);
    expect(breakdown.grandTotal).toBe(
      hall.pricing.sets.morning + hall.pricing.sets.day + CLEANING_FEE_RUB
    );
  });

  it("creates separate pools across multiple days and unlocks individual terms from 3 sets", () => {
    const hall = getHallById("beta");
    const addons = getAddonOptionsForHall("beta");
    const perSetAddon = addons.find((a) => a.billingMode === "per_set" && a.price > 0);
    const printItem = PRINT_PACK_OPTIONS[0];

    const breakdown = calculateSetRentalPrice(
      "beta",
      [
        { date: "2026-12-25", setIds: ["morning", "day"] },
        { date: "2026-12-26", setIds: ["evening"] },
      ],
      perSetAddon ? [perSetAddon.id] : [],
      printItem ? [printItem.id] : []
    );

    expect(breakdown.poolsCount).toBe(2);
    expect(breakdown.totalSets).toBe(3);
    expect(breakdown.qualifiesForIndividualTerms).toBe(true);
    expect(breakdown.cleaningTotal).toBe(CLEANING_FEE_RUB * 2);

    const expectedSets =
      hall.pricing.sets.morning +
      hall.pricing.sets.day +
      hall.pricing.sets.evening;
    const expectedAddon = perSetAddon ? perSetAddon.price * 3 : 0;
    const expectedPrint = printItem ? printItem.price : 0;

    expect(breakdown.grandTotal).toBe(
      expectedSets + CLEANING_FEE_RUB * 2 + expectedAddon + expectedPrint
    );
  });

  it("normalizes duplicate dates and filters malformed dates", () => {
    const normalized = normalizeDaySelections([
      { date: "2026-12-28", setIds: ["evening"] },
      { date: "bad-date", setIds: ["morning"] },
      { date: "2026-12-28", setIds: ["day"] },
      { date: "2026-12-27", setIds: ["morning"] },
    ]);

    expect(normalized).toEqual([
      { date: "2026-12-27", setIds: ["morning"] },
      { date: "2026-12-28", setIds: ["day", "evening"] },
    ]);
  });

  it("round-trips booking metadata inside addons array and extracts groupId", () => {
    const encoded = encodeBookingAddonsWithMeta({
      addonIds: ["flipchart", "custom_setup"],
      poolSetIds: ["morning", "day"],
      groupId: "SH8-ABCD2345",
      totalSetsInBooking: 3,
      requestIndividualTerms: true,
      setupNote: "П-образная расстановка столов",
    });

    const decoded = decodeBookingAddonsWithMeta(encoded);
    expect(decoded.addonIds).toEqual(["flipchart", "custom_setup"]);
    expect(decoded.poolSetIds).toEqual(["morning", "day"]);
    expect(decoded.groupId).toBe("SH8-ABCD2345");
    expect(decoded.totalSetsInBooking).toBe(3);
    expect(decoded.requestIndividualTerms).toBe(true);
    expect(decoded.setupNote).toBe("П-образная расстановка столов");

    expect(
      getBookingGroupId({ id: "SH8-ABCD2345-1", groupId: null, addons: encoded })
    ).toBe("SH8-ABCD2345");
  });

  it("maps time ranges to overlapping rental sets identically to SQL trigger", () => {
    expect(setIdsForTimeRange("09:00", 5)).toEqual(["morning"]);
    expect(setIdsForTimeRange("09:00", 10)).toEqual(["morning", "day"]);
    expect(setIdsForTimeRange("09:00", 14)).toEqual([
      "morning",
      "day",
      "evening",
    ]);
    expect(setIdsForTimeRange("14:00", 5)).toEqual(["day"]);
    expect(setIdsForTimeRange("19:00", 4)).toEqual(["evening"]);
  });
});
