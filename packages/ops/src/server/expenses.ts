import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AddVendorExpenseInput, VendorExpenseView } from "../shared/types";
import { nullableText, num, record, text } from "./map";

export function mapVendorExpense(raw: unknown): VendorExpenseView {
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
  return mapVendorExpense(data);
}

export interface ListExpensesOptions {
  outletId: string;
  from?: string;
  to?: string;
  category?: string;
  vendorId?: string;
  limit?: number;
}

export async function listVendorExpenses(
  supabase: SupabaseClient,
  options: ListExpensesOptions,
): Promise<VendorExpenseView[]> {
  let query = supabase
    .from("vendor_expenses")
    .select("*")
    .eq("outlet_id", options.outletId)
    .order("spent_on", { ascending: false })
    .limit(options.limit ?? 200);

  if (options.from) query = query.gte("spent_on", options.from);
  if (options.to) query = query.lte("spent_on", options.to);
  if (options.category) query = query.eq("category", options.category);
  if (options.vendorId) query = query.eq("vendor_id", options.vendorId);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []).map(mapVendorExpense);
}

export interface VendorInput {
  outletId: string;
  name: string;
  phone?: string | null;
  gstin?: string | null;
  category?: string | null;
}

export async function createVendor(
  supabase: SupabaseClient,
  input: VendorInput,
): Promise<string> {
  const { data, error } = await supabase
    .from("vendors")
    .insert({
      outlet_id: input.outletId,
      name: input.name,
      phone: input.phone ?? null,
      gstin: input.gstin ?? null,
      category: input.category ?? null,
    })
    .select("id")
    .single();

  if (error) throw error;
  return String(record(data).id);
}

export async function listVendors(
  supabase: SupabaseClient,
  outletId: string,
): Promise<Array<{ id: string; name: string; phone: string | null; category: string | null }>> {
  const { data, error } = await supabase
    .from("vendors")
    .select("id, name, phone, category")
    .eq("outlet_id", outletId)
    .eq("is_active", true)
    .order("name");

  if (error) throw error;
  return (data ?? []).map((raw) => {
    const row = record(raw);
    return {
      id: text(row.id),
      name: text(row.name),
      phone: nullableText(row.phone),
      category: nullableText(row.category),
    };
  });
}
