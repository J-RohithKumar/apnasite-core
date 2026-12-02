/**
 * Money is always an integer number of paise. ₹1 = 100 paise.
 * Never use floating point for a monetary value that can reach the database.
 */
export type Paise = number;

export function assertPaise(value: number, label = "amount"): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be an integer number of paise, received ${value}`);
  }
  return value;
}

/** Parse a human rupee string ("249.50", "1,249", "₹249.5") into paise. */
export function toPaise(input: string | number): Paise {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new TypeError("amount is not finite");
    return Math.round(input * 100);
  }

  const cleaned = input.replace(/[₹,\s]/g, "");
  if (!/^-?\d+(\.\d{0,2})?$/.test(cleaned)) {
    throw new TypeError(`cannot parse rupees: ${input}`);
  }

  const negative = cleaned.startsWith("-");
  const [whole = "0", fraction = ""] = cleaned.replace("-", "").split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return negative ? -paise : paise;
}

/** Rupees as a decimal number. Display only — do not persist. */
export function fromPaise(paise: Paise): number {
  return paise / 100;
}

export function formatPaise(
  paise: Paise,
  options: { currency?: string; locale?: string; withSymbol?: boolean } = {},
): string {
  const { currency = "INR", locale = "en-IN", withSymbol = true } = options;
  return new Intl.NumberFormat(locale, {
    style: withSymbol ? "currency" : "decimal",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

/** amount × basis points / 10,000, rounded half-up for positive amounts. */
export function applyBps(amount: Paise, bps: number): Paise {
  assertPaise(amount);
  if (!Number.isInteger(bps)) throw new TypeError("bps must be an integer");
  return Math.round((amount * bps) / 10_000);
}

/** Round to the nearest whole rupee (100 paise). */
export function roundToRupee(paise: Paise): Paise {
  assertPaise(paise);
  return Math.round(paise / 100) * 100;
}

export function roundOffDifference(paise: Paise): Paise {
  return roundToRupee(paise) - paise;
}

export function sumPaise(values: readonly Paise[]): Paise {
  return values.reduce((total, value) => total + assertPaise(value), 0);
}
