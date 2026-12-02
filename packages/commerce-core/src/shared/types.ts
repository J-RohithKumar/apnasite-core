export type Uuid = string;
export type IsoTimestamp = string;
export type OrderChannel = "website" | "walk_in_pos" | "zomato" | "swiggy";
export type GstLiability = "merchant" | "aggregator_section_9_5";
export type OrderStatus =
  | "draft"
  | "placed"
  | "accepted"
  | "preparing"
  | "ready"
  | "dispatched"
  | "completed"
  | "cancelled";
export type OrderItemStatus = "queued" | "preparing" | "ready" | "served" | "cancelled";
export type PaymentStatus = "unpaid" | "partially_paid" | "paid" | "refunded" | "failed";
export type PaymentMethod =
  | "cash"
  | "card"
  | "upi"
  | "razorpay"
  | "wallet"
  | "aggregator_settlement"
  | "credit";
export type PaymentTxnStatus = "created" | "authorized" | "captured" | "failed" | "refunded" | "partially_refunded";
export type StaffRole = "owner" | "manager" | "cashier" | "kitchen" | "rider" | "accountant";
export type ItemKind = "goods" | "service";
export type DeliveryProviderId = "shiprocket_quick" | "shiprocket_courier" | "own_rider_whatsapp";
export type DeliveryStatus =
  | "pending"
  | "assigned"
  | "picked_up"
  | "out_for_delivery"
  | "delivered"
  | "failed"
  | "returned"
  | "cancelled";
export type PayType = "daily" | "monthly" | "hourly";

export const CHANNEL_LABELS: Record<OrderChannel, string> = {
  website: "Website",
  walk_in_pos: "Walk-in POS",
  zomato: "Zomato",
  swiggy: "Swiggy",
};

export function channelLiability(channel: OrderChannel): GstLiability {
  return channel === "zomato" || channel === "swiggy"
    ? "aggregator_section_9_5"
    : "merchant";
}

export interface Outlet {
  id: Uuid;
  slug: string;
  legalName: string;
  displayName: string;
  gstin: string | null;
  stateCode: string;
  timezone: string;
  currency: string;
  invoicePrefix: string;
  fiscalYearStartMonth: number;
  roundOffEnabled: boolean;
  isActive: boolean;
}

export interface StaffMember {
  id: Uuid;
  userId: Uuid;
  outletId: Uuid;
  role: StaffRole;
  displayName: string;
  phone: string | null;
  isActive: boolean;
}

export interface TaxRate {
  id: Uuid;
  code: string;
  label: string;
  rateBps: number;
  cessBps: number;
}

export interface Category {
  id: Uuid;
  outletId: Uuid;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
}

export interface CatalogVariant {
  id: Uuid;
  itemId: Uuid;
  name: string;
  sku: string | null;
  pricePaise: number | null;
  isDefault: boolean;
  isActive: boolean;
}

export interface Modifier {
  id: Uuid;
  groupId: Uuid;
  name: string;
  priceDeltaPaise: number;
  isActive: boolean;
}

export interface ModifierGroup {
  id: Uuid;
  outletId: Uuid;
  name: string;
  minSelect: number;
  maxSelect: number;
  isRequired: boolean;
  modifiers: Modifier[];
}

export interface CatalogItem {
  id: Uuid;
  outletId: Uuid;
  categoryId: Uuid;
  kind: ItemKind;
  name: string;
  slug: string;
  description: string | null;
  hsnSacCode: string;
  taxRateId: Uuid;
  taxRateBps: number;
  cessBps: number;
  priceIncludesTax: boolean;
  basePricePaise: number;
  imageKey: string | null;
  /** Free-form merchandising data: veg flag, spice level, badges, etc. */
  metadata: Record<string, unknown>;
  isPublished: boolean;
  isActive: boolean;
  sortOrder: number;
  variants: CatalogVariant[];
  modifierGroups: ModifierGroup[];
}

export interface CartModifier {
  id: Uuid;
  name: string;
  priceDeltaPaise: number;
}

export interface CartLine {
  /** Stable key: item + variant + sorted modifier ids. */
  key: string;
  itemId: Uuid;
  variantId: Uuid | null;
  quantity: number;
  modifierIds: Uuid[];
  name: string;
  variantName: string | null;
  unitPricePaise: number;
  modifiers: CartModifier[];
  taxRateBps: number;
  cessBps: number;
  priceIncludesTax: boolean;
  notes?: string;
}

export interface CreateOrderLineInput {
  itemId: Uuid;
  variantId?: Uuid | null;
  quantity: number;
  modifierIds?: Uuid[];
  notes?: string;
}

export interface CreateOrderInput {
  outletId: Uuid;
  channel: OrderChannel;
  lines: CreateOrderLineInput[];
  clientRequestId: Uuid;
  customer?: {
    name?: string;
    phone?: string;
    gstin?: string;
    address?: Record<string, unknown>;
    aggregatorOrderRef?: string;
    aggregatorGstin?: string;
  };
  placeOfSupplyState?: string;
  notes?: string;
}

export interface Order {
  id: Uuid;
  outletId: Uuid;
  orderNumber: number;
  channel: OrderChannel;
  status: OrderStatus;
  gstLiability: GstLiability;
  placeOfSupplyState: string;
  customerName: string | null;
  customerPhone: string | null;
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paymentStatus: PaymentStatus;
  invoiceId: Uuid | null;
  trackingToken: Uuid;
  placedAt: IsoTimestamp;
  completedAt: IsoTimestamp | null;
  cancelledAt: IsoTimestamp | null;
  notes: string | null;
}

export interface OrderItem {
  id: Uuid;
  orderId: Uuid;
  catalogItemId: Uuid | null;
  variantId: Uuid | null;
  nameSnapshot: string;
  skuSnapshot: string | null;
  hsnSacCode: string;
  kind: ItemKind;
  quantity: number;
  unitPricePaise: number;
  modifiersSnapshot: CartModifier[];
  grossPaise: number;
  taxablePaise: number;
  taxRateBps: number;
  cessRateBps: number;
  priceIncludesTax: boolean;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
  status: OrderItemStatus;
  kitchenStation: string | null;
  notes: string | null;
}

export interface Invoice {
  id: Uuid;
  outletId: Uuid;
  orderId: Uuid;
  invoiceNumber: string;
  fiscalYear: string;
  sequenceNo: number;
  status: "finalized";
  issuedAt: IsoTimestamp;
  placeOfSupplyState: string;
  gstLiability: GstLiability;
  buyerName: string | null;
  buyerGstin: string | null;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  taxBreakup: Array<{
    rateBps: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    cessPaise: number;
  }>;
}

export interface CreditNote {
  id: Uuid;
  invoiceId: Uuid;
  creditNoteNumber: string;
  reason: string;
  totalPaise: number;
  issuedAt: IsoTimestamp;
}

export interface Payment {
  id: Uuid;
  orderId: Uuid;
  method: PaymentMethod;
  status: PaymentTxnStatus;
  amountPaise: number;
  tenderedPaise: number | null;
  changePaise: number | null;
  provider: string | null;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  upiVpa: string | null;
  createdAt: IsoTimestamp;
}

export interface DeliveryAssignment {
  id: Uuid;
  orderId: Uuid;
  provider: DeliveryProviderId;
  status: DeliveryStatus;
  externalId: string | null;
  riderName: string | null;
  riderPhone: string | null;
  trackingUrl: string | null;
  assignedAt: IsoTimestamp;
  deliveredAt: IsoTimestamp | null;
}

export interface AttendanceSession {
  id: Uuid;
  outletId: Uuid;
  staffId: Uuid;
  clockInAt: IsoTimestamp;
  clockOutAt: IsoTimestamp | null;
  distanceM: number | null;
  status: "open" | "closed" | "flagged";
  source: "pos" | "mobile" | "manual";
}

export interface PayrollLine {
  id: Uuid;
  runId: Uuid;
  staffId: Uuid;
  daysPresent: number;
  daysPaid: number;
  overtimeMinutes: number;
  basePaise: number;
  overtimePaise: number;
  deductionsPaise: number;
  netPaise: number;
}

export interface VendorExpense {
  id: Uuid;
  outletId: Uuid;
  vendorName: string;
  category: string;
  amountPaise: number;
  gstPaise: number;
  invoiceRef: string | null;
  spentOn: string;
  paidVia: "cash" | "upi" | "card" | "bank" | "credit";
  receiptKey: string | null;
  notes: string | null;
}
