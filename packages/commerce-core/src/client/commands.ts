"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CreateOrderInput,
  OrderItemStatus,
  OrderStatus,
  Payment,
  PaymentMethod,
} from "../shared/types";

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

export interface RecordPaymentInput {
  orderId: string;
  method: PaymentMethod;
  amountPaise: number;
  /** Reuse the same UUID when retrying so the database deduplicates. */
  clientRequestId: string;
  /** Required for cash when the drawer receives more than the amount due. */
  tenderedPaise?: number | null;
  provider?: string | null;
  providerOrderId?: string | null;
  providerPaymentId?: string | null;
  upiVpa?: string | null;
  notes?: string | null;
}

function mapPayment(value: unknown): Payment {
  const row = (value ?? {}) as Record<string, unknown>;
  const num = (input: unknown): number => {
    const parsed = typeof input === "number" ? input : Number(input ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return {
    id: String(row.id ?? ""),
    orderId: String(row.order_id ?? ""),
    method: String(row.method ?? "cash") as PaymentMethod,
    status: String(row.status ?? "captured") as Payment["status"],
    amountPaise: num(row.amount_paise),
    tenderedPaise: row.tendered_paise == null ? null : num(row.tendered_paise),
    changePaise: row.change_paise == null ? null : num(row.change_paise),
    provider: row.provider == null ? null : String(row.provider),
    providerOrderId: row.provider_order_id == null ? null : String(row.provider_order_id),
    providerPaymentId: row.provider_payment_id == null ? null : String(row.provider_payment_id),
    upiVpa: row.upi_vpa == null ? null : String(row.upi_vpa),
    createdAt: String(row.created_at ?? ""),
  };
}

/** Cashier payment capture. Idempotent on `clientRequestId`. */
export async function recordPayment(
  supabase: SupabaseClient,
  input: RecordPaymentInput,
): Promise<Payment> {
  const { data, error } = await supabase.rpc("record_payment", {
    p_order: input.orderId,
    p_method: input.method,
    p_amount: input.amountPaise,
    p_client_request: input.clientRequestId,
    p_tendered: input.tenderedPaise ?? null,
    p_provider: input.provider ?? null,
    p_provider_order: input.providerOrderId ?? null,
    p_provider_payment: input.providerPaymentId ?? null,
    p_upi_vpa: input.upiVpa ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) throw new PosCommandError("record_payment", error);
  return mapPayment(data);
}

/** Allocates the gapless invoice number and snapshots the sale. Idempotent. */
export async function issueInvoice(supabase: SupabaseClient, orderId: string): Promise<string> {
  const { data, error } = await supabase.rpc("issue_invoice", { p_order: orderId });
  if (error) throw new PosCommandError("issue_invoice", error);
  return String(data);
}

export interface CompleteSaleInput extends RecordPaymentInput {}

/**
 * POS one-shot: capture the payment, then issue the invoice. Safe to retry —
 * both RPCs are idempotent on the order / client request id.
 */
export async function completeSale(
  supabase: SupabaseClient,
  input: CompleteSaleInput,
): Promise<{ payment: Payment; invoiceId: string }> {
  const payment = await recordPayment(supabase, input);
  const invoiceId = await issueInvoice(supabase, input.orderId);
  return { payment, invoiceId };
}
