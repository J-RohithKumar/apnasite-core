"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AddVendorExpenseInput, VendorExpenseView } from "../shared/types";

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return value == null ? "" : String(value);
}

function nullableText(value: unknown): string | null {
  return value == null ? null : String(value);
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mapClientExpense(raw: unknown): VendorExpenseView {
  const row = record(raw);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    vendorId: nullableText(row.vendor_id),
    vendorName: text(row.vendor_name),
    category: text(row.category),
    amountPaise: num(row.amount_paise),
    gstPaise: num(row.gst_paise),
    invoiceRef: nullableText(row.invoice_ref),
    spentOn: text(row.spent_on),
    paidVia: text(row.paid_via) as VendorExpenseView["paidVia"],
    receiptKey: nullableText(row.receipt_key),
    notes: nullableText(row.notes),
    createdBy: nullableText(row.created_by),
    createdAt: text(row.created_at),
  };
}

export async function addVendorExpense(
  supabase: SupabaseClient,
  input: AddVendorExpenseInput,
): Promise<VendorExpenseView> {
  const { data, error } = await supabase.rpc("add_vendor_expense", {
    p_outlet: input.outletId,
    p_vendor_name: input.vendorName,
    p_category: input.category,
    p_amount_paise: input.amountPaise,
    p_gst_paise: input.gstPaise ?? 0,
    p_vendor_id: input.vendorId ?? null,
    p_invoice_ref: input.invoiceRef ?? null,
    p_spent_on: input.spentOn ?? new Date().toISOString().slice(0, 10),
    p_paid_via: input.paidVia ?? "upi",
    p_receipt_key: input.receiptKey ?? null,
    p_notes: input.notes ?? null,
  });

  if (error) throw error;
  return mapClientExpense(data);
}
