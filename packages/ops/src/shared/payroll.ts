import type { PayType } from "@apnasite-studio/commerce-core/shared";

export interface PayrollInput {
  payType: PayType;
  basePaise: number;
  overtimePerHourPaise: number | null;
  dailyHours: number;
  daysPresent: number;
  hoursWorked: number;
  deductionsPaise?: number;
}

export interface PayrollComputation {
  daysPaid: number;
  overtimeMinutes: number;
  basePaise: number;
  overtimePaise: number;
  deductionsPaise: number;
  netPaise: number;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Mirror of the calculation inside public.create_payroll_run(). */
export function computePayrollLine(input: PayrollInput): PayrollComputation {
  const daysPresent = Math.max(0, input.daysPresent);
  const hoursWorked = round2(Math.max(0, input.hoursWorked));
  const deductionsPaise = Math.max(0, Math.round(input.deductionsPaise ?? 0));

  let overtimeMinutes = 0;
  let overtimePaise = 0;

  if (input.overtimePerHourPaise != null) {
    overtimeMinutes = Math.max(
      0,
      Math.round((hoursWorked - input.dailyHours * daysPresent) * 60),
    );
    overtimePaise = Math.round((input.overtimePerHourPaise * overtimeMinutes) / 60);
  }

  const basePaise =
    input.payType === "daily"
      ? Math.round(input.basePaise * daysPresent)
      : input.payType === "hourly"
        ? Math.round(input.basePaise * hoursWorked)
        : input.basePaise;

  return {
    daysPaid: daysPresent,
    overtimeMinutes,
    basePaise,
    overtimePaise,
    deductionsPaise,
    netPaise: basePaise + overtimePaise - deductionsPaise,
  };
}

export function sumPayrollNet(lines: ReadonlyArray<{ netPaise: number }>): number {
  return lines.reduce((total, line) => total + line.netPaise, 0);
}
