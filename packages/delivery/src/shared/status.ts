import type { DeliveryStatus } from "@apnasite-studio/commerce-core/shared";

const STATUS_ALIASES: Record<string, DeliveryStatus> = {
  pending: "pending",
  created: "pending",
  new: "pending",
  confirmed: "pending",
  assigned: "assigned",
  accepted: "assigned",
  courier_assigned: "assigned",
  awb_assigned: "assigned",
  rider_assigned: "assigned",
  picked_up: "picked_up",
  picked: "picked_up",
  pickedup: "picked_up",
  collected: "picked_up",
  out_for_delivery: "out_for_delivery",
  ofd: "out_for_delivery",
  in_transit: "out_for_delivery",
  dispatched: "out_for_delivery",
  delivered: "delivered",
  completed: "delivered",
  failed: "failed",
  undelivered: "failed",
  delivery_failed: "failed",
  returned: "returned",
  rto: "returned",
  rto_delivered: "returned",
  cancelled: "cancelled",
  canceled: "cancelled",
};

export function mapDeliveryStatus(value: string | null | undefined): DeliveryStatus {
  if (!value) return "pending";
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return STATUS_ALIASES[key] ?? "pending";
}

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  pending: "Waiting for a rider",
  assigned: "Rider assigned",
  picked_up: "Picked up",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  failed: "Delivery failed",
  returned: "Returned",
  cancelled: "Cancelled",
};

export const DELIVERY_STATUS_ORDER: readonly DeliveryStatus[] = [
  "pending",
  "assigned",
  "picked_up",
  "out_for_delivery",
  "delivered",
];

/** Normalises Indian numbers to the digits wa.me expects. */
export function normaliseWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.startsWith("0") && digits.length === 11) return `91${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const number = normaliseWhatsAppPhone(phone);
  if (!number) throw new TypeError("a WhatsApp number is required");
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
