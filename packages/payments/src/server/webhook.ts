import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  PaymentProvider,
  PluginContext,
  WebhookRequest,
} from "@apnasite-studio/commerce-core/plugins";

export interface PaymentWebhookOptions {
  supabase: SupabaseClient;
  provider: PaymentProvider;
  request: WebhookRequest;
  ctx: PluginContext;
  /** Outlet to attribute the payment to when notes do not carry one. */
  outletId?: string;
}

export interface PaymentWebhookResult {
  status: "processed" | "duplicate" | "ignored" | "failed";
  eventId: string;
  orderId?: string;
  paymentId?: string;
  refundId?: string;
  error?: string;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function findOrderByProviderPayment(
  supabase: SupabaseClient,
  provider: string,
  providerPaymentId: string,
): Promise<{ orderId: string; outletId: string } | null> {
  const { data, error } = await supabase
    .from("payments")
    .select("order_id, outlet_id")
    .eq("provider", provider)
    .eq("provider_payment_id", providerPaymentId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return { orderId: String(data.order_id), outletId: String(data.outlet_id) };
}

/**
 * The full webhook pipeline:
 *   verify signature → claim event row → apply money movement → mark processed.
 *
 * Safe to call twice with the same event id: the second call returns
 * `duplicate` and never touches the ledger.
 */
export async function handlePaymentWebhook(
  options: PaymentWebhookOptions,
): Promise<PaymentWebhookResult> {
  const { supabase, provider, request, ctx } = options;

  const event = await provider.parseWebhook(request, ctx);

  const { data: claimed, error: claimError } = await supabase.rpc("claim_payment_event", {
    p_provider: event.provider,
    p_event_id: event.eventId,
    p_event_type: event.type,
    p_payload: event.raw,
  });

  if (claimError) throw claimError;
  if (claimed !== true) {
    return { status: "duplicate", eventId: event.eventId };
  }

  try {
    if (event.type === "payment.captured" || event.type === "payment.failed") {
      if (!event.payment) {
        throw new Error("webhook has no payment entity");
      }

      const located = await findOrderByProviderPayment(
        supabase,
        event.provider,
        event.payment.providerPaymentId,
      );

      const orderId = event.metadata?.order_id ?? located?.orderId;
      const outletId = event.metadata?.outlet_id ?? located?.outletId ?? options.outletId;

      if (!orderId || !outletId) {
        throw new Error("cannot resolve local order for payment webhook");
      }

      const { data: payment, error } = await supabase.rpc("record_provider_payment", {
        p_outlet: outletId,
        p_order: orderId,
        p_method: event.payment.method,
        p_amount: event.payment.amountPaise,
        p_status: event.type === "payment.captured" ? "captured" : "failed",
        p_provider: event.provider,
        p_provider_order: event.payment.providerOrderId,
        p_provider_payment: event.payment.providerPaymentId,
      });

      if (error) throw error;

      await supabase.rpc("complete_payment_event", {
        p_provider: event.provider,
        p_event_id: event.eventId,
        p_status: "processed",
        p_error: null,
      });

      const row = (payment ?? {}) as Record<string, unknown>;
      return {
        status: "processed",
        eventId: event.eventId,
        orderId,
        paymentId: row.id == null ? undefined : String(row.id),
      };
    }

    if (event.type === "refund.processed") {
      if (!event.refund) throw new Error("webhook has no refund entity");

      const { data: refund, error } = await supabase.rpc("record_provider_refund", {
        p_provider: event.provider,
        p_provider_payment: event.refund.providerPaymentId,
        p_provider_refund: event.refund.providerRefundId,
        p_amount: event.refund.amountPaise,
        p_status: event.refund.status,
      });

      if (error) throw error;

      await supabase.rpc("complete_payment_event", {
        p_provider: event.provider,
        p_event_id: event.eventId,
        p_status: "processed",
        p_error: null,
      });

      const row = (refund ?? {}) as Record<string, unknown>;
      return {
        status: "processed",
        eventId: event.eventId,
        orderId: row.order_id == null ? undefined : String(row.order_id),
        refundId: row.id == null ? undefined : String(row.id),
      };
    }

    await supabase.rpc("complete_payment_event", {
      p_provider: event.provider,
      p_event_id: event.eventId,
      p_status: "ignored",
      p_error: null,
    });

    return { status: "ignored", eventId: event.eventId };
  } catch (cause) {
    const message = messageOf(cause);

    await supabase.rpc("complete_payment_event", {
      p_provider: event.provider,
      p_event_id: event.eventId,
      p_status: "failed",
      p_error: message,
    });

    return { status: "failed", eventId: event.eventId, error: message };
  }
}
