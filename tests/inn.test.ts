import { describe, expect, it } from "vitest";
import { normalizeInn, validateRussianInnChecksum } from "@/lib/inn";

describe("Russian FNS INN checksum validation", () => {
  it("validates real 10-digit legal entity INNs", () => {
    expect(validateRussianInnChecksum("7707083893")).toBe(true);
    expect(validateRussianInnChecksum("7736207543")).toBe(true);
  });

  it("validates real 12-digit sole proprietor INNs", () => {
    expect(validateRussianInnChecksum("500100732259")).toBe(true);
  });

  it("rejects typos, all-zeros, and invalid lengths", () => {
    expect(validateRussianInnChecksum("7707083894")).toBe(false);
    expect(validateRussianInnChecksum("500100732258")).toBe(false);
    expect(validateRussianInnChecksum("0000000000")).toBe(false);
    expect(validateRussianInnChecksum("000000000000")).toBe(false);
    expect(validateRussianInnChecksum("123456789")).toBe(false);
    expect(validateRussianInnChecksum("770708389a")).toBe(false);
  });

  it("strips formatting characters in normalizeInn", () => {
    expect(normalizeInn(" 7707-0838-93 ")).toBe("7707083893");
  });
});
