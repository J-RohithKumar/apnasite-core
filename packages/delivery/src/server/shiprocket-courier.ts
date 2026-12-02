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
  readShiprocketCourierConfig,
  type ShiprocketCourierConfig,
} from "./env";
import { pickNumber, pickString, requestJson } from "./http";
import { headerValue, safeEqualString, verifyWebhookHmac } from "./webhook";

export interface ShiprocketCourierOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  config?: ShiprocketCourierConfig;
}

export function createShiprocketCourierProvider(
  options: ShiprocketCourierOptions = {},
): DeliveryProvider {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl;
  const config = (): ShiprocketCourierConfig =>
    options.config ?? readShiprocketCourierConfig(env);

  let tokenCache: { token: string; expiresAt: number } | null = null;

  async function token(cfg: ShiprocketCourierConfig): Promise<string> {
    if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token;

    const response = await requestJson<unknown>(`${cfg.baseUrl}/auth/login`, {
      provider: "shiprocket_courier",
      fetchImpl,
      body: { email: cfg.email, password: cfg.password },
    });

    const value = pickString(response, ["token", "data.token"]);
    if (!value) {
      throw new DeliveryProviderError(
        "shiprocket_courier",
        "login response did not contain a token",
        502,
        response,
      );
    }

    tokenCache = { token: value, expiresAt: Date.now() + 23 * 60 * 60 * 1000 };
    return value;
  }

  async function authorised<T>(
    cfg: ShiprocketCourierConfig,
    path: string,
    body: unknown,
  ): Promise<T> {
    return requestJson<T>(`${cfg.baseUrl}${path}`, {
      provider: "shiprocket_courier",
      headers: { Authorization: `Bearer ${await token(cfg)}` },
      fetchImpl,
      body,
    });
  }

  return {
    id: "shiprocket_courier",
    label: "Shiprocket Courier",

    async quote(request: DeliveryRequest, _ctx: PluginContext): Promise<DeliveryQuote> {
      const cfg = config();
      const response = await authorised<unknown>(cfg, "/courier/serviceability/", {
        pickup_postcode: request.pickup.pincode,
        delivery_postcode: request.drop.pincode,
        weight: Math.max(0.5, request.package.weightGrams / 1000),
        cod: request.paymentMode === "cod" ? 1 : 0,
        declared_value: request.package.declaredValuePaise / 100,
      });

      const companies = (response as { data?: { available_courier_companies?: unknown[] } }).data
        ?.available_courier_companies;

      if (!Array.isArray(companies) || companies.length === 0) {
        return {
          providerId: "shiprocket_courier",
          serviceable: false,
          feePaise: 0,
          etaMinutes: 0,
          reason: "no courier is serviceable for this pincode",
        };
      }

      const first = companies[0];
      const rate = pickNumber(first, ["rate", "freight_charges", "charge"]) ?? 0;
      const days = pickNumber(first, ["estimated_delivery_days", "etd_hours"]) ?? 3;

      return {
        providerId: "shiprocket_courier",
        serviceable: true,
        feePaise: Math.round(rate * 100),
        etaMinutes: Math.max(60, Math.round(days * 24 * 60)),
        courierName: pickString(first, ["courier_name", "name"]) ?? undefined,
      };
    },

    async dispatch(request: DeliveryRequest, _ctx: PluginContext): Promise<DispatchResult> {
      const cfg = config();
      const drop = request.drop;
      const address = [drop.line1, drop.line2].filter(Boolean).join(", ");

      const created = await authorised<unknown>(cfg, "/orders/create/adhoc", {
        order_id: request.orderId,
        order_date: new Date().toISOString().slice(0, 10),
        pickup_location: "Primary",
        billing_customer_name: drop.name,
        billing_last_name: "",
        billing_address: address,
        billing_city: drop.city,
        billing_pincode: drop.pincode,
        billing_state: drop.state,
        billing_country: "India",
        billing_email: cfg.billingEmail,
        billing_phone: drop.phone,
        shipping_is_billing: true,
        order_items: [
          {
            name: "Order",
            sku: request.orderId.slice(0, 30),
            units: 1,
            selling_price: request.package.declaredValuePaise / 100,
            discount: 0,
            tax: 0,
            hsn: "",
          },
        ],
        payment_method: request.paymentMode === "cod" ? "COD" : "Prepaid",
        sub_total: request.package.declaredValuePaise / 100,
        length: 10,
        breadth: 10,
        height: 10,
        weight: Math.max(0.5, request.package.weightGrams / 1000),
      });

      const shipmentId = pickString(created, [
        "shipment_id",
        "data.shipment_id",
        "payload.shipment_id",
      ]);
      const externalId = shipmentId ?? pickString(created, ["order_id", "data.order_id"]);

      if (!externalId) {
        throw new DeliveryProviderError(
          "shiprocket_courier",
          "create order response did not contain a shipment id",
          502,
          created,
        );
      }

      let awb: string | null = null;
      let courierName: string | null = null;

      if (shipmentId) {
        try {
          const assigned = await authorised<unknown>(cfg, "/courier/assign/awb", {
            shipment_id: shipmentId,
          });
          awb = pickString(assigned, [
            "response.data.awb_code",
            "data.awb_code",
            "awb_code",
          ]);
          courierName = pickString(assigned, [
            "response.data.courier_name",
            "data.courier_name",
            "courier_name",
          ]);
        } catch (cause) {
          // AWB assignment can fail for unserviceable pincodes; the shipment
          // still exists and can be retried from the Shiprocket dashboard.
          if (!(cause instanceof DeliveryProviderError)) throw cause;
        }
      }

      return {
        providerId: "shiprocket_courier",
        externalId,
        status: awb ? "assigned" : "pending",
        trackingUrl: awb ? `https://shiprocket.co/tracking/${awb}` : undefined,
        raw: { created, awb, courierName },
      };
    },

    async cancel(externalId: string, _ctx: PluginContext): Promise<void> {
      const cfg = config();
      await authorised<unknown>(cfg, "/orders/cancel", {
        ids: [Number.isFinite(Number(externalId)) ? Number(externalId) : externalId],
      });
    },

    async parseWebhook(
      request: WebhookRequest,
      _ctx: PluginContext,
    ): Promise<NormalizedDeliveryEvent> {
      const cfg = config();

      if (cfg.webhookSecret) {
        const apiKey = headerValue(request.headers, "x-api-key");
        const signature = headerValue(request.headers, "x-shiprocket-signature");

        const apiKeyValid = apiKey != null && safeEqualString(apiKey, cfg.webhookSecret);
        const signatureValid =
          signature != null &&
          verifyWebhookHmac({
            rawBody: request.rawBody,
            signature,
            secret: cfg.webhookSecret,
          });

        if (!apiKeyValid && !signatureValid) {
          throw new DeliveryProviderError("shiprocket_courier", "invalid webhook signature", 401);
        }
      }

      let body: unknown;
      try {
        body = JSON.parse(request.rawBody);
      } catch {
        throw new DeliveryProviderError("shiprocket_courier", "webhook body is not JSON", 400);
      }

      const externalId = pickString(body, [
        "shipment_id",
        "sr_order_id",
        "order_id",
        "data.shipment_id",
      ]);

      if (!externalId) {
        throw new DeliveryProviderError("shiprocket_courier", "webhook has no shipment id", 400);
      }

      const status = mapDeliveryStatus(
        pickString(body, [
          "current_status",
          "shipment_status",
          "status",
          "data.current_status",
          "data.shipment_status",
        ]),
      );

      const eventId =
        headerValue(request.headers, "x-shiprocket-event-id") ??
        pickString(body, ["event_id", "id", "data.event_id"]) ??
        `${externalId}:${status}:${pickString(body, ["updated_at", "created_at"]) ?? Date.now()}`;

      return {
        provider: "shiprocket_courier",
        eventId,
        externalId,
        status,
        riderName: pickString(body, ["rider_name", "delivery_boy_name"]) ?? undefined,
        riderPhone: pickString(body, ["rider_phone", "delivery_boy_phone"]) ?? undefined,
        occurredAt:
          pickString(body, ["updated_at", "created_at", "timestamp"]) ?? new Date().toISOString(),
        raw: body,
      };
    },
  };
}
