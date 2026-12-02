import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildUpiUri } from "../shared/upi";

export interface CreateUpiIntentInput {
  orderId: string;
  vpa: string;
  payeeName: string;
  ttlSeconds?: number;
}

export interface UpiIntentView {
  id: string;
  orderId: string | null;
  vpa: string;
  payeeName: string;
  amountPaise: number;
  reference: string;
  expiresAt: string;
  uri: string;
}

function record(value: unknown): Record<string, unknown> {
  return (value ?? {}) as Record<string, unknown>;
}

export async function createUpiIntent(
  supabase: SupabaseClient,
  input: CreateUpiIntentInput,
): Promise<UpiIntentView> {
  const { data, error } = await supabase.rpc("create_upi_intent", {
    p_order: input.orderId,
    p_vpa: input.vpa,
    p_payee_name: input.payeeName,
    p_ttl_seconds: input.ttlSeconds ?? 300,
  });

  if (error) throw error;

  const row = record(data);
  const amountPaise = Number(row.amount_paise ?? 0);
  const reference = String(row.reference ?? "");
  const vpa = String(row.vpa ?? input.vpa);

  return {
    id: String(row.id ?? ""),
    orderId: row.order_id == null ? null : String(row.order_id),
    vpa,
    payeeName: String(row.payee_name ?? input.payeeName),
    amountPaise,
    reference,
    expiresAt: String(row.expires_at ?? ""),
    uri: buildUpiUri({
      vpa,
      payeeName: String(row.payee_name ?? input.payeeName),
      amountPaise,
      reference,
      note: String(row.note ?? ""),
    }),
  };
}

export async function confirmUpiIntent(
  supabase: SupabaseClient,
  input: { reference: string; clientRequestId: string },
): Promise<string> {
  const { data, error } = await supabase.rpc("confirm_upi_intent", {
    p_reference: input.reference,
    p_client_request: input.clientRequestId,
  });

  if (error) throw error;
  return String(record(data).id ?? "");
}
