"use client";

import { useState } from "react";
import { formatPaise } from "@apnasite-studio/commerce-core/shared";

export interface UpiPaymentPanelProps {
  uri: string;
  amountPaise: number;
  vpa: string;
  reference: string;
  expiresAt?: string;
  /** Optional data URL from a QR renderer. The package ships no QR dependency. */
  qrDataUrl?: string;
  className?: string;
}

export function UpiPaymentPanel({
  uri,
  amountPaise,
  vpa,
  reference,
  expiresAt,
  qrDataUrl,
  className = "",
}: UpiPaymentPanelProps) {
  const [copied, setCopied] = useState<"uri" | "vpa" | null>(null);

  const copy = async (value: string, kind: "uri" | "vpa") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  return (
    <section
      className={`rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)] p-5 ${className}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
            Pay by UPI
          </p>
          <p className="mt-1 text-2xl font-semibold text-[var(--apna-text,#0f172a)]">
            {formatPaise(amountPaise)}
          </p>
        </div>
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qrDataUrl}
            alt="UPI QR code"
            className="h-28 w-28 rounded-xl border border-[var(--apna-border,#e2e8f0)]"
          />
        ) : null}
      </div>

      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[var(--apna-muted,#64748b)]">UPI ID</dt>
          <dd className="flex items-center gap-2 font-medium">
            <span className="font-mono">{vpa}</span>
            <button
              type="button"
              onClick={() => void copy(vpa, "vpa")}
              className="rounded-lg border border-[var(--apna-border,#e2e8f0)] px-2 py-0.5 text-xs"
            >
              {copied === "vpa" ? "Copied" : "Copy"}
            </button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[var(--apna-muted,#64748b)]">Reference</dt>
          <dd className="font-mono text-xs">{reference}</dd>
        </div>
        {expiresAt ? (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-[var(--apna-muted,#64748b)]">Expires</dt>
            <dd className="text-xs">{new Date(expiresAt).toLocaleTimeString("en-IN")}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-4 flex flex-wrap gap-2">
        <a
          href={uri}
          className="rounded-xl bg-[var(--apna-primary,#0f172a)] px-4 py-2 text-sm font-semibold text-[var(--apna-primary-contrast,#fff)]"
        >
          Open UPI app
        </a>
        <button
          type="button"
          onClick={() => void copy(uri, "uri")}
          className="rounded-xl border border-[var(--apna-border,#e2e8f0)] px-4 py-2 text-sm font-semibold"
        >
          {copied === "uri" ? "Link copied" : "Copy payment link"}
        </button>
      </div>

      <p className="mt-3 text-[11px] text-[var(--apna-muted,#64748b)]">
        The amount is fixed. Confirm the reference in your UPI app before paying.
      </p>
    </section>
  );
}
