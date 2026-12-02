import type { UpiIntentPayload } from "./types";

const VPA_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/;
const REFERENCE_RE = /^[A-Za-z0-9]{1,35}$/;

/** Exact paise → "249.50" without floating point. */
export function upiAmountString(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw new TypeError("UPI amount must be a positive integer number of paise");
  }
  const rupees = Math.floor(paise / 100);
  const fraction = String(paise % 100).padStart(2, "0");
  return `${rupees}.${fraction}`;
}

const encode = (value: string): string => encodeURIComponent(value);

/**
 * Builds a UPI deep link with an exact amount. `am` is always two decimals,
 * which is what BHIM/GPay/PhonePe expect; rounding is never applied here.
 */
export function buildUpiUri(input: UpiIntentPayload): string {
  const vpa = input.vpa.trim();
  if (!VPA_RE.test(vpa)) throw new TypeError(`invalid UPI VPA: ${input.vpa}`);

  const reference = input.reference.trim();
  if (!REFERENCE_RE.test(reference)) {
    throw new TypeError("UPI reference must be 1-35 alphanumeric characters");
  }

  const payee = input.payeeName.trim();
  if (!payee) throw new TypeError("UPI payee name is required");

  const params: Array<[string, string]> = [
    ["pa", vpa],
    ["pn", payee],
    ["am", upiAmountString(input.amountPaise)],
    ["cu", "INR"],
    ["tr", reference],
  ];

  const note = input.note?.trim();
  if (note) params.push(["tn", note.slice(0, 50)]);

  return `upi://pay?${params.map(([key, value]) => `${key}=${encode(value)}`).join("&")}`;
}

export interface ParsedUpiUri {
  vpa: string;
  payeeName: string | null;
  amountPaise: number | null;
  reference: string | null;
  note: string | null;
}

/** Parses a UPI link, mainly for QR payload verification in tests. */
export function parseUpiUri(uri: string): ParsedUpiUri {
  const prefix = "upi://pay?";
  if (!uri.startsWith(prefix)) throw new TypeError("not a UPI payment URI");
  const params = new URLSearchParams(uri.slice(prefix.length));

  const vpa = params.get("pa");
  if (!vpa) throw new TypeError("UPI URI has no payee address");

  const amount = params.get("am");
  let amountPaise: number | null = null;
  if (amount != null) {
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new TypeError(`invalid UPI amount: ${amount}`);
    const [whole = "0", fraction = ""] = amount.split(".");
    amountPaise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  }

  return {
    vpa,
    payeeName: params.get("pn"),
    amountPaise,
    reference: params.get("tr"),
    note: params.get("tn"),
  };
}
