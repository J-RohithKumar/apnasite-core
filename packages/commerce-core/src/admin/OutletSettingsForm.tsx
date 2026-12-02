"use client";

import { useState } from "react";
import { GST_STATE_CODES, isValidGstin } from "../shared/gst";

export interface OutletSettingsValues {
  legalName: string;
  displayName: string;
  gstin: string;
  stateCode: string;
  invoicePrefix: string;
  fiscalYearStartMonth: number;
  roundOffEnabled: boolean;
  timezone: string;
}

export interface OutletSettingsFormProps {
  initial: OutletSettingsValues;
  onSave: (values: OutletSettingsValues) => Promise<void>;
}

const field =
  "mt-1 w-full rounded-xl border border-[var(--apna-border,#e2e8f0)] bg-transparent px-3 py-2 text-sm outline-none focus:border-[var(--apna-primary,#0f172a)]";

export function OutletSettingsForm({ initial, onSave }: OutletSettingsFormProps) {
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const gstinValid = values.gstin.length === 0 || isValidGstin(values.gstin);
  const gstinState = values.gstin.length >= 2 ? values.gstin.slice(0, 2) : null;
  const stateMismatch =
    gstinValid && gstinState && gstinState !== values.stateCode ? gstinState : null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);

    if (!gstinValid) {
      setError("Enter a valid 15-character GSTIN.");
      return;
    }
    if (values.invoicePrefix.length < 2 || values.invoicePrefix.length > 8) {
      setError("Invoice prefix must be 2–8 characters.");
      return;
    }

    setBusy(true);
    try {
      await onSave({ ...values, gstin: values.gstin.toUpperCase() });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Legal name
          <input
            className={field}
            value={values.legalName}
            onChange={(event) => setValues({ ...values, legalName: event.target.value })}
            required
          />
        </label>
        <label className="block text-sm font-medium">
          Display name
          <input
            className={field}
            value={values.displayName}
            onChange={(event) => setValues({ ...values, displayName: event.target.value })}
            required
          />
        </label>
        <label className="block text-sm font-medium">
          GSTIN
          <input
            className={field}
            value={values.gstin}
            onChange={(event) =>
              setValues({ ...values, gstin: event.target.value.toUpperCase().slice(0, 15) })
            }
            placeholder="29ABCDE1234F1Z5"
            maxLength={15}
          />
          {!gstinValid ? (
            <span className="mt-1 block text-xs text-[var(--apna-danger,#dc2626)]">
              Invalid GSTIN format.
            </span>
          ) : null}
          {stateMismatch ? (
            <span className="mt-1 block text-xs text-amber-600">
              GSTIN belongs to state {stateMismatch}, but the outlet is set to {values.stateCode}.
            </span>
          ) : null}
        </label>
        <label className="block text-sm font-medium">
          GST state code
          <select
            className={field}
            value={values.stateCode}
            onChange={(event) => setValues({ ...values, stateCode: event.target.value })}
          >
            {Object.entries(GST_STATE_CODES).map(([code, name]) => (
              <option key={code} value={code}>
                {code} · {name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Invoice prefix
          <input
            className={field}
            value={values.invoicePrefix}
            onChange={(event) =>
              setValues({ ...values, invoicePrefix: event.target.value.toUpperCase().slice(0, 8) })
            }
            maxLength={8}
          />
          <span className="mt-1 block text-xs text-[var(--apna-muted,#64748b)]">
            Example: {values.invoicePrefix || "INV"}-2026-0001
          </span>
        </label>
        <label className="block text-sm font-medium">
          Financial year starts
          <select
            className={field}
            value={values.fiscalYearStartMonth}
            onChange={(event) =>
              setValues({ ...values, fiscalYearStartMonth: Number(event.target.value) })
            }
          >
            {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
              <option key={month} value={month}>
                {new Date(2024, month - 1, 1).toLocaleString("en-IN", { month: "long" })}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Timezone
          <input
            className={field}
            value={values.timezone}
            onChange={(event) => setValues({ ...values, timezone: event.target.value })}
            placeholder="Asia/Kolkata"
          />
        </label>
        <label className="flex items-center gap-3 self-end rounded-xl border border-[var(--apna-border,#e2e8f0)] px-3 py-2 text-sm">
          <input
            type="checkbox"
            checked={values.roundOffEnabled}
            onChange={(event) => setValues({ ...values, roundOffEnabled: event.target.checked })}
            className="h-4 w-4"
          />
          Round invoice total to the nearest rupee
        </label>
      </div>

      {error ? (
        <p className="rounded-lg bg-[var(--apna-danger,#dc2626)]/10 p-2 text-sm text-[var(--apna-danger,#dc2626)]">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-700">Settings saved.</p>
      ) : null}

      <button
        type="submit"
        disabled={busy}
        className="rounded-xl bg-[var(--apna-primary,#0f172a)] px-4 py-2 text-sm font-semibold text-[var(--apna-primary-contrast,#fff)] disabled:opacity-40"
      >
        {busy ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
