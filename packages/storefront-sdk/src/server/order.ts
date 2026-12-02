import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  PlaceStorefrontOrderInput,
  StorefrontOrderResult,
  StorefrontTrackingView,
} from "../shared/types";

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function mapOrderResult(value: unknown): StorefrontOrderResult {
  const row = record(value);
  return {
    orderId: String(row.order_id ?? ""),
    orderNumber: Number(row.order_number ?? 0),
    status: String(row.status ?? "placed") as StorefrontOrderResult["status"],
    paymentStatus: String(row.payment_status ?? "unpaid") as StorefrontOrderResult["paymentStatus"],
    totalPaise: Number(row.total_paise ?? 0),
    trackingToken: String(row.tracking_token ?? ""),
    placedAt: String(row.placed_at ?? new Date().toISOString()),
  };
}

/**
 * Server-action variant of the checkout. The RPC recomputes every price and
 * tax line from the catalog, so the input is only a list of item references.
 */
export async function placeStorefrontOrder(
  supabase: SupabaseClient,
  input: PlaceStorefrontOrderInput,
): Promise<StorefrontOrderResult> {
  if (input.lines.length === 0) throw new Error("an order needs at least one line");
  if (!input.clientRequestId) {
    throw new Error("clientRequestId is required for idempotent checkout");
  }

  const { data, error } = await supabase.rpc("place_customer_order", {
    p_outlet: input.outletId,
    p_lines: input.lines.map((line) => ({
      item_id: line.itemId,
      variant_id: line.variantId ?? null,
      quantity: line.quantity,
      modifier_ids: line.modifierIds ?? [],
      notes: line.notes ?? null,
    })),
    p_client_request: input.clientRequestId,
    p_customer: input.customer ?? {},
    p_place_of_supply: input.placeOfSupplyState ?? null,
    p_notes: input.notes ?? null,
  });

  if (error) throw error;
  return mapOrderResult(data);
}

export async function trackStorefrontOrder(
  supabase: SupabaseClient,
  trackingToken: string,
): Promise<StorefrontTrackingView | null> {
  const { data, error } = await supabase.rpc("track_order", { p_token: trackingToken });
  if (error) throw error;
  if (!data) return null;

  const row = record(data);
  if (!row.order_id) return null;

  return {
    orderId: String(row.order_id),
    orderNumber: Number(row.order_number ?? 0),
    status: String(row.status ?? "placed") as StorefrontTrackingView["status"],
    paymentStatus: String(row.payment_status ?? "unpaid") as StorefrontTrackingView["paymentStatus"],
    placedAt: String(row.placed_at ?? ""),
    totalPaise: Number(row.total_paise ?? 0),
    items: Array.isArray(row.items)
      ? row.items.map((entry) => {
          const item = record(entry);
          return {
            name: String(item.name ?? ""),
            quantity: Number(item.quantity ?? 0),
            status: String(item.status ?? "queued") as StorefrontTrackingView["items"][number]["status"],
          };
        })
      : [],
  };
}
