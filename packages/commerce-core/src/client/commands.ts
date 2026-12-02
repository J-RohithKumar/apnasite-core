"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CreateOrderInput, OrderItemStatus, OrderStatus } from "../shared/types";

export class PosCommandError extends Error {
  readonly code = "POS_COMMAND";

  constructor(
    readonly command: string,
    override readonly cause: unknown,
  ) {
    super(`POS command failed: ${command}`);
    this.name = "PosCommandError";
  }
}

export async function placeOrder(
  supabase: SupabaseClient,
  input: CreateOrderInput,
): Promise<string> {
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
  if (error) throw new PosCommandError("create_order", error);
  return String(data);
}

export async function moveOrder(
  supabase: SupabaseClient,
  orderId: string,
  next: OrderStatus,
  reason?: string,
): Promise<void> {
  const { error } = await supabase.rpc("transition_order", {
    p_order: orderId,
    p_next: next,
    p_reason: reason ?? null,
  });
  if (error) throw new PosCommandError("transition_order", error);
}

export async function moveOrderItem(
  supabase: SupabaseClient,
  itemId: string,
  next: OrderItemStatus,
): Promise<void> {
  const { error } = await supabase.rpc("set_order_item_status", {
    p_item: itemId,
    p_status: next,
  });
  if (error) throw new PosCommandError("set_order_item_status", error);
}
