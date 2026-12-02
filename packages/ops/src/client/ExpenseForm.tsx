"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPaise, toPaise } from "@apnasite-studio/commerce-core/shared";
import { addVendorExpense } from "./expense-actions";
import type { AddVendorExpenseInput, VendorExpenseView } from "../shared/types";

export interface ExpenseFormProps {
  supabase: SupabaseClient;
  outletId: string;
  vendors?: ReadonlyArray<{ id: string; name: string }>;
  categories?: readonly string[];
  onSaved?: (expense: VendorExpenseView) => void;
  className?: string;
}

const DEFAULT_CATEGORIES = [
  "vegetables",
  "dairy",
  "meat",
  "groceries",
  "packaging",
  "utilities",
  "rent",
  "salaries",
  "marketing",
  "other",
] as const;

const PAYMENT_MODES = ["upi", "cash", "card", "bank", "credit"] as const;

export function ExpenseForm({
  supabase,
  outletId,
  vendors = [],
  categories = DEFAULT_CATEGORIES,
  onSaved,
  className = "",
}: ExpenseFormProps) {
  const [vendorName, setVendorName] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [category, setCategory] = useState<string>(categories[0] ?? "other");
  const [amount, setAmount] = useState("");
  const [gst, setGst] = useState("");
  const [invoiceRef, setInvoiceRef] = useState("");
  const [spentOn, setSpentOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [paidVia, setPaidVia] = useState<AddVendorExpenseInput["paidVia"]>("upi");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<VendorExpenseView | null>(null);

  const amountPaise = (() => {
    try {
      return amount.trim() ? toPaise(amount) : 0;
    } catch {
      return null;
    }
  })();

  const gstPaise = (() => {
    try {
      return gst.trim() ? toPaise(gst) : 0;
    } catch {
      return null;
    }
  })();

  const valid =
    vendorName.trim().length > 1 &&
    amountPaise != null &&
    amountPaise > 0 &&
    gstPaise != null &&
    gstPaise >= 0 &&
    spentOn !== "";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || amountPaise == null || gstPaise == null) return;

    setBusy(true);
    setError(null);
    setSaved(null);

    try {
      const expense = await addVendorExpense(supabase, {
        outletId,
        vendorName: vendorName.trim(),
        vendorId: vendorId || null,
        category,
        amountPaise,
        gstPaise,
        invoiceRef: invoiceRef.trim() || null,
        spentOn,
        paidVia,
        notes: notes.trim() || null,
      });

      setSaved(expense);
      onSaved?.(expense);
      setVendorName("");
      setVendorId("");
      setAmount("");
      setGst("");
      setInvoiceRef("");
      setNotes("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    "w-full rounded-xl border border-[var(--apna-border,#e2e8f0)] bg-transparent px-3 py-2 text-sm text-[var(--apna-text,#0f172a)] outline-none focus:border-[var(--apna-primary,#0f172a)]";
  const labelClass = "text-xs font-semibold text-[var(--apna-muted,#64748b)]";

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={`rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)] p-5 ${className}`}
    >
      <h2 className="text-base font-semibold text-[var(--apna-text,#0f172a)]">Record vendor expense</h2>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2">
          <span className={labelClass}>Vendor</span>
          <input
            value={vendorName}
            onChange={(event) => setVendorName(event.target.value)}
            list="apna-vendors"
            placeholder="e.g. Fresh Farm Produce"
            className={inputClass}
            required
          />
          {vendors.length > 0 ? (
            <datalist id="apna-vendors">
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.name} />
              ))}
            </datalist>
          ) : null}
        </label>

        {vendors.length > 0 ? (
          <label className="space-y-1 sm:col-span-2">
            <span className={labelClass}>Linked vendor record (optional)</span>
            <select
              value={vendorId}
              onChange={(event) => {
                setVendorId(event.target.value);
                const match = vendors.find((vendor) => vendor.id === event.target.value);
                if (match) setVendorName(match.name);
              }}
              className={inputClass}
            >
              <option value="">Not linked</option>
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="space-y-1">
          <span className={labelClass}>Category</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className={inputClass}
          >
            {categories.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className={labelClass}>Spent on</span>
          <input
            type="date"
            value={spentOn}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(event) => setSpentOn(event.target.value)}
            className={inputClass}
            required
          />
        </label>

        <label className="space-y-1">
          <span className={labelClass}>Amount (₹)</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="1250.00"
            className={inputClass}
            required
          />
        </label>

        <label className="space-y-1">
          <span className={labelClass}>GST included (₹)</span>
          <input
            inputMode="decimal"
            value={gst}
            onChange={(event) => setGst(event.target.value)}
            placeholder="0.00"
            className={inputClass}
          />
        </label>

        <label className="space-y-1">
          <span className={labelClass}>Invoice ref</span>
          <input
            value={invoiceRef}
            onChange={(event) => setInvoiceRef(event.target.value)}
            placeholder="Vendor bill number"
            className={inputClass}
          />
        </label>

        <label className="space-y-1">
          <span className={labelClass}>Paid via</span>
          <select
            value={paidVia}
            onChange={(event) => setPaidVia(event.target.value as AddVendorExpenseInput["paidVia"])}
            className={inputClass}
          >
            {PAYMENT_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {mode}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 sm:col-span-2">
          <span className={labelClass}>Notes</span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            className={inputClass}
          />
        </label>
      </div>

      {error ? (
        <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      {saved ? (
        <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700">
          Saved {formatPaise(saved.amountPaise)} to {saved.vendorName}.
        </p>
      ) : null}

      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-xs text-[var(--apna-muted,#64748b)]">
          {amountPaise != null && amountPaise > 0 ? formatPaise(amountPaise) : "Enter an amount"}
        </p>
        <button
          type="submit"
          disabled={!valid || busy}
          className="rounded-xl bg-[var(--apna-primary,#0f172a)] px-4 py-2 text-sm font-semibold text-[var(--apna-primary-contrast,#fff)] disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save expense"}
        </button>
      </div>
    </form>
  );
}
