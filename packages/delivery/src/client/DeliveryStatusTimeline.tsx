"use client";

import type { DeliveryStatus } from "@apnasite-studio/commerce-core/shared";
import {
  DELIVERY_STATUS_LABELS,
  DELIVERY_STATUS_ORDER,
} from "../shared/status";

export interface DeliveryStatusTimelineProps {
  status: DeliveryStatus | null;
  trackingUrl?: string | null;
  className?: string;
}

export function DeliveryStatusTimeline({
  status,
  trackingUrl,
  className = "",
}: DeliveryStatusTimelineProps) {
  const currentIndex = status ? DELIVERY_STATUS_ORDER.indexOf(status) : -1;
  const failed = status === "failed" || status === "returned" || status === "cancelled";

  return (
    <section className={`rounded-2xl border border-[var(--apna-border,#e2e8f0)] p-4 ${className}`}>
      <ol className="space-y-3">
        {DELIVERY_STATUS_ORDER.map((step, index) => {
          const done = !failed && currentIndex >= index;
          return (
            <li key={step} className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${
                  done
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-[var(--apna-border,#e2e8f0)] text-[var(--apna-muted,#64748b)]"
                }`}
              >
                {done ? "✓" : index + 1}
              </span>
              <span
                className={`text-sm ${
                  done
                    ? "font-medium text-[var(--apna-text,#0f172a)]"
                    : "text-[var(--apna-muted,#64748b)]"
                }`}
              >
                {DELIVERY_STATUS_LABELS[step]}
              </span>
            </li>
          );
        })}
      </ol>

      {failed ? (
        <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">
          {DELIVERY_STATUS_LABELS[status!]}
        </p>
      ) : null}

      {trackingUrl ? (
        <a
          href={trackingUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-block rounded-xl border border-[var(--apna-border,#e2e8f0)] px-3 py-2 text-sm font-semibold"
        >
          Track live
        </a>
      ) : null}
    </section>
  );
}
