import { describe, expect, it } from "vitest";
import { buildUpiUri, parseUpiUri, upiAmountString } from "./upi";

describe("upiAmountString", () => {
  it("always renders two decimals", () => {
    expect(upiAmountString(1)).toBe("0.01");
    expect(upiAmountString(99)).toBe("0.99");
    expect(upiAmountString(100)).toBe("1.00");
    expect(upiAmountString(24950)).toBe("249.50");
    expect(upiAmountString(1000000)).toBe("10000.00");
  });

  it("rejects zero, negatives and fractions", () => {
    expect(() => upiAmountString(0)).toThrow(TypeError);
    expect(() => upiAmountString(-1)).toThrow(TypeError);
    expect(() => upiAmountString(1.5)).toThrow(TypeError);
    expect(() => upiAmountString(Number.NaN)).toThrow(TypeError);
  });
});

describe("buildUpiUri", () => {
  const base = {
    vpa: "merchant@upi",
    payeeName: "Apna Kitchen",
    amountPaise: 24950,
    reference: "ORD123",
  };

  it("builds an exact-amount UPI deep link", () => {
    const uri = buildUpiUri(base);

    expect(uri.startsWith("upi://pay?")).toBe(true);
    expect(uri).toContain("pa=merchant%40upi");
    expect(uri).toContain("pn=Apna%20Kitchen");
    expect(uri).toContain("am=249.50");
    expect(uri).toContain("cu=INR");
    expect(uri).toContain("tr=ORD123");
  });

  it("round-trips through parseUpiUri", () => {
    expect(parseUpiUri(buildUpiUri(base))).toEqual({
      vpa: "merchant@upi",
      payeeName: "Apna Kitchen",
      amountPaise: 24950,
      reference: "ORD123",
      note: null,
    });
  });

  it("includes an optional note and truncates it to 50 characters", () => {
    const note = "x".repeat(80);
    const parsed = parseUpiUri(buildUpiUri({ ...base, note }));

    expect(parsed.note).toHaveLength(50);
  });

  it("trims the VPA and reference before encoding", () => {
    const parsed = parseUpiUri(buildUpiUri({ ...base, vpa: " merchant@upi ", reference: " ORD123 " }));

    expect(parsed.vpa).toBe("merchant@upi");
    expect(parsed.reference).toBe("ORD123");
  });

  it("rejects invalid VPAs, references and payee names", () => {
    expect(() => buildUpiUri({ ...base, vpa: "merchant" })).toThrow(TypeError);
    expect(() => buildUpiUri({ ...base, vpa: "a@upi" })).toThrow(TypeError);
    expect(() => buildUpiUri({ ...base, reference: "ORD-123" })).toThrow(TypeError);
    expect(() => buildUpiUri({ ...base, reference: "" })).toThrow(TypeError);
    expect(() => buildUpiUri({ ...base, reference: "A".repeat(36) })).toThrow(TypeError);
    expect(() => buildUpiUri({ ...base, payeeName: "   " })).toThrow(TypeError);
  });
});

describe("parseUpiUri", () => {
  it("parses amounts with one or two decimals exactly", () => {
    expect(parseUpiUri("upi://pay?pa=merchant@upi&am=12").amountPaise).toBe(1200);
    expect(parseUpiUri("upi://pay?pa=merchant@upi&am=12.3").amountPaise).toBe(1230);
    expect(parseUpiUri("upi://pay?pa=merchant@upi&am=12.34").amountPaise).toBe(1234);
  });

  it("leaves the amount null when the link has none", () => {
    expect(parseUpiUri("upi://pay?pa=merchant@upi").amountPaise).toBeNull();
  });

  it("rejects non-UPI links, missing VPAs and bad amounts", () => {
    expect(() => parseUpiUri("https://example.com")).toThrow(TypeError);
    expect(() => parseUpiUri("upi://pay?pn=x")).toThrow(TypeError);
    expect(() => parseUpiUri("upi://pay?pa=merchant@upi&am=12.345")).toThrow(TypeError);
  });
});
