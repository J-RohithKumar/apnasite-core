import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PayrollLineView, PayrollRunView } from "../shared/types";
import { nullableNum, nullableText, num, record, text } from "./map";

export function mapPayrollRun(raw: unknown): PayrollRunView {
  const row = record(raw);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    periodStart: text(row.period_start),
    periodEnd: text(row.period_end),
    status: text(row.status) as PayrollRunView["status"],
    totalPaise: num(row.total_paise),
    notes: nullableText(row.notes),
    finalizedAt: nullableText(row.finalized_at),
  };
}

export function mapPayrollLine(raw: unknown): PayrollLineView {
  const row = record(raw);
  const staff = record(row.staff);
  return {
    id: text(row.id),
    runId: text(row.run_id),
    staffId: text(row.staff_id),
    daysPresent: num(row.days_present),
    daysPaid: num(row.days_paid),
    overtimeMinutes: num(row.overtime_minutes),
    basePaise: num(row.base_paise),
    overtimePaise: num(row.overtime_paise),
    deductionsPaise: num(row.deductions_paise),
    netPaise: num(row.net_paise),
    hoursWorked: nullableNum(row.hours_worked) ?? 0,
    staffName: nullableText(staff.display_name),
  };
}

export async function createPayrollRun(
  supabase: SupabaseClient,
  input: { outletId: string; periodStart: string; periodEnd: string },
): Promise<string> {
  const { data, error } = await supabase.rpc("create_payroll_run", {
    p_outlet: input.outletId,
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
  });

  if (error) throw error;
  return String(data);
}

export async function finalizePayrollRun(
  supabase: SupabaseClient,
  runId: string,
): Promise<PayrollRunView> {
  const { data, error } = await supabase.rpc("finalize_payroll_run", { p_run: runId });
  if (error) throw error;
  return mapPayrollRun(data);
}

export async function listPayrollRuns(
  supabase: SupabaseClient,
  outletId: string,
  limit = 24,
): Promise<PayrollRunView[]> {
  const { data, error } = await supabase
    .from("payroll_runs")
    .select("*")
    .eq("outlet_id", outletId)
    .order("period_start", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []).map(mapPayrollRun);
}

export async function getPayrollRun(
  supabase: SupabaseClient,
  runId: string,
): Promise<{ run: PayrollRunView; lines: PayrollLineView[] } | null> {
  const { data, error } = await supabase
    .from("payroll_runs")
    .select("*, payroll_lines(*, staff(display_name))")
    .eq("id", runId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const row = record(data);
  const lines = Array.isArray(row.payroll_lines) ? row.payroll_lines : [];

  return {
    run: mapPayrollRun(row),
    lines: lines
      .map(mapPayrollLine)
      .sort((a, b) => (a.staffName ?? "").localeCompare(b.staffName ?? "")),
  };
}

export interface PayProfileInput {
  outletId: string;
  staffId: string;
  payType: "daily" | "monthly" | "hourly";
  basePaise: number;
  overtimePerHourPaise?: number | null;
  dailyHours?: number;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export async function upsertPayProfile(
  supabase: SupabaseClient,
  input: PayProfileInput,
): Promise<string> {
  const values = {
    outlet_id: input.outletId,
    staff_id: input.staffId,
    pay_type: input.payType,
    base_paise: input.basePaise,
    overtime_per_hour_paise: input.overtimePerHourPaise ?? null,
    daily_hours: input.dailyHours ?? 8,
    effective_from: input.effectiveFrom ?? new Date().toISOString().slice(0, 10),
    effective_to: input.effectiveTo ?? null,
    is_active: true,
  };

  const { data: existing, error: lookupError } = await supabase
    .from("staff_pay_profiles")
    .select("id")
    .eq("staff_id", input.staffId)
    .eq("is_active", true)
    .maybeSingle();

  if (lookupError) throw lookupError;

  if (existing) {
    const { data, error } = await supabase
      .from("staff_pay_profiles")
      .update(values)
      .eq("id", existing.id)
      .select("id")
      .single();

    if (error) throw error;
    return String(record(data).id);
  }

  const { data, error } = await supabase
    .from("staff_pay_profiles")
    .insert(values)
    .select("id")
    .single();

  if (error) throw error;
  return String(record(data).id);
}
