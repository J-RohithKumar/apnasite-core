import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  NormalizedWebhookEvent,
  PaymentIntent,
  PaymentIntentInput,
  PaymentProvider,
  PluginContext,
  RefundInput,
  RefundResult,
  VerifiedPayment,
  VerifyPaymentInput,
  WebhookRequest,
} from "@apnasite-studio/commerce-core/plugins";
import type { PaymentMethod } from "@apnasite-studio/commerce-core/shared";
import {
  PaymentConfigError,
  PaymentProviderError,
  WebhookSignatureError,
  readRazorpayConfig,
  type RazorpayConfig,
} from "./env";
import type {
  RazorpayOrder,
  RazorpayPaymentEntity,
  RazorpayRefundEntity,
  RazorpayWebhookPayload,
} from "../shared/types";

export interface RazorpayProviderOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Override for tests or a proxy. */
  config?: RazorpayConfig;
}

function basicAuth(keyId: string, keySecret: string): string {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

function safeEqualHex(expectedHex: string, providedHex: string): boolean {
  if (!/^[a-f0-9]+$/i.test(providedHex)) return false;
  if (expectedHex.length !== providedHex.length) return false;
  return timingSafeEqual(
    Buffer.from(expectedHex, "hex"),
    Buffer.from(providedHex.toLowerCase(), "hex"),
  );
}

export function verifyRazorpayPaymentSignature(input: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  const expected = createHmac("sha256", input.keySecret)
    .update(`${input.orderId}|${input.paymentId}`)
    .digest("hex");
  return safeEqualHex(expected, input.signature);
}

export function verifyRazorpayWebhookSignature(input: {
  rawBody: string;
  signature: string;
  webhookSecret: string;
}): boolean {
  const expected = createHmac("sha256", input.webhookSecret)
    .update(input.rawBody)
    .digest("hex");
  return safeEqualHex(expected, input.signature);
}

export function mapRazorpayMethod(method: string | undefined): PaymentMethod {
  switch ((method ?? "").toLowerCase()) {
    case "card":
      return "card";
    case "upi":
      return "upi";
    case "wallet":
      return "wallet";
    case "cash":
      return "cash";
    default:
      return "razorpay";
  }
}

function headerLookup(headers: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([key, value]) => [key.toLowerCase(), value]),
  );
}

function noteStrings(notes: Record<string, string> | undefined): Record<string, string> {
  if (!notes) return {};
  return Object.fromEntries(
    Object.entries(notes).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

function entityId(payload: RazorpayWebhookPayload): string {
  return (
    payload.payload.payment?.entity.id ??
    payload.payload.refund?.entity.id ??
    payload.payload.order?.entity.id ??
    String(payload.created_at)
  );
}

export function createRazorpayProvider(options: RazorpayProviderOptions = {}): PaymentProvider {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const env = options.env ?? process.env;

  const config = (): RazorpayConfig => options.config ?? readRazorpayConfig(env);

  async function request<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown },
  ): Promise<T> {
    const { keyId, keySecret, apiBaseUrl } = config();
    const response = await fetchImpl(`${apiBaseUrl.replace(/\/+$/, "")}${path}`, {
      method: init.method,
      headers: {
        Authorization: basicAuth(keyId, keySecret),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }

    if (!response.ok) {
      const message =
        typeof parsed === "object" && parsed !== null && "error" in parsed
          ? JSON.stringify((parsed as { error: unknown }).error)
          : `HTTP ${response.status}`;
      throw new PaymentProviderError("razorpay", message, response.status, parsed);
    }

    return parsed as T;
  }

  return {
    id: "razorpay",
    label: "Razorpay",

    supports(input: PaymentIntentInput): boolean {
      return input.amountPaise > 0 && input.currency === "INR";
    },

    async createIntent(input: PaymentIntentInput, ctx: PluginContext): Promise<PaymentIntent> {
      const { keyId } = config();
      const receipt = input.receipt.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);

      const order = await request<RazorpayOrder>("/orders", {
        method: "POST",
        body: {
          amount: input.amountPaise,
          currency: input.currency,
          receipt: receipt || `rcpt_${Date.now()}`,
          notes: {
            order_id: input.orderId,
            outlet_id: ctx.outletId,
            idempotency_key: input.idempotencyKey,
            ...noteStrings(input.notes),
          },
        },
      });

      return {
        providerId: "razorpay",
        providerOrderId: order.id,
        amountPaise: order.amount,
        currency: order.currency,
        publicKey: keyId,
        clientPayload: {
          key: keyId,
          orderId: order.id,
          amount: order.amount,
          currency: order.currency,
        },
      };
    },

    async verifyPayment(input: VerifyPaymentInput, _ctx: PluginContext): Promise<VerifiedPayment> {
      const { keySecret } = config();

      if (
        !verifyRazorpayPaymentSignature({
          orderId: input.providerOrderId,
          paymentId: input.providerPaymentId,
          signature: input.signature,
          keySecret,
        })
      ) {
        throw new WebhookSignatureError("razorpay");
      }

      const raw = (input.raw ?? {}) as { method?: string; status?: string };
      return {
        providerPaymentId: input.providerPaymentId,
        providerOrderId: input.providerOrderId,
        status: raw.status === "failed" ? "failed" : "captured",
        method: mapRazorpayMethod(raw.method),
      };
    },

    async refund(input: RefundInput, _ctx: PluginContext): Promise<RefundResult> {
      const refund = await request<RazorpayRefundEntity>(
        `/payments/${encodeURIComponent(input.providerPaymentId)}/refund`,
        {
          method: "POST",
          body: {
            amount: input.amountPaise,
            speed: "normal",
            notes: {
              idempotency_key: input.idempotencyKey,
              reason: input.reason ?? "",
            },
          },
        },
      );

      return {
        providerRefundId: refund.id,
        status: refund.status,
        amountPaise: refund.amount,
      };
    },

    async parseWebhook(
      requestInput: WebhookRequest,
      _ctx: PluginContext,
    ): Promise<NormalizedWebhookEvent> {
      const { webhookSecret } = config();
      const headers = headerLookup(requestInput.headers);
      const signature = headers["x-razorpay-signature"];

      if (
        !signature ||
        !verifyRazorpayWebhookSignature({
          rawBody: requestInput.rawBody,
          signature,
          webhookSecret,
        })
      ) {
        throw new WebhookSignatureError("razorpay");
      }

      let payload: RazorpayWebhookPayload;
      try {
        payload = JSON.parse(requestInput.rawBody) as RazorpayWebhookPayload;
      } catch {
        throw new PaymentProviderError("razorpay", "webhook body is not JSON", 400);
      }

      const eventId = headers["x-razorpay-event-id"] ?? `${payload.event}:${entityId(payload)}`;
      const receivedAt = new Date(payload.created_at * 1000).toISOString();

      if (payload.event === "payment.captured" || payload.event === "payment.failed") {
        const payment = payload.payload.payment?.entity;
        if (!payment) {
          throw new PaymentProviderError("razorpay", "payment entity missing from webhook", 400);
        }

        return {
          provider: "razorpay",
          eventId,
          type: payload.event,
          metadata: noteStrings(payment.notes),
          payment: {
            providerOrderId: payment.order_id ?? "",
            providerPaymentId: payment.id,
            amountPaise: payment.amount,
            method: mapRazorpayMethod(payment.method),
          },
          receivedAt,
          raw: payload,
        };
      }

      if (payload.event === "refund.processed") {
        const refund = payload.payload.refund?.entity;
        if (!refund) {
          throw new PaymentProviderError("razorpay", "refund entity missing from webhook", 400);
        }

        return {
          provider: "razorpay",
          eventId,
          type: "refund.processed",
          metadata: noteStrings(refund.notes),
          refund: {
            providerPaymentId: refund.payment_id,
            providerRefundId: refund.id,
            amountPaise: refund.amount,
            status: refund.status,
          },
          receivedAt,
          raw: payload,
        };
      }

      return {
        provider: "razorpay",
        eventId,
        type: "unknown",
        receivedAt,
        raw: payload,
      };
    },
  };
}

export { PaymentConfigError };
