export type SettlementProvider = "zomato" | "swiggy" | "razorpay";

export interface SettlementRow {
  provider: SettlementProvider;
  /** Aggregator order reference or Razorpay order id. */
  orderRef: string;
  grossPaise: number;
  commissionPaise: number;
  gstOnCommissionPaise: number;
  netPayoutPaise: number;
  /** ISO date when known, otherwise the raw cell value. */
  occurredOn: string | null;
  status: string | null;
  raw: Record<string, string>;
}

export interface SettlementSummary {
  rows: number;
  grossPaise: number;
  commissionPaise: number;
  gstOnCommissionPaise: number;
  netPayoutPaise: number;
}

export interface RazorpayOrder {
  id: string;
  entity: "order";
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string | null;
  status: string;
  notes: Record<string, string>;
  created_at: number;
}

export interface RazorpayPaymentEntity {
  id: string;
  entity: "payment";
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  order_id: string | null;
  method: string;
  notes?: Record<string, string>;
  created_at: number;
}

export interface RazorpayRefundEntity {
  id: string;
  entity: "refund";
  amount: number;
  currency: string;
  payment_id: string;
  status: "pending" | "processed" | "failed";
  notes?: Record<string, string>;
  created_at: number;
}

export interface RazorpayWebhookPayload {
  entity: "event";
  account_id: string;
  event: string;
  contains: string[];
  payload: {
    payment?: { entity: RazorpayPaymentEntity };
    refund?: { entity: RazorpayRefundEntity };
    order?: { entity: RazorpayOrder };
  };
  created_at: number;
}

export interface UpiIntentPayload {
  vpa: string;
  payeeName: string;
  amountPaise: number;
  reference: string;
  note?: string;
}
