"use client";

import { formatPaise } from "@apnasite-studio/commerce-core/shared";
import {
  STOREFRONT_ORDER_STEPS,
  STOREFRONT_STATUS_LABELS,
  type StorefrontTrackingView,
} from "../shared/types";

export interface OrderTrackingTimelineProps {
  order: StorefrontTrackingView;
  className?: string;
}

export function OrderTrackingTimeline({ order, className = "" }: OrderTrackingTimelineProps) {
  const cancelled = order.status === "cancelled";
  const completed = order.status === "completed";
  const currentIndex = STOREFRONT_ORDER_STEPS.indexOf(order.status);

  return (
    <section
      className={`rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)] p-5 ${className}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
            Order #{order.orderNumber}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-[var(--apna-text,#0f172a)]">
            {STOREFRONT_STATUS_LABELS[order.status]}
          </h2>
          {order.placedAt ? (
            <p className="mt-0.5 text-xs text-[var(--apna-muted,#64748b)]">
              Placed {new Date(order.placedAt).toLocaleString("en-IN")}
            </p>
          ) : null}
        </div>
        <p className="text-lg font-semibold text-[var(--apna-text,#0f172a)]">
          {formatPaise(order.totalPaise)}
        </p>
      </header>

      {cancelled ? (
        <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          This order was cancelled. If you were charged, a refund will follow the original payment
          method.
        </p>
      ) : (
        <ol className="mt-5 space-y-3">
          {STOREFRONT_ORDER_STEPS.map((step, index) => {
            const done = completed || currentIndex >= index;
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
                  {STOREFRONT_STATUS_LABELS[step]}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-5 border-t border-[var(--apna-border,#e2e8f0)] pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
          Items
        </h3>
        <ul className="mt-2 space-y-1.5">
          {order.items.map((item, index) => (
            <li
              key={`${item.name}-${index}`}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span className="text-[var(--apna-text,#0f172a)]">
                {item.quantity} × {item.name}
              </span>
              <span className="text-xs capitalize text-[var(--apna-muted,#64748b)]">
                {item.status}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-4 text-[11px] text-[var(--apna-muted,#64748b)]">
        Payment status: {order.paymentStatus.replace(/_/g, " ")}
      </p>
    </section>
  );
}
