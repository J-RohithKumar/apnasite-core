import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CreateOrderInput,
  Order,
  OrderItem,
  OrderItemStatus,
  OrderStatus,
} from "../shared/types";

export class CommerceRpcError extends Error {
  readonly code = "COMMERCE_RPC";

  constructor(
    readonly operation: string,
    override readonly cause: unknown,
  ) {
    super(`commerce RPC failed: ${operation}`);
    this.name = "CommerceRpcError";
  }
}

function record(value: unknown): Record<string, unknown> {
  return (value ?? {}) as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function nullableText(value: unknown): string | null {
  return value == null ? null : String(value);
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mapOrderItem(raw: unknown): OrderItem {
  const row = record(raw);
  const modifiers = Array.isArray(row.modifiers_snapshot) ? row.modifiers_snapshot : [];
  return {
    id: text(row.id),
    orderId: text(row.order_id),
    catalogItemId: nullableText(row.catalog_item_id),
    variantId: nullableText(row.variant_id),
    nameSnapshot: text(row.name_snapshot),
    skuSnapshot: nullableText(row.sku_snapshot),
    hsnSacCode: text(row.hsn_sac_code),
    kind: (text(row.kind) || "service") as OrderItem["kind"],
    quantity: num(row.quantity),
    unitPricePaise: num(row.unit_price_paise),
    modifiersSnapshot: modifiers as OrderItem["modifiersSnapshot"],
    grossPaise: num(row.gross_paise),
    taxablePaise: num(row.taxable_paise),
    taxRateBps: num(row.tax_rate_bps),
    cessRateBps: num(row.cess_rate_bps),
    priceIncludesTax: Boolean(row.price_includes_tax),
    cgstPaise: num(row.cgst_paise),
    sgstPaise: num(row.sgst_paise),
    igstPaise: num(row.igst_paise),
    cessPaise: num(row.cess_paise),
    totalPaise: num(row.total_paise),
    status: (text(row.status) || "queued") as OrderItemStatus,
    kitchenStation: nullableText(row.kitchen_station),
    notes: nullableText(row.notes),
  };
}

export function mapOrder(raw: unknown): Order {
  const row = record(raw);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    orderNumber: num(row.order_number),
    channel: text(row.channel) as Order["channel"],
    status: text(row.status) as OrderStatus,
    gstLiability: text(row.gst_liability) as Order["gstLiability"],
    placeOfSupplyState: text(row.place_of_supply_state),
    customerName: nullableText(row.customer_name),
    customerPhone: nullableText(row.customer_phone),
    subtotalPaise: num(row.subtotal_paise),
    discountPaise: num(row.discount_paise),
    taxablePaise: num(row.taxable_paise),
    cgstPaise: num(row.cgst_paise),
    sgstPaise: num(row.sgst_paise),
    igstPaise: num(row.igst_paise),
    cessPaise: num(row.cess_paise),
    roundOffPaise: num(row.round_off_paise),
    totalPaise: num(row.total_paise),
    paymentStatus: text(row.payment_status) as Order["paymentStatus"],
    invoiceId: nullableText(row.invoice_id),
    trackingToken: text(row.tracking_token),
    placedAt: text(row.placed_at),
    completedAt: nullableText(row.completed_at),
    cancelledAt: nullableText(row.cancelled_at),
    notes: nullableText(row.notes),
  };
}

export async function createOrder(supabase: SupabaseClient, input: CreateOrderInput): Promise<string> {
  if (input.lines.length === 0) throw new Error("an order needs at least one line");

  const { data, error } = await supabase.rpc("create_order", {
    p_outlet: input.outletId,
    p_channel: input.channel,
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

  if (error) throw new CommerceRpcError("create_order", error);
  return String(data);
}

export async function transitionOrder(
  supabase: SupabaseClient,
  orderId: string,
  next: OrderStatus,
  reason?: string,
): Promise<Order> {
  const { data, error } = await supabase.rpc("transition_order", {
    p_order: orderId,
    p_next: next,
    p_reason: reason ?? null,
  });
  if (error) throw new CommerceRpcError("transition_order", error);
  return mapOrder(data);
}

export async function setOrderItemStatus(
  supabase: SupabaseClient,
  itemId: string,
  status: OrderItemStatus,
): Promise<OrderItem> {
  const { data, error } = await supabase.rpc("set_order_item_status", {
    p_item: itemId,
    p_status: status,
  });
  if (error) throw new CommerceRpcError("set_order_item_status", error);
  return mapOrderItem(data);
}

export async function getOrder(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ order: Order; items: OrderItem[] } | null> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .maybeSingle();

  if (error) throw new CommerceRpcError("get_order", error);
  if (!data) return null;

  const row = record(data);
  const items = Array.isArray(row.order_items) ? row.order_items.map(mapOrderItem) : [];
  return { order: mapOrder(row), items };
}

export async function listKitchenOrders(
  supabase: SupabaseClient,
  outletId: string,
): Promise<Array<{ order: Order; items: OrderItem[] }>> {
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("outlet_id", outletId)
    .in("status", ["placed", "accepted", "preparing", "ready"])
    .order("placed_at", { ascending: true });

  if (error) throw new CommerceRpcError("list_kitchen_orders", error);

  return (data ?? []).map((raw: unknown) => {
    const row = record(raw);
    return {
      order: mapOrder(row),
      items: Array.isArray(row.order_items) ? row.order_items.map(mapOrderItem) : [],
    };
  });
}

export interface PublicTrackingView {
  orderId: string;
  orderNumber: number;
  status: OrderStatus;
  paymentStatus: Order["paymentStatus"];
  placedAt: string;
  totalPaise: number;
  items: Array<{ name: string; quantity: number; status: OrderItemStatus }>;
}

export async function trackOrder(
  supabase: SupabaseClient,
  trackingToken: string,
): Promise<PublicTrackingView | null> {
  const { data, error } = await supabase.rpc("track_order", { p_token: trackingToken });
  if (error) throw new CommerceRpcError("track_order", error);
  if (!data) return null;

  const row = record(data);
  return {
    orderId: text(row.order_id),
    orderNumber: num(row.order_number),
    status: text(row.status) as OrderStatus,
    paymentStatus: text(row.payment_status) as Order["paymentStatus"],
    placedAt: text(row.placed_at),
    totalPaise: num(row.total_paise),
    items: Array.isArray(row.items)
      ? row.items.map((item: unknown) => {
          const i = record(item);
          return {
            name: text(i.name),
            quantity: num(i.quantity),
            status: text(i.status) as OrderItemStatus,
          };
        })
      : [],
  };
}
