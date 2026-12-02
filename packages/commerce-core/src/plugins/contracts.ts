import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  DeliveryAssignment,
  DeliveryProviderId,
  Invoice,
  Order,
  OrderChannel,
  OrderItem,
  Payment,
  PaymentMethod,
} from "../shared/types";

export interface PluginLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface PluginContext {
  /**
   * Service-role client when called from a webhook/cron, or a user-scoped
   * client when called from a server action. RLS still applies in the latter.
   */
  supabase: SupabaseClient;
  outletId: string;
  now(): Date;
  logger: PluginLogger;
  env: Readonly<Record<string, string | undefined>>;
}

/* ───────────────────────────── Payments ───────────────────────────── */

export interface PaymentIntentInput {
  orderId: string;
  amountPaise: number;
  currency: string;
  receipt: string;
  idempotencyKey: string;
  customer?: { name?: string; email?: string; phone?: string };
  notes?: Record<string, string>;
}

export interface PaymentIntent {
  providerId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  /** Publishable key the browser checkout needs. */
  publicKey?: string;
  /** Opaque data the browser SDK needs (e.g. Razorpay order object). */
  clientPayload?: Record<string, unknown>;
  expiresAt?: string;
}

export interface VerifyPaymentInput {
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
  raw?: unknown;
}

export interface VerifiedPayment {
  providerPaymentId: string;
  providerOrderId: string;
  amountPaise?: number;
  status: "captured" | "authorized" | "failed";
  method: PaymentMethod;
}

export interface RefundInput {
  paymentId: string;
  providerPaymentId: string;
  amountPaise: number;
  reason?: string;
  idempotencyKey: string;
}

export interface RefundResult {
  providerRefundId: string;
  status: "pending" | "processed" | "failed";
  amountPaise: number;
}

export interface WebhookRequest {
  rawBody: string;
  headers: Record<string, string | undefined>;
}

export interface NormalizedWebhookEvent {
  provider: string;
  eventId: string;
  type: "payment.captured" | "payment.failed" | "refund.processed" | "unknown";
  /** Provider-supplied hints, e.g. the local order id we put in notes. */
  metadata?: Record<string, string>;
  payment?: {
    providerOrderId: string;
    providerPaymentId: string;
    amountPaise: number;
    method: PaymentMethod;
  };
  refund?: {
    providerPaymentId: string;
    providerRefundId: string;
    amountPaise: number;
    status: "pending" | "processed" | "failed";
  };
  receivedAt: string;
  raw: unknown;
}

export interface PaymentProvider {
  readonly id: string;
  readonly label: string;
  /** Cheap pre-flight check; return false to hide the method for this order. */
  supports(input: PaymentIntentInput): boolean;
  createIntent(input: PaymentIntentInput, ctx: PluginContext): Promise<PaymentIntent>;
  verifyPayment?(input: VerifyPaymentInput, ctx: PluginContext): Promise<VerifiedPayment>;
  refund?(input: RefundInput, ctx: PluginContext): Promise<RefundResult>;
  parseWebhook(request: WebhookRequest, ctx: PluginContext): Promise<NormalizedWebhookEvent>;
}

/* ───────────────────────────── Delivery ───────────────────────────── */

export interface DeliveryAddress {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  lat?: number;
  lng?: number;
}

export interface DeliveryRequest {
  orderId: string;
  outletId: string;
  pickup: {
    name: string;
    phone: string;
    line1: string;
    city: string;
    state: string;
    pincode: string;
    lat?: number;
    lng?: number;
  };
  drop: DeliveryAddress;
  package: {
    weightGrams: number;
    declaredValuePaise: number;
    itemsCount: number;
  };
  paymentMode: "prepaid" | "cod";
  scheduledAt?: string;
  notes?: string;
}

export interface DeliveryQuote {
  providerId: DeliveryProviderId;
  serviceable: boolean;
  feePaise: number;
  etaMinutes: number;
  courierName?: string;
  reason?: string;
}

export interface DispatchResult {
  providerId: DeliveryProviderId;
  externalId: string;
  status: DeliveryAssignment["status"];
  riderName?: string;
  riderPhone?: string;
  trackingUrl?: string;
  /** e.g. a wa.me deep link for the own-rider fallback. */
  actionUrl?: string;
  raw?: unknown;
}

export interface NormalizedDeliveryEvent {
  provider: DeliveryProviderId;
  eventId: string;
  externalId: string;
  status: DeliveryAssignment["status"];
  riderName?: string;
  riderPhone?: string;
  occurredAt: string;
  raw: unknown;
}

export interface DeliveryProvider {
  readonly id: DeliveryProviderId;
  readonly label: string;
  quote(request: DeliveryRequest, ctx: PluginContext): Promise<DeliveryQuote>;
  dispatch(request: DeliveryRequest, ctx: PluginContext): Promise<DispatchResult>;
  cancel(externalId: string, ctx: PluginContext): Promise<void>;
  parseWebhook(request: WebhookRequest, ctx: PluginContext): Promise<NormalizedDeliveryEvent>;
}

/* ─────────────────────── Order lifecycle hooks ─────────────────────── */

export interface OrderEventBase {
  orderId: string;
  outletId: string;
  channel: OrderChannel;
  occurredAt: string;
}

export interface OrderCreatedEvent extends OrderEventBase {
  order: Order;
  items: OrderItem[];
}

export interface OrderStatusChangedEvent extends OrderEventBase {
  from: Order["status"];
  to: Order["status"];
  reason?: string;
}

export interface PaymentCapturedEvent extends OrderEventBase {
  payment: Payment;
}

export interface InvoiceIssuedEvent extends OrderEventBase {
  invoice: Invoice;
}

/**
 * Side effects only. A hook must never be the source of truth for money and
 * must never throw back into the sale path — the registry isolates failures.
 */
export interface OrderLifecycleHooks {
  readonly id: string;
  onOrderCreated?(event: OrderCreatedEvent, ctx: PluginContext): Promise<void> | void;
  onOrderStatusChanged?(event: OrderStatusChangedEvent, ctx: PluginContext): Promise<void> | void;
  onPaymentCaptured?(event: PaymentCapturedEvent, ctx: PluginContext): Promise<void> | void;
  onInvoiceIssued?(event: InvoiceIssuedEvent, ctx: PluginContext): Promise<void> | void;
}

export type HookName = Exclude<keyof OrderLifecycleHooks, "id">;
