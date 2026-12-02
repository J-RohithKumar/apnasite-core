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
import { mapDeliveryStatus } from "../shared/status";
import {
  DeliveryProviderError,
  readShiprocketQuickConfig,
  type ShiprocketQuickConfig,
} from "./env";
import { pickBoolean, pickNumber, pickString, requestJson } from "./http";
import { headerValue, verifyWebhookHmac } from "./webhook";

export interface ShiprocketQuickOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  config?: ShiprocketQuickConfig;
}

function feePaise(source: unknown): number {
  const paise = pickNumber(source, [
    "fee_paise",
    "data.fee_paise",
    "data.amount_paise",
    "data.delivery_charge_paise",
  ]);
  if (paise != null) return Math.round(paise);

  const rupees = pickNumber(source, [
    "fee",
    "data.fee",
    "data.estimated_fee",
    "data.delivery_charge",
    "data.charge",
    "data.total_charge",
  ]);
  return rupees == null ? 0 : Math.round(rupees * 100);
}

function dispatchBody(request: DeliveryRequest) {
  return {
    order_id: request.orderId,
    pickup: request.pickup,
    drop: request.drop,
    package: {
      weight_grams: request.package.weightGrams,
      declared_value_paise: request.package.declaredValuePaise,
      items_count: request.package.itemsCount,
    },
    payment_mode: request.paymentMode,
    scheduled_at: request.scheduledAt ?? null,
    notes: request.notes ?? null,
  };
}

export function createShiprocketQuickProvider(
  options: ShiprocketQuickOptions = {},
): DeliveryProvider {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl;
  const config = (): ShiprocketQuickConfig => options.config ?? readShiprocketQuickConfig(env);

  const headers = (cfg: ShiprocketQuickConfig): Record<string, string> => ({
    Authorization: `Bearer ${cfg.token}`,
  });

  return {
    id: "shiprocket_quick",
    label: "Shiprocket Quick",

    async quote(request: DeliveryRequest, _ctx: PluginContext): Promise<DeliveryQuote> {
      const cfg = config();
      const response = await requestJson<unknown>(`${cfg.baseUrl}${cfg.quotePath}`, {
        provider: "shiprocket_quick",
        headers: headers(cfg),
        fetchImpl,
        body: {
          pickup: request.pickup,
          drop: request.drop,
          package: request.package,
          payment_mode: request.paymentMode,
        },
      });

      const serviceable =
        pickBoolean(response, ["serviceable", "data.serviceable", "data.is_serviceable"]) ?? true;

      const etaMinutes =
        pickNumber(response, [
          "eta_minutes",
          "data.eta_minutes",
          "data.estimated_delivery_time",
          "data.eta",
          "data.delivery_eta",
        ]) ?? 45;

      return {
        providerId: "shiprocket_quick",
        serviceable,
        feePaise: feePaise(response),
        etaMinutes: Math.max(1, Math.round(etaMinutes)),
        courierName: pickString(response, ["courier_name", "data.courier_name"]) ?? undefined,
        reason: serviceable
          ? undefined
          : pickString(response, ["reason", "data.reason", "data.message"]) ?? "not serviceable",
      };
    },

    async dispatch(request: DeliveryRequest, _ctx: PluginContext): Promise<DispatchResult> {
      const cfg = config();
      const response = await requestJson<unknown>(`${cfg.baseUrl}${cfg.createPath}`, {
        provider: "shiprocket_quick",
        headers: headers(cfg),
        fetchImpl,
        body: dispatchBody(request),
      });

      const externalId = pickString(response, [
        "order_id",
        "data.order_id",
        "shipment_id",
        "data.shipment_id",
        "id",
        "data.id",
      ]);

      if (!externalId) {
        throw new DeliveryProviderError(
          "shiprocket_quick",
          "dispatch response did not contain an order id",
          502,
          response,
        );
      }

      return {
        providerId: "shiprocket_quick",
        externalId,
        status: mapDeliveryStatus(pickString(response, ["status", "data.status"]) ?? "assigned"),
        riderName: pickString(response, ["rider_name", "data.rider_name"]) ?? undefined,
        riderPhone: pickString(response, ["rider_phone", "data.rider_phone"]) ?? undefined,
        trackingUrl:
          pickString(response, ["tracking_url", "data.tracking_url", "data.track_url"]) ?? undefined,
        raw: response,
      };
    },

    async cancel(externalId: string, _ctx: PluginContext): Promise<void> {
      const cfg = config();
      const path = cfg.cancelPath.replace("{id}", encodeURIComponent(externalId));
      try {
        await requestJson<unknown>(`${cfg.baseUrl}${path}`, {
          provider: "shiprocket_quick",
          headers: headers(cfg),
          fetchImpl,
          body: { order_id: externalId },
        });
      } catch (cause) {
        // Cancelling an already-cancelled shipment is not an error.
        if (cause instanceof DeliveryProviderError && cause.status === 404) return;
        throw cause;
      }
    },

    async parseWebhook(
      request: WebhookRequest,
      _ctx: PluginContext,
    ): Promise<NormalizedDeliveryEvent> {
      const cfg = config();
      const signature = headerValue(request.headers, "x-shiprocket-signature");

      if (cfg.webhookSecret) {
        if (!signature || !verifyWebhookHmac({
          rawBody: request.rawBody,
          signature,
          secret: cfg.webhookSecret,
        })) {
          throw new DeliveryProviderError("shiprocket_quick", "invalid webhook signature", 401);
        }
      }

      let body: unknown;
      try {
        body = JSON.parse(request.rawBody);
      } catch {
        throw new DeliveryProviderError("shiprocket_quick", "webhook body is not JSON", 400);
      }

      const externalId = pickString(body, [
        "order_id",
        "shipment_id",
        "data.order_id",
        "data.shipment_id",
        "data.order.id",
      ]);

      if (!externalId) {
        throw new DeliveryProviderError("shiprocket_quick", "webhook has no order id", 400);
      }

      const status = mapDeliveryStatus(
        pickString(body, ["status", "current_status", "data.status", "data.current_status", "shipment_status"]),
      );

      const eventId =
        headerValue(request.headers, "x-shiprocket-event-id") ??
        pickString(body, ["event_id", "id", "data.event_id"]) ??
        `${externalId}:${status}:${pickString(body, ["timestamp", "created_at", "data.updated_at"]) ?? Date.now()}`;

      return {
        provider: "shiprocket_quick",
        eventId,
        externalId,
        status,
        riderName: pickString(body, ["rider_name", "data.rider_name"]) ?? undefined,
        riderPhone: pickString(body, ["rider_phone", "data.rider_phone"]) ?? undefined,
        occurredAt:
          pickString(body, ["timestamp", "created_at", "data.updated_at", "data.timestamp"]) ??
          new Date().toISOString(),
        raw: body,
      };
    },
  };
}
