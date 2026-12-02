import type {
  AttendanceSession,
  PayrollLine,
  PayType,
  VendorExpense,
} from "@apnasite-studio/commerce-core/shared";
import type { Geofence } from "./geo";

export interface AttendanceSessionView extends AttendanceSession {
  clockInLat: number | null;
  clockInLng: number | null;
  clockOutLat: number | null;
  clockOutLng: number | null;
  accuracyM: number | null;
  deviceId: string | null;
  notes: string | null;
}

export interface GeofenceView extends Geofence {
  id: string;
  outletId: string;
  isActive: boolean;
}

export interface PayProfileView {
  id: string;
  outletId: string;
  staffId: string;
  payType: PayType;
  basePaise: number;
  overtimePerHourPaise: number | null;
  dailyHours: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
}

export interface PayrollRunView {
  id: string;
  outletId: string;
  periodStart: string;
  periodEnd: string;
  status: "draft" | "finalized";
  totalPaise: number;
  notes: string | null;
  finalizedAt: string | null;
}

export interface PayrollLineView extends PayrollLine {
  staffName: string | null;
  hoursWorked: number;
  overtimePaise: number;
  deductionsPaise: number;
}

export interface VendorExpenseView extends VendorExpense {
  vendorId: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface AddVendorExpenseInput {
  outletId: string;
  vendorName: string;
  category: string;
  amountPaise: number;
  gstPaise?: number;
  vendorId?: string | null;
  invoiceRef?: string | null;
  spentOn?: string;
  paidVia?: "cash" | "upi" | "card" | "bank" | "credit";
  receiptKey?: string | null;
  notes?: string | null;
}
