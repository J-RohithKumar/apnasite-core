import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Invoice } from "../shared/types";
import { CommerceRpcError, mapOrder } from "./orders";
import type { Order } from "../shared/types";

function record(value: unknown): Record<string, unknown> {
  return (value ?? {}) as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface InvoiceWithOrder {
  invoice: Invoice;
  order: Order;
}

export function mapInvoice(raw: unknown): Invoice {
  const row = record(raw);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    orderId: text(row.order_id),
    invoiceNumber: text(row.invoice_number),
    fiscalYear: text(row.fiscal_year),
    sequenceNo: num(row.sequence_no),
    status: "finalized",
    issuedAt: text(row.issued_at),
    placeOfSupplyState: text(row.place_of_supply_state),
    gstLiability: text(row.gst_liability) as Invoice["gstLiability"],
    buyerName: row.buyer_name == null ? null : String(row.buyer_name),
    buyerGstin: row.buyer_gstin == null ? null : String(row.buyer_gstin),
    taxablePaise: num(row.taxable_paise),
    cgstPaise: num(row.cgst_paise),
    sgstPaise: num(row.sgst_paise),
    igstPaise: num(row.igst_paise),
    cessPaise: num(row.cess_paise),
    roundOffPaise: num(row.round_off_paise),
    totalPaise: num(row.total_paise),
    taxBreakup: Array.isArray(row.tax_breakup) ? (row.tax_breakup as Invoice["taxBreakup"]) : [],
  };
}

/**
 * Allocates the next gapless number for the outlet's financial year and copies
 * immutable line snapshots into invoice_items. Idempotent: a second call for
 * the same order returns the existing invoice id.
 */
export async function issueInvoice(supabase: SupabaseClient, orderId: string): Promise<string> {
  const { data, error } = await supabase.rpc("issue_invoice", { p_order: orderId });
  if (error) throw new CommerceRpcError("issue_invoice", error);
  return String(data);
}

/** Full reversal. Partial credit notes are a v0.2 feature. */
export async function issueCreditNote(
  supabase: SupabaseClient,
  invoiceId: string,
  reason: string,
): Promise<string> {
  if (reason.trim().length < 3) throw new Error("a credit note needs a reason");
  const { data, error } = await supabase.rpc("issue_credit_note", {
    p_invoice: invoiceId,
    p_reason: reason,
  });
  if (error) throw new CommerceRpcError("issue_credit_note", error);
  return String(data);
}

export async function getInvoiceForOrder(
  supabase: SupabaseClient,
  orderId: string,
): Promise<InvoiceWithOrder | null> {
  const { data, error } = await supabase
    .from("invoices")
    .select("*, orders(*), invoice_items(*)")
    .eq("order_id", orderId)
    .maybeSingle();

  if (error) throw new CommerceRpcError("get_invoice_for_order", error);
  if (!data) return null;

  const row = record(data);
  return { invoice: mapInvoice(row), order: mapOrder(row.orders) };
}

export interface GstSummaryLine {
  label: string;
  taxablePaise: number;
  rateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
}

export function buildGstSummary(invoice: Invoice): GstSummaryLine[] {
  return invoice.taxBreakup.map((row) => ({
    label: row.rateBps === 0 ? "Exempt / Nil" : `GST ${row.rateBps / 100}%`,
    taxablePaise: row.taxablePaise,
    rateBps: row.rateBps,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    igstPaise: row.igstPaise,
    cessPaise: row.cessPaise,
  }));
}

export function invoiceIsAggregatorTaxed(invoice: Invoice): boolean {
  return invoice.gstLiability === "aggregator_section_9_5";
}
