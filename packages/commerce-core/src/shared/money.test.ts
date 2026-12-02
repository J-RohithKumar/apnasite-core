import { describe, expect, it } from "vitest";
import {
  applyBps,
  assertPaise,
  formatPaise,
  fromPaise,
  roundOffDifference,
  roundToRupee,
  sumPaise,
  toPaise,
} from "./money";

describe("toPaise", () => {
  it("parses rupee strings with symbols, separators and whitespace", () => {
    expect(toPaise("249.50")).toBe(24950);
    expect(toPaise("1,249")).toBe(124900);
    expect(toPaise("₹249.5")).toBe(24950);
    expect(toPaise(" 1 249 ")).toBe(124900);
    expect(toPaise("0.01")).toBe(1);
    expect(toPaise("12.")).toBe(1200);
  });

  it("keeps the sign for negative amounts", () => {
    expect(toPaise("-12.34")).toBe(-1234);
  });

  it("accepts numbers and rounds to the nearest paisa", () => {
    expect(toPaise(249.5)).toBe(24950);
    expect(toPaise(0.005)).toBe(1);
  });

  it("rejects fractional paise and junk", () => {
    expect(() => toPaise("12.345")).toThrow(TypeError);
    expect(() => toPaise("12.34.5")).toThrow(TypeError);
    expect(() => toPaise("abc")).toThrow(TypeError);
    expect(() => toPaise(Number.NaN)).toThrow(TypeError);
    expect(() => toPaise(Number.POSITIVE_INFINITY)).toThrow(TypeError);
  });
});

describe("paise helpers", () => {
  it("converts back to rupees for display only", () => {
    expect(fromPaise(24950)).toBe(249.5);
  });

  it("applies basis points with half-up rounding", () => {
    expect(applyBps(10000, 500)).toBe(500);
    expect(applyBps(100, 500)).toBe(5);
    expect(applyBps(199, 500)).toBe(10);
    expect(applyBps(1, 500)).toBe(0);
    expect(applyBps(199, 1800)).toBe(36);
  });

  it("rejects non-integer basis points", () => {
    expect(() => applyBps(100, 5.5)).toThrow(TypeError);
  });

  it("rounds to the nearest whole rupee", () => {
    expect(roundToRupee(1249)).toBe(1200);
    expect(roundToRupee(1250)).toBe(1300);
    expect(roundToRupee(1260)).toBe(1300);
    expect(roundToRupee(-1249)).toBe(-1200);
  });

  it("computes the round-off difference", () => {
    expect(roundOffDifference(1249)).toBe(-49);
    expect(roundOffDifference(1250)).toBe(50);
    expect(roundOffDifference(1260)).toBe(40);
  });

  it("sums paise and validates each input", () => {
    expect(sumPaise([100, 200, -50])).toBe(250);
    expect(() => sumPaise([100, 1.5])).toThrow(TypeError);
  });

  it("formats without relying on symbol placement", () => {
    expect(formatPaise(24950, { withSymbol: false })).toBe("249.50");
    expect(formatPaise(-1234, { withSymbol: false })).toBe("-12.34");
  });
});

describe("assertPaise", () => {
  it("accepts safe integers", () => {
    expect(assertPaise(0)).toBe(0);
    expect(assertPaise(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("rejects fractions, NaN and unsafe values", () => {
    expect(() => assertPaise(1.5)).toThrow(TypeError);
    expect(() => assertPaise(Number.NaN)).toThrow(TypeError);
    expect(() => assertPaise(Number.MAX_SAFE_INTEGER + 1)).toThrow(TypeError);
  });
});
