import { describe, expect, it } from "vitest";
import {
  assertGstin,
  computeOrderTax,
  isIntraState,
  isValidGstin,
  splitLineTax,
  stateCodeFromGstin,
} from "./gst";

describe("splitLineTax — exclusive", () => {
  it("splits 18% intra-state into CGST and SGST", () => {
    expect(
      splitLineTax({ grossPaise: 10000, rateBps: 1800, priceIncludesTax: false, intraState: true }),
    ).toEqual({
      taxablePaise: 10000,
      cgstPaise: 900,
      sgstPaise: 900,
      igstPaise: 0,
      cessPaise: 0,
      totalPaise: 11800,
    });
  });

  it("puts the full tax into IGST for inter-state supply", () => {
    expect(
      splitLineTax({ grossPaise: 10000, rateBps: 1800, priceIncludesTax: false, intraState: false }),
    ).toEqual({
      taxablePaise: 10000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 1800,
      cessPaise: 0,
      totalPaise: 11800,
    });
  });

  it("gives the extra paisa to SGST when the split is odd", () => {
    const split = splitLineTax({
      grossPaise: 199,
      rateBps: 500,
      priceIncludesTax: false,
      intraState: true,
    });

    expect(split.cgstPaise + split.sgstPaise).toBe(10);
    expect(split.cgstPaise).toBe(5);
    expect(split.sgstPaise).toBe(5);
    expect(split.totalPaise).toBe(209);
  });

  it("adds cess on top of GST", () => {
    const split = splitLineTax({
      grossPaise: 10000,
      rateBps: 1800,
      cessBps: 1200,
      priceIncludesTax: false,
      intraState: true,
    });

    expect(split.cessPaise).toBe(1200);
    expect(split.totalPaise).toBe(13000);
  });
});

describe("splitLineTax — inclusive", () => {
  it("backs the tax out of an MRP that already includes 18%", () => {
    expect(
      splitLineTax({ grossPaise: 11800, rateBps: 1800, priceIncludesTax: true, intraState: true }),
    ).toEqual({
      taxablePaise: 10000,
      cgstPaise: 900,
      sgstPaise: 900,
      igstPaise: 0,
      cessPaise: 0,
      totalPaise: 11800,
    });
  });

  it("backs out both GST and cess and keeps the total exact", () => {
    const split = splitLineTax({
      grossPaise: 11200,
      rateBps: 500,
      cessBps: 500,
      priceIncludesTax: true,
      intraState: true,
    });

    expect(split.taxablePaise).toBe(10182);
    expect(split.cessPaise).toBe(509);
    expect(split.cgstPaise).toBe(254);
    expect(split.sgstPaise).toBe(255);
    expect(split.totalPaise).toBe(11200);
    expect(split.taxablePaise + split.cessPaise + split.cgstPaise + split.sgstPaise).toBe(11200);
  });

  it("never returns a total different from the charged amount", () => {
    for (const gross of [1, 99, 100, 101, 11800, 24950, 999999]) {
      const split = splitLineTax({
        grossPaise: gross,
        rateBps: 1800,
        priceIncludesTax: true,
        intraState: false,
      });
      expect(split.totalPaise).toBe(gross);
      expect(split.taxablePaise + split.igstPaise + split.cessPaise).toBe(gross);
    }
  });
});

describe("splitLineTax — validation", () => {
  it("rejects negative or fractional rates", () => {
    expect(() =>
      splitLineTax({ grossPaise: 100, rateBps: -1, priceIncludesTax: false, intraState: true }),
    ).toThrow(TypeError);
    expect(() =>
      splitLineTax({ grossPaise: 100, rateBps: 5.5, priceIncludesTax: false, intraState: true }),
    ).toThrow(TypeError);
    expect(() =>
      splitLineTax({ grossPaise: 100, rateBps: 500, cessBps: -1, priceIncludesTax: false, intraState: true }),
    ).toThrow(TypeError);
  });
});

describe("computeOrderTax", () => {
  it("groups lines by rate and totals every column", () => {
    const summary = computeOrderTax(
      [
        { key: "a", grossPaise: 10000, rateBps: 1800, priceIncludesTax: false },
        { key: "b", grossPaise: 20000, rateBps: 500, priceIncludesTax: false },
      ],
      true,
    );

    expect(summary).toMatchObject({
      subtotalPaise: 32800,
      taxablePaise: 30000,
      cgstPaise: 1400,
      sgstPaise: 1400,
      igstPaise: 0,
      cessPaise: 0,
      totalPaise: 32800,
    });
    expect(summary.breakup.map((row) => row.rateBps)).toEqual([500, 1800]);
    expect(summary.breakup[0]).toMatchObject({ taxablePaise: 20000, cgstPaise: 500, sgstPaise: 500 });
    expect(summary.breakup[1]).toMatchObject({ taxablePaise: 10000, cgstPaise: 900, sgstPaise: 900 });
  });

  it("returns an empty summary for an empty order", () => {
    const summary = computeOrderTax([], true);
    expect(summary.breakup).toEqual([]);
    expect(summary.totalPaise).toBe(0);
  });
});

describe("state and GSTIN helpers", () => {
  it("compares place-of-supply codes", () => {
    expect(isIntraState("29", "29")).toBe(true);
    expect(isIntraState("29", "07")).toBe(false);
  });

  it("validates GSTIN format", () => {
    expect(isValidGstin("29ABCDE1234F1Z5")).toBe(true);
    expect(isValidGstin("29abcde1234f1z5")).toBe(true);
    expect(isValidGstin("29ABCDE1234F1Z")).toBe(false);
    expect(isValidGstin("29ABCDE1234F1A5")).toBe(false);
  });

  it("normalises and extracts the state code", () => {
    expect(assertGstin(" 29abcde1234f1z5 ")).toBe("29ABCDE1234F1Z5");
    expect(stateCodeFromGstin("29ABCDE1234F1Z5")).toBe("29");
    expect(() => assertGstin("nope")).toThrow(TypeError);
  });
});
