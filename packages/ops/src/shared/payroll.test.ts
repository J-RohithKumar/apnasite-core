import { describe, expect, it } from "vitest";
import { computePayrollLine, sumPayrollNet } from "./payroll";

describe("computePayrollLine", () => {
  it("pays a monthly salary once, regardless of days present", () => {
    expect(
      computePayrollLine({
        payType: "monthly",
        basePaise: 3000000,
        overtimePerHourPaise: 20000,
        dailyHours: 8,
        daysPresent: 26,
        hoursWorked: 208,
        deductionsPaise: 5000,
      }),
    ).toEqual({
      daysPaid: 26,
      overtimeMinutes: 0,
      basePaise: 3000000,
      overtimePaise: 0,
      deductionsPaise: 5000,
      netPaise: 2995000,
    });
  });

  it("multiplies a daily rate by days present", () => {
    expect(
      computePayrollLine({
        payType: "daily",
        basePaise: 100000,
        overtimePerHourPaise: 25000,
        dailyHours: 8,
        daysPresent: 26,
        hoursWorked: 208,
      }),
    ).toMatchObject({
      daysPaid: 26,
      basePaise: 2600000,
      overtimeMinutes: 0,
      overtimePaise: 0,
      netPaise: 2600000,
    });
  });

  it("multiplies an hourly rate and pays overtime per minute", () => {
    expect(
      computePayrollLine({
        payType: "hourly",
        basePaise: 15000,
        overtimePerHourPaise: 20000,
        dailyHours: 8,
        daysPresent: 1,
        hoursWorked: 10.5,
      }),
    ).toEqual({
      daysPaid: 1,
      overtimeMinutes: 150,
      basePaise: 157500,
      overtimePaise: 50000,
      deductionsPaise: 0,
      netPaise: 207500,
    });
  });

  it("ignores overtime when no overtime rate is configured", () => {
    const line = computePayrollLine({
      payType: "hourly",
      basePaise: 10000,
      overtimePerHourPaise: null,
      dailyHours: 8,
      daysPresent: 1,
      hoursWorked: 10,
    });

    expect(line.overtimeMinutes).toBe(0);
    expect(line.overtimePaise).toBe(0);
    expect(line.netPaise).toBe(100000);
  });

  it("clamps negative inputs to zero", () => {
    expect(
      computePayrollLine({
        payType: "daily",
        basePaise: 100000,
        overtimePerHourPaise: 20000,
        dailyHours: 8,
        daysPresent: -3,
        hoursWorked: -5,
        deductionsPaise: -100,
      }),
    ).toEqual({
      daysPaid: 0,
      overtimeMinutes: 0,
      basePaise: 0,
      overtimePaise: 0,
      deductionsPaise: 0,
      netPaise: 0,
    });
  });

  it("rounds overtime minutes from rounded hours", () => {
    const line = computePayrollLine({
      payType: "hourly",
      basePaise: 12000,
      overtimePerHourPaise: 18000,
      dailyHours: 8,
      daysPresent: 1,
      hoursWorked: 8.333,
    });

    // hours are rounded to two decimals -> 8.33, overtime 0.33h -> 20 minutes.
    expect(line.overtimeMinutes).toBe(20);
    expect(line.overtimePaise).toBe(6000);
  });
});

describe("sumPayrollNet", () => {
  it("sums net pay across lines", () => {
    expect(sumPayrollNet([{ netPaise: 100 }, { netPaise: -20 }, { netPaise: 0 }])).toBe(80);
    expect(sumPayrollNet([])).toBe(0);
  });
});
