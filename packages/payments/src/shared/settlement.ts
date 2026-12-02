import { toPaise } from "@apnasite-studio/commerce-core/shared";
import type { SettlementProvider, SettlementRow, SettlementSummary } from "./types";

/** RFC 4180-ish parser: quotes, escaped quotes, CRLF and embedded newlines. */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;

    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((entry) => entry.some((cell) => cell.trim() !== ""));
}

function normaliseHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 20);
  for (let index = 0; index < limit; index += 1) {
    const header = rows[index]!.map(normaliseHeader);
    const hasOrder = header.some((cell) => cell.includes("order") || cell.includes("payment"));
    const hasMoney = header.some(
      (cell) =>
        cell.includes("amount") ||
        cell.includes("payout") ||
        cell.includes("settle") ||
        cell.includes("value") ||
        cell.includes("fee"),
    );
    if (hasOrder && hasMoney) return index;
  }
  return 0;
}

function columnIndex(header: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const exact = header.indexOf(alias);
    if (exact >= 0) return exact;
  }
  for (const alias of aliases) {
    const partial = header.findIndex((cell) => cell.includes(alias));
    if (partial >= 0) return partial;
  }
  return -1;
}

function cell(row: string[], index: number): string {
  if (index < 0) return "";
  return (row[index] ?? "").trim();
}

export function moneyToPaise(value: string): number {
  let cleaned = value.trim();
  if (!cleaned) return 0;

  const accountingNegative = /^\(.*\)$/.test(cleaned);
  if (accountingNegative) cleaned = cleaned.slice(1, -1);

  cleaned = cleaned.replace(/INR|Rs\.?/gi, "").replace(/[₹,\u00a0]/g, "").trim();
  if (!cleaned) return 0;

  const paise = toPaise(cleaned);
  return accountingNegative ? -Math.abs(paise) : paise;
}

function toIsoDate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(trimmed);
  if (iso) {
    return `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}`;
  }

  // Indian settlement files use DD/MM/YYYY or DD-MM-YYYY.
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(trimmed);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  return null;
}

const AGGREGATOR_COLUMNS = {
  orderRef: ["order id", "orderid", "order no", "order number", "res id", "order reference"],
  gross: ["gross amount", "order value", "order amount", "bill amount", "net order value", "gross"],
  commission: ["commission amount", "restaurant commission", "commission", "platform fee", "service fee"],
  gstOnCommission: [
    "gst on commission",
    "gst on service fee",
    "gst on platform fee",
    "tax on commission",
  ],
  net: [
    "net payout",
    "net receivable",
    "settlement amount",
    "amount payable",
    "net amount",
    "payout",
    "final amount",
  ],
  date: ["order date", "settlement date", "payout date", "date"],
  status: ["payout status", "order status", "status"],
} as const;

export function parseAggregatorSettlementCsv(
  csv: string,
  provider: Extract<SettlementProvider, "zomato" | "swiggy">,
): SettlementRow[] {
  const rows = parseCsv(csv);
  if (rows.length === 0) return [];

  const headerRow = findHeaderRow(rows);
  const header = rows[headerRow]!.map(normaliseHeader);
  const columns = {
    orderRef: columnIndex(header, [...AGGREGATOR_COLUMNS.orderRef]),
    gross: columnIndex(header, [...AGGREGATOR_COLUMNS.gross]),
    commission: columnIndex(header, [...AGGREGATOR_COLUMNS.commission]),
    gstOnCommission: columnIndex(header, [...AGGREGATOR_COLUMNS.gstOnCommission]),
    net: columnIndex(header, [...AGGREGATOR_COLUMNS.net]),
    date: columnIndex(header, [...AGGREGATOR_COLUMNS.date]),
    status: columnIndex(header, [...AGGREGATOR_COLUMNS.status]),
  };

  const result: SettlementRow[] = [];

  for (const row of rows.slice(headerRow + 1)) {
    const orderRef = cell(row, columns.orderRef);
    if (!orderRef || orderRef.toLowerCase().includes("total")) continue;

    const commissionPaise = moneyToPaise(cell(row, columns.commission));
    const gstOnCommissionPaise = moneyToPaise(cell(row, columns.gstOnCommission));

    let grossPaise = moneyToPaise(cell(row, columns.gross));
    let netPayoutPaise = moneyToPaise(cell(row, columns.net));

    if (grossPaise === 0 && netPayoutPaise !== 0) {
      grossPaise = netPayoutPaise + commissionPaise + gstOnCommissionPaise;
    }
    if (netPayoutPaise === 0 && grossPaise !== 0) {
      netPayoutPaise = grossPaise - commissionPaise - gstOnCommissionPaise;
    }

    const raw: Record<string, string> = {};
    header.forEach((key, index) => {
      if (key) raw[key] = cell(row, index);
    });

    result.push({
      provider,
      orderRef,
      grossPaise,
      commissionPaise,
      gstOnCommissionPaise,
      netPayoutPaise,
      occurredOn: toIsoDate(cell(row, columns.date)),
      status: cell(row, columns.status) || null,
      raw,
    });
  }

  return result;
}

const RAZORPAY_COLUMNS = {
  paymentId: ["payment id", "paymentid"],
  orderRef: ["order id", "orderid"],
  amount: ["amount", "gross amount", "payment amount"],
  fee: ["fee", "charges", "processing fee"],
  tax: ["tax", "gst", "taxes"],
  settledAt: ["settled at", "settlement date", "created at", "date"],
  status: ["status", "settlement status"],
} as const;

export function parseRazorpaySettlementCsv(csv: string): SettlementRow[] {
  const rows = parseCsv(csv);
  if (rows.length === 0) return [];

  const headerRow = findHeaderRow(rows);
  const header = rows[headerRow]!.map(normaliseHeader);
  const columns = {
    paymentId: columnIndex(header, [...RAZORPAY_COLUMNS.paymentId]),
    orderRef: columnIndex(header, [...RAZORPAY_COLUMNS.orderRef]),
    amount: columnIndex(header, [...RAZORPAY_COLUMNS.amount]),
    fee: columnIndex(header, [...RAZORPAY_COLUMNS.fee]),
    tax: columnIndex(header, [...RAZORPAY_COLUMNS.tax]),
    settledAt: columnIndex(header, [...RAZORPAY_COLUMNS.settledAt]),
    status: columnIndex(header, [...RAZORPAY_COLUMNS.status]),
  };

  const result: SettlementRow[] = [];

  for (const row of rows.slice(headerRow + 1)) {
    const paymentId = cell(row, columns.paymentId);
    const orderRef = cell(row, columns.orderRef) || paymentId;
    if (!orderRef || orderRef.toLowerCase().includes("total")) continue;

    const grossPaise = moneyToPaise(cell(row, columns.amount));
    const commissionPaise = moneyToPaise(cell(row, columns.fee));
    const gstOnCommissionPaise = moneyToPaise(cell(row, columns.tax));

    const raw: Record<string, string> = {};
    header.forEach((key, index) => {
      if (key) raw[key] = cell(row, index);
    });

    result.push({
      provider: "razorpay",
      orderRef,
      grossPaise,
      commissionPaise,
      gstOnCommissionPaise,
      netPayoutPaise: grossPaise - commissionPaise - gstOnCommissionPaise,
      occurredOn: toIsoDate(cell(row, columns.settledAt)),
      status: cell(row, columns.status) || null,
      raw,
    });
  }

  return result;
}

export function parseSettlementCsv(
  csv: string,
  options: { provider: SettlementProvider },
): SettlementRow[] {
  switch (options.provider) {
    case "zomato":
    case "swiggy":
      return parseAggregatorSettlementCsv(csv, options.provider);
    case "razorpay":
      return parseRazorpaySettlementCsv(csv);
    default: {
      const exhaustive: never = options.provider;
      throw new TypeError(`unsupported settlement provider: ${String(exhaustive)}`);
    }
  }
}

export function summariseSettlement(rows: readonly SettlementRow[]): SettlementSummary {
  return rows.reduce<SettlementSummary>(
    (summary, row) => ({
      rows: summary.rows + 1,
      grossPaise: summary.grossPaise + row.grossPaise,
      commissionPaise: summary.commissionPaise + row.commissionPaise,
      gstOnCommissionPaise: summary.gstOnCommissionPaise + row.gstOnCommissionPaise,
      netPayoutPaise: summary.netPayoutPaise + row.netPayoutPaise,
    }),
    {
      rows: 0,
      grossPaise: 0,
      commissionPaise: 0,
      gstOnCommissionPaise: 0,
      netPayoutPaise: 0,
    },
  );
}
