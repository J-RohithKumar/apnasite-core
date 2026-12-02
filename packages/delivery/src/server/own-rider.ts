import "server-only";

import type {
  DeliveryProvider,
  DeliveryQuote,
  DeliveryRequest,
  DispatchResult,
  NormalizedDeliveryEvent,
  PluginContext,
  WebhookRequest,
} from "@apnasite-studio/commerce-core/plugins";
import { formatPaise } from "@apnasite-studio/commerce-core/shared";
import { buildWhatsAppLink, mapDeliveryStatus } from "../shared/status";
import { DeliveryProviderError, readOwnRiderConfig, type OwnRiderConfig } from "./env";
import { pickString } from "./http";
import { headerValue, verifyWebhookHmac } from "./webhook";

export interface OwnRiderOptions {
  env?: Record<string, string | undefined>;
  config?: OwnRiderConfig;
}

const ACTIVE_STATUSES = ["pending", "assigned", "picked_up", "out_for_delivery"];

export function createOwnRiderProvider(options: OwnRiderOptions = {}): DeliveryProvider {
  const env = options.env ?? process.env;
  const config = (): OwnRiderConfig => options.config ?? readOwnRiderConfig(env);

  return {
    id: "own_rider_whatsapp",
    label: "Own rider (WhatsApp)",

    async quote(_request: DeliveryRequest, _ctx: PluginContext): Promise<DeliveryQuote> {
      return {
        providerId: "own_rider_whatsapp",
        serviceable: true,
        feePaise: 0,
        etaMinutes: 35,
        courierName: "Own rider",
      };
    },

    async dispatch(request: DeliveryRequest, ctx: PluginContext): Promise<DispatchResult> {
      const cfg = config();

      const { data: assignment, error } = await ctx.supabase
        .from("delivery_assignments")
        .select("id")
        .eq("order_id", request.orderId)
        .in("status", ACTIVE_STATUSES)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      if (!assignment) {
        throw new DeliveryProviderError(
          "own_rider_whatsapp",
          "create the delivery assignment before dispatching an own rider",
          409,
        );
      }

      const { data: link, error: linkError } = await ctx.supabase.rpc("create_rider_link", {
        p_assignment: assignment.id,
        p_phone: cfg.whatsappNumber,
        p_ttl_seconds: 3600,
      });

      if (linkError) throw linkError;

      const token = (link as { token?: string } | null)?.token;
      if (!token) {
        throw new DeliveryProviderError("own_rider_whatsapp", "rider link token was not created", 502);
      }

      const claimUrl = `${cfg.appUrl}/rider/claim/${token}`;
      const collectPaise =
        request.paymentMode === "cod" ? request.package.declaredValuePaise : 0;

      const message = [
        `New delivery for order ${request.orderId.slice(0, 8)}`,
        `Pickup: ${request.pickup.name}, ${request.pickup.line1}`,
        `Drop: ${request.drop.name}, ${request.drop.line1}, ${request.drop.city} ${request.drop.pincode}`,
        `Phone: ${request.drop.phone}`,
        `Collect: ${collectPaise === 0 ? "Already paid" : formatPaise(collectPaise)}`,
        `Open the delivery sheet: ${claimUrl}`,
      ].join("\n");

      return {
        providerId: "own_rider_whatsapp",
        externalId: `own_rider_${assignment.id}`,
        status: "assigned",
        riderName: "Own rider",
        riderPhone: cfg.whatsappNumber,
        trackingUrl: claimUrl,
        actionUrl: buildWhatsAppLink(cfg.whatsappNumber, message),
        raw: link,
      };
    },

    async cancel(externalId: string, ctx: PluginContext): Promise<void> {
      const assignmentId = externalId.replace(/^own_rider_/, "");

      const { error } = await ctx.supabase.rpc("update_delivery_assignment", {
        p_assignment: assignmentId,
        p_status: "cancelled",
      });

      if (!error) return;

      // Service-role contexts have no staff JWT, so the RPC refuses. A direct
      // update is safe here because the service key bypasses RLS by design.
      const fallback = await ctx.supabase
        .from("delivery_assignments")
        .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
        .eq("id", assignmentId);

      if (fallback.error) throw error;
    },

    async parseWebhook(
      request: WebhookRequest,
      _ctx: PluginContext,
    ): Promise<NormalizedDeliveryEvent> {
      const cfg = config();
      const signature = headerValue(request.headers, "x-delivery-signature");

      if (
        !signature ||
        !verifyWebhookHmac({
          rawBody: request.rawBody,
          signature,
          secret: cfg.linkSecret,
        })
      ) {
        throw new DeliveryProviderError("own_rider_whatsapp", "invalid webhook signature", 401);
      }

      let body: unknown;
      try {
        body = JSON.parse(request.rawBody);
      } catch {
        throw new DeliveryProviderError("own_rider_whatsapp", "webhook body is not JSON", 400);
      }

      const assignmentId = pickString(body, ["assignment_id", "assignmentId"]);
      if (!assignmentId) {
        throw new DeliveryProviderError("own_rider_whatsapp", "webhook has no assignment id", 400);
      }

      const status = mapDeliveryStatus(pickString(body, ["status"]));
      const eventId =
        pickString(body, ["event_id", "eventId"]) ??
        `${assignmentId}:${status}:${pickString(body, ["occurred_at", "occurredAt"]) ?? Date.now()}`;

      return {
        provider: "own_rider_whatsapp",
        eventId,
        externalId: `own_rider_${assignmentId}`,
        status,
        riderName: pickString(body, ["rider_name", "riderName"]) ?? undefined,
        riderPhone: pickString(body, ["rider_phone", "riderPhone"]) ?? undefined,
        occurredAt:
          pickString(body, ["occurred_at", "occurredAt", "timestamp"]) ??
          new Date().toISOString(),
        raw: body,
      };
    },
  };
}
