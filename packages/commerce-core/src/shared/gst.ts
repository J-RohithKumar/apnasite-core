import { applyBps, assertPaise, type Paise } from "./money";

/** GST state codes used for place-of-supply and GSTIN validation. */
export const GST_STATE_CODES = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "25": "Dadra and Nagar Haveli and Daman and Diu",
  "26": "Maharashtra",
  "27": "Goa",
  "28": "Lakshadweep",
  "29": "Karnataka",
  "30": "Kerala",
  "31": "Puducherry",
  "32": "Tamil Nadu",
  "33": "Andaman and Nicobar Islands",
  "34": "Telangana",
  "35": "Andhra Pradesh",
  "36": "Ladakh",
  "37": "Other Territory",
} as const;

export type GstStateCode = keyof typeof GST_STATE_CODES;

export const GST_SLABS_BPS = [0, 500, 1200, 1800, 2800] as const;

export interface TaxSplit {
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  cessPaise: Paise;
  /** What the customer pays for this line. */
  totalPaise: Paise;
}

export interface LineTaxInput {
  grossPaise: Paise;
  rateBps: number;
  cessBps?: number;
  priceIncludesTax: boolean;
  intraState: boolean;
}

/**
 * Mirror of `app.split_line_tax()` in 001_commerce_core.sql.
 * Both implementations must produce identical integers for every fixture.
 */
export function splitLineTax(input: LineTaxInput): TaxSplit {
  const { grossPaise, rateBps, cessBps = 0, priceIncludesTax, intraState } = input;
  assertPaise(grossPaise, "grossPaise");
  if (!Number.isInteger(rateBps) || rateBps < 0) throw new TypeError("rateBps must be a non-negative integer");
  if (!Number.isInteger(cessBps) || cessBps < 0) throw new TypeError("cessBps must be a non-negative integer");

  let taxablePaise: number;
  let cessPaise: number;
  let gstPaise: number;

  if (priceIncludesTax) {
    taxablePaise = Math.round((grossPaise * 10_000) / (10_000 + rateBps + cessBps));
    cessPaise = applyBps(taxablePaise, cessBps);
    gstPaise = grossPaise - taxablePaise - cessPaise;
  } else {
    taxablePaise = grossPaise;
    cessPaise = applyBps(grossPaise, cessBps);
    gstPaise = applyBps(grossPaise, rateBps);
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (intraState) {
    cgstPaise = Math.floor(gstPaise / 2);
    sgstPaise = gstPaise - cgstPaise;
  } else {
    igstPaise = gstPaise;
  }

  return {
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    cessPaise,
    totalPaise: priceIncludesTax ? grossPaise : grossPaise + gstPaise + cessPaise,
  };
}

export interface TaxableLine extends Omit<LineTaxInput, "intraState"> {
  key: string;
}

export interface TaxBreakupRow {
  rateBps: number;
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  cessPaise: Paise;
}

export interface OrderTaxSummary {
  subtotalPaise: Paise;
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  cessPaise: Paise;
  totalPaise: Paise;
  breakup: TaxBreakupRow[];
}

export function computeOrderTax(lines: readonly TaxableLine[], intraState: boolean): OrderTaxSummary {
  const totals = {
    subtotalPaise: 0,
    taxablePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    cessPaise: 0,
    totalPaise: 0,
  };

  const byRate = new Map<number, TaxBreakupRow>();

  for (const line of lines) {
    const split = splitLineTax({ ...line, intraState });
    totals.subtotalPaise += split.totalPaise;
    totals.taxablePaise += split.taxablePaise;
    totals.cgstPaise += split.cgstPaise;
    totals.sgstPaise += split.sgstPaise;
    totals.igstPaise += split.igstPaise;
    totals.cessPaise += split.cessPaise;
    totals.totalPaise += split.totalPaise;

    const row = byRate.get(line.rateBps) ?? {
      rateBps: line.rateBps,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      cessPaise: 0,
    };
    row.taxablePaise += split.taxablePaise;
    row.cgstPaise += split.cgstPaise;
    row.sgstPaise += split.sgstPaise;
    row.igstPaise += split.igstPaise;
    row.cessPaise += split.cessPaise;
    byRate.set(line.rateBps, row);
  }

  return {
    ...totals,
    breakup: [...byRate.values()].sort((a, b) => a.rateBps - b.rateBps),
  };
}

export function isIntraState(supplierStateCode: string, placeOfSupplyStateCode: string): boolean {
  return supplierStateCode === placeOfSupplyStateCode;
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function isValidGstin(value: string): boolean {
  return GSTIN_RE.test(value.trim().toUpperCase());
}

export function assertGstin(value: string): string {
  const normalised = value.trim().toUpperCase();
  if (!isValidGstin(normalised)) throw new TypeError(`invalid GSTIN: ${value}`);
  return normalised;
}

export function stateCodeFromGstin(gstin: string): GstStateCode {
  const code = assertGstin(gstin).slice(0, 2);
  if (!(code in GST_STATE_CODES)) throw new TypeError(`unknown GST state code: ${code}`);
  return code as GstStateCode;
}
