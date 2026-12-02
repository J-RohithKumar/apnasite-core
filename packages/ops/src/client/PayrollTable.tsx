"use client";

import { useMemo } from "react";
import { formatPaise } from "@apnasite-studio/commerce-core/shared";
import type { PayrollLineView, PayrollRunView } from "../shared/types";

export interface PayrollTableProps {
  run: PayrollRunView;
  lines: readonly PayrollLineView[];
  onFinalize?: () => void;
  finalizing?: boolean;
  className?: string;
}

function hoursLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

export function PayrollTable({
  run,
  lines,
  onFinalize,
  finalizing = false,
  className = "",
}: PayrollTableProps) {
  const totals = useMemo(
    () =>
      lines.reduce(
        (acc, line) => ({
          base: acc.base + line.basePaise,
          overtime: acc.overtime + line.overtimePaise,
          deductions: acc.deductions + line.deductionsPaise,
          net: acc.net + line.netPaise,
        }),
        { base: 0, overtime: 0, deductions: 0, net: 0 },
      ),
    [lines],
  );

  return (
    <section
      className={`rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)] ${className}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--apna-border,#e2e8f0)] p-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--apna-text,#0f172a)]">
            Payroll {run.periodStart} → {run.periodEnd}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--apna-muted,#64748b)]">
            {run.status === "finalized"
              ? `Finalized${run.finalizedAt ? ` on ${new Date(run.finalizedAt).toLocaleDateString("en-IN")}` : ""}`
              : "Draft — not yet paid"}
          </p>
        </div>

        {run.status === "draft" && onFinalize ? (
          <button
            type="button"
            onClick={onFinalize}
            disabled={finalizing || lines.length === 0}
            className="rounded-xl bg-[var(--apna-primary,#0f172a)] px-4 py-2 text-sm font-semibold text-[var(--apna-primary-contrast,#fff)] disabled:opacity-50"
          >
            {finalizing ? "Finalizing…" : "Finalize payroll"}
          </button>
        ) : (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {run.status}
          </span>
        )}
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
              <th className="px-4 py-2 font-semibold">Staff</th>
              <th className="px-4 py-2 text-right font-semibold">Days</th>
              <th className="px-4 py-2 text-right font-semibold">Hours</th>
              <th className="px-4 py-2 text-right font-semibold">Overtime</th>
              <th className="px-4 py-2 text-right font-semibold">Base</th>
              <th className="px-4 py-2 text-right font-semibold">Deductions</th>
              <th className="px-4 py-2 text-right font-semibold">Net</th>
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-[var(--apna-muted,#64748b)]">
                  No attendance in this period.
                </td>
              </tr>
            ) : (
              lines.map((line) => (
                <tr
                  key={line.id}
                  className="border-t border-[var(--apna-border,#e2e8f0)] text-[var(--apna-text,#0f172a)]"
                >
                  <td className="px-4 py-2 font-medium">{line.staffName ?? line.staffId.slice(0, 8)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{line.daysPaid}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{line.hoursWorked.toFixed(1)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {line.overtimeMinutes > 0 ? hoursLabel(line.overtimeMinutes) : "—"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatPaise(line.basePaise)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {line.deductionsPaise > 0 ? `− ${formatPaise(line.deductionsPaise)}` : "—"}
                  </td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">
                    {formatPaise(line.netPaise)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-[var(--apna-border,#e2e8f0)] bg-slate-50 font-semibold">
              <td className="px-4 py-2">Total</td>
              <td colSpan={3} />
              <td className="px-4 py-2 text-right tabular-nums">{formatPaise(totals.base)}</td>
              <td className="px-4 py-2 text-right tabular-nums">
                {totals.deductions > 0 ? `− ${formatPaise(totals.deductions)}` : "—"}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{formatPaise(totals.net)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
