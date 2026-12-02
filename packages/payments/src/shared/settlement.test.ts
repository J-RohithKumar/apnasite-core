import { describe, expect, it } from "vitest";
import {
  moneyToPaise,
  parseAggregatorSettlementCsv,
  parseCsv,
  parseRazorpaySettlementCsv,
  parseSettlementCsv,
  summariseSettlement,
} from "./settlement";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, CRLF and a BOM", () => {
    const rows = parseCsv('\uFEFF"a,b",c\r\n"d""e",f\n\n');

    expect(rows).toEqual([
      ["a,b", "c"],
      ['d"e', "f"],
    ]);
  });

  it("keeps embedded newlines inside a quoted field", () => {
    expect(parseCsv('id,note\n1,"line one\nline two"')).toEqual([
      ["id", "note"],
      ["1", "line one\nline two"],
    ]);
  });
});

describe("moneyToPaise", () => {
  it("parses Indian formatting and currency prefixes", () => {
    expect(moneyToPaise("₹1,249.50")).toBe(124950);
    expect(moneyToPaise("INR 249")).toBe(24900);
    expect(moneyToPaise("Rs. 99.9")).toBe(9990);
    expect(moneyToPaise("1,00,000.00")).toBe(10000000);
  });

  it("treats accounting parentheses as negative", () => {
    expect(moneyToPaise("(500.00)")).toBe(-50000);
  });

  it("returns zero for an empty cell", () => {
    expect(moneyToPaise("")).toBe(0);
    expect(moneyToPaise("   ")).toBe(0);
  });
});

const RAZORPAY_CSV = `Razorpay Settlement Report
Payment ID,Order ID,Amount,Fee,Tax,Settled At,Status
pay_1,order_1,"1,000.00",20.00,3.60,2026-11-01,settled
,Total,"1,000.00",20.00,3.60,,`;

describe("parseRazorpaySettlementCsv", () => {
  it("skips the preamble and total row", () => {
    const rows = parseRazorpaySettlementCsv(RAZORPAY_CSV);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: "razorpay",
      orderRef: "order_1",
      grossPaise: 100000,
      commissionPaise: 2000,
      gstOnCommissionPaise: 360,
      netPayoutPaise: 97640,
      occurredOn: "2026-11-01",
      status: "settled",
    });
  });
});

const ZOMATO_CSV = `Zomato Settlement Report
Order ID,Order Amount,Commission,GST on Commission,Net Payout,Order Date,Status
Z-1001,500.00,75.00,13.50,411.50,01/11/2026,paid
Z-1002,300.00,45.00,8.10,0,02/11/2026,paid
Z-1003,0,30.00,5.40,164.60,03/11/2026,paid
Total,1000.00,150.00,27.00,823.10,,paid`;

describe("parseAggregatorSettlementCsv", () => {
  it("parses rows, derives missing gross or net, and skips totals", () => {
    const rows = parseAggregatorSettlementCsv(ZOMATO_CSV, "zomato");

    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.orderRef)).toEqual(["Z-1001", "Z-1002", "Z-1003"]);

    expect(rows[0]).toMatchObject({
      grossPaise: 50000,
      commissionPaise: 7500,
      gstOnCommissionPaise: 1350,
      netPayoutPaise: 41150,
      occurredOn: "2026-11-01",
    });

    // Net payout was blank: gross - commission - gst.
    expect(rows[1]).toMatchObject({
      grossPaise: 30000,
      netPayoutPaise: 24690,
    });

    // Gross was blank: net + commission + gst.
    expect(rows[2]).toMatchObject({
      grossPaise: 20000,
      netPayoutPaise: 16460,
      occurredOn: "2026-11-03",
    });
  });

  it("records the provider it was parsed for", () => {
    expect(parseAggregatorSettlementCsv(ZOMATO_CSV, "swiggy")[0]?.provider).toBe("swiggy");
  });
});

describe("parseSettlementCsv", () => {
  it("dispatches by provider", () => {
    expect(parseSettlementCsv(RAZORPAY_CSV, { provider: "razorpay" })).toHaveLength(1);
    expect(parseSettlementCsv(ZOMATO_CSV, { provider: "zomato" })).toHaveLength(3);
    expect(parseSettlementCsv(ZOMATO_CSV, { provider: "swiggy" })[0]?.provider).toBe("swiggy");
  });
});

describe("summariseSettlement", () => {
  it("sums every money column", () => {
    const summary = summariseSettlement(parseAggregatorSettlementCsv(ZOMATO_CSV, "zomato"));

    expect(summary).toEqual({
      rows: 3,
      grossPaise: 100000,
      commissionPaise: 15000,
      gstOnCommissionPaise: 2700,
      netPayoutPaise: 82300,
    });
  });

  it("returns zeroes for an empty file", () => {
    expect(summariseSettlement([])).toEqual({
      rows: 0,
      grossPaise: 0,
      commissionPaise: 0,
      gstOnCommissionPaise: 0,
      netPayoutPaise: 0,
    });
  });
});
