import type { Order, OrderItemStatus, OrderStatus } from "@apnasite-studio/commerce-core/shared";

export interface StorefrontOutlet {
  id: string;
  slug: string;
  displayName: string;
  gstin: string | null;
  stateCode: string;
  currency: string;
  timezone: string;
}

export interface StorefrontCustomer {
  name?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
    lat?: number;
    lng?: number;
  };
}

export interface PlaceStorefrontOrderInput {
  outletId: string;
  lines: Array<{
    itemId: string;
    variantId?: string | null;
    quantity: number;
    modifierIds?: string[];
    notes?: string;
  }>;
  customer?: StorefrontCustomer;
  placeOfSupplyState?: string;
  notes?: string;
  /** Reuse the same UUID when retrying so the database deduplicates. */
  clientRequestId?: string;
}

export interface StorefrontOrderResult {
  orderId: string;
  orderNumber: number;
  status: OrderStatus;
  paymentStatus: Order["paymentStatus"];
  totalPaise: number;
  trackingToken: string;
  placedAt: string;
}

export interface StorefrontTrackingItem {
  name: string;
  quantity: number;
  status: OrderItemStatus;
}

export interface StorefrontTrackingView {
  orderId: string;
  orderNumber: number;
  status: OrderStatus;
  paymentStatus: Order["paymentStatus"];
  placedAt: string;
  totalPaise: number;
  items: StorefrontTrackingItem[];
}

export const STOREFRONT_ORDER_STEPS: readonly OrderStatus[] = [
  "placed",
  "accepted",
  "preparing",
  "ready",
  "dispatched",
  "completed",
];

export const STOREFRONT_STATUS_LABELS: Record<OrderStatus, string> = {
  draft: "Draft",
  placed: "Order placed",
  accepted: "Accepted by the kitchen",
  preparing: "Being prepared",
  ready: "Ready",
  dispatched: "On the way",
  completed: "Completed",
  cancelled: "Cancelled",
};
