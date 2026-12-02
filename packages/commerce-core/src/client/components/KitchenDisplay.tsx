"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPaise } from "../../shared/money";
import type { Order, OrderItem, OrderItemStatus, OrderStatus } from "../../shared/types";
import { moveOrder, moveOrderItem } from "../commands";
import { useRealtimeOrders } from "../use-realtime-orders";

export interface KitchenDisplayProps {
  supabase: SupabaseClient;
  outletId: string;
  className?: string;
  /** Poll as a fallback when Realtime is unavailable. */
  fallbackPollMs?: number;
}

interface Ticket {
  order: Order;
  items: OrderItem[];
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function mapTicket(raw: Record<string, unknown>): Ticket {
  const order: Order = {
    id: text(raw.id),
    outletId: text(raw.outlet_id),
    orderNumber: num(raw.order_number),
    channel: text(raw.channel) as Order["channel"],
    status: text(raw.status) as OrderStatus,
    gstLiability: text(raw.gst_liability) as Order["gstLiability"],
    placeOfSupplyState: text(raw.place_of_supply_state),
    customerName: raw.customer_name == null ? null : String(raw.customer_name),
    customerPhone: raw.customer_phone == null ? null : String(raw.customer_phone),
    subtotalPaise: num(raw.subtotal_paise),
    discountPaise: num(raw.discount_paise),
    taxablePaise: num(raw.taxable_paise),
    cgstPaise: num(raw.cgst_paise),
    sgstPaise: num(raw.sgst_paise),
    igstPaise: num(raw.igst_paise),
    cessPaise: num(raw.cess_paise),
    roundOffPaise: num(raw.round_off_paise),
    totalPaise: num(raw.total_paise),
    paymentStatus: text(raw.payment_status) as Order["paymentStatus"],
    invoiceId: raw.invoice_id == null ? null : String(raw.invoice_id),
    trackingToken: text(raw.tracking_token),
    placedAt: text(raw.placed_at),
    completedAt: raw.completed_at == null ? null : String(raw.completed_at),
    cancelledAt: raw.cancelled_at == null ? null : String(raw.cancelled_at),
    notes: raw.notes == null ? null : String(raw.notes),
  };

  const rawItems = Array.isArray(raw.order_items) ? raw.order_items : [];
  const items = rawItems.map((entry: unknown): OrderItem => {
    const item = (entry ?? {}) as Record<string, unknown>;
    return {
      id: text(item.id),
      orderId: text(item.order_id),
      catalogItemId: item.catalog_item_id == null ? null : String(item.catalog_item_id),
      variantId: item.variant_id == null ? null : String(item.variant_id),
      nameSnapshot: text(item.name_snapshot),
      skuSnapshot: item.sku_snapshot == null ? null : String(item.sku_snapshot),
      hsnSacCode: text(item.hsn_sac_code),
      kind: text(item.kind) === "goods" ? "goods" : "service",
      quantity: num(item.quantity),
      unitPricePaise: num(item.unit_price_paise),
      modifiersSnapshot: Array.isArray(item.modifiers_snapshot)
        ? (item.modifiers_snapshot as OrderItem["modifiersSnapshot"])
        : [],
      grossPaise: num(item.gross_paise),
      taxablePaise: num(item.taxable_paise),
      taxRateBps: num(item.tax_rate_bps),
      cessRateBps: num(item.cess_rate_bps),
      priceIncludesTax: Boolean(item.price_includes_tax),
      cgstPaise: num(item.cgst_paise),
      sgstPaise: num(item.sgst_paise),
      igstPaise: num(item.igst_paise),
      cessPaise: num(item.cess_paise),
      totalPaise: num(item.total_paise),
      status: (text(item.status) || "queued") as OrderItemStatus,
      kitchenStation: item.kitchen_station == null ? null : String(item.kitchen_station),
      notes: item.notes == null ? null : String(item.notes),
    };
  });

  return { order, items };
}

function elapsedLabel(from: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - new Date(from).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const COLUMNS: Array<{ key: string; label: string; statuses: OrderStatus[] }> = [
  { key: "new", label: "New", statuses: ["placed", "accepted"] },
  { key: "preparing", label: "Preparing", statuses: ["preparing"] },
  { key: "ready", label: "Ready", statuses: ["ready"] },
];

export function KitchenDisplay({
  supabase,
  outletId,
  className = "",
  fallbackPollMs = 20_000,
}: KitchenDisplayProps) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const { data, error: queryError } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .eq("outlet_id", outletId)
      .in("status", ["placed", "accepted", "preparing", "ready"])
      .order("placed_at", { ascending: true });

    if (queryError) {
      setError(queryError.message);
      return;
    }
    setError(null);
    setTickets((data ?? []).map((row: unknown) => mapTicket((row ?? {}) as Record<string, unknown>)));
    setLoading(false);
  }, [outletId, supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!fallbackPollMs) return;
    const timer = window.setInterval(() => void load(), fallbackPollMs);
    return () => window.clearInterval(timer);
  }, [fallbackPollMs, load]);

  useRealtimeOrders({ supabase, outletId, onChange: () => void load() });

  const grouped = useMemo(() => {
    return COLUMNS.map((column) => ({
      ...column,
      tickets: tickets.filter((ticket) => column.statuses.includes(ticket.order.status)),
    }));
  }, [tickets]);

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Action failed");
    }
  };

  return (
    <div className={`flex flex-col gap-4 ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
            Kitchen
          </p>
          <h2 className="text-xl font-semibold text-[var(--apna-text,#0f172a)]">Order board</h2>
        </div>
        <div className="flex items-center gap-3 text-xs text-[var(--apna-muted,#64748b)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Live
          </span>
          <button type="button" onClick={() => void load()} className="underline">
            Refresh
          </button>
        </div>
      </header>

      {error ? (
        <p className="rounded-lg bg-[var(--apna-danger,#dc2626)]/10 p-2 text-sm text-[var(--apna-danger,#dc2626)]">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-[var(--apna-muted,#64748b)]">Loading tickets…</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {grouped.map((column) => (
            <section
              key={column.key}
              className="flex min-h-[200px] flex-col rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-muted-bg,#f8fafc)]"
            >
              <header className="flex items-center justify-between border-b border-[var(--apna-border,#e2e8f0)] px-4 py-3">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--apna-text,#0f172a)]">
                  {column.label}
                </h3>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[var(--apna-muted,#64748b)]">
                  {column.tickets.length}
                </span>
              </header>

              <div className="flex flex-1 flex-col gap-3 p-3">
                {column.tickets.length === 0 ? (
                  <p className="px-1 py-6 text-center text-xs text-[var(--apna-muted,#64748b)]">
                    Nothing here.
                  </p>
                ) : (
                  column.tickets.map((ticket) => (
                    <article
                      key={ticket.order.id}
                      className="rounded-xl border border-[var(--apna-border,#e2e8f0)] bg-white p-3 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[var(--apna-text,#0f172a)]">
                            #{ticket.order.orderNumber}
                          </p>
                          <p className="text-[11px] uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
                            {ticket.order.channel.replaceAll("_", " ")}
                            {ticket.order.customerName ? ` · ${ticket.order.customerName}` : ""}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            elapsedLabel(ticket.order.placedAt, now).includes("h")
                              ? "bg-red-100 text-red-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {elapsedLabel(ticket.order.placedAt, now)}
                        </span>
                      </div>

                      <ul className="mt-3 space-y-2">
                        {ticket.items.map((item) => (
                          <li key={item.id} className="rounded-lg bg-[var(--apna-muted-bg,#f8fafc)] p-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-medium text-[var(--apna-text,#0f172a)]">
                                  {item.quantity}× {item.nameSnapshot}
                                </p>
                                {item.modifiersSnapshot.length > 0 ? (
                                  <p className="text-[11px] text-[var(--apna-muted,#64748b)]">
                                    {item.modifiersSnapshot.map((modifier) => modifier.name).join(", ")}
                                  </p>
                                ) : null}
                                {item.notes ? (
                                  <p className="text-[11px] italic text-amber-700">{item.notes}</p>
                                ) : null}
                              </div>
                              <ItemAction
                                status={item.status}
                                onAdvance={(next) =>
                                  void run(() => moveOrderItem(supabase, item.id, next))
                                }
                              />
                            </div>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--apna-muted,#64748b)]">
                          {formatPaise(ticket.order.totalPaise)}
                        </span>
                        <OrderAction
                          status={ticket.order.status}
                          onAdvance={(next) => void run(() => moveOrder(supabase, ticket.order.id, next))}
                        />
                      </div>
                    </article>
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function ItemAction({
  status,
  onAdvance,
}: {
  status: OrderItemStatus;
  onAdvance: (next: OrderItemStatus) => void;
}) {
  if (status === "queued") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("preparing")}
        className="rounded-lg bg-amber-500 px-2 py-1 text-[11px] font-semibold text-white"
      >
        Start
      </button>
    );
  }
  if (status === "preparing") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("ready")}
        className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white"
      >
        Done
      </button>
    );
  }
  if (status === "ready") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("served")}
        className="rounded-lg bg-slate-700 px-2 py-1 text-[11px] font-semibold text-white"
      >
        Served
      </button>
    );
  }
  return <span className="text-[11px] text-[var(--apna-muted,#64748b)]">{status}</span>;
}

function OrderAction({
  status,
  onAdvance,
}: {
  status: OrderStatus;
  onAdvance: (next: OrderStatus) => void;
}) {
  if (status === "placed") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("accepted")}
        className="rounded-lg border border-[var(--apna-border,#e2e8f0)] px-2 py-1 text-[11px] font-semibold"
      >
        Accept
      </button>
    );
  }
  if (status === "accepted") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("preparing")}
        className="rounded-lg border border-[var(--apna-border,#e2e8f0)] px-2 py-1 text-[11px] font-semibold"
      >
        Start order
      </button>
    );
  }
  if (status === "preparing") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("ready")}
        className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white"
      >
        Mark ready
      </button>
    );
  }
  if (status === "ready") {
    return (
      <button
        type="button"
        onClick={() => onAdvance("completed")}
        className="rounded-lg bg-[var(--apna-primary,#0f172a)] px-2 py-1 text-[11px] font-semibold text-white"
      >
        Complete
      </button>
    );
  }
  return null;
}
