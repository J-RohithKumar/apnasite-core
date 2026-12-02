import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { AttendanceSessionView } from "../shared/types";
import { bool, nullableNum, nullableText, num, record, text } from "./map";

export function mapAttendanceSession(raw: unknown): AttendanceSessionView {
  const row = record(raw);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    staffId: text(row.staff_id),
    clockInAt: text(row.clock_in_at),
    clockOutAt: nullableText(row.clock_out_at),
    distanceM: nullableNum(row.distance_m),
    status: text(row.status) as AttendanceSessionView["status"],
    source: text(row.source) as AttendanceSessionView["source"],
    clockInLat: nullableNum(row.clock_in_lat),
    clockInLng: nullableNum(row.clock_in_lng),
    clockOutLat: nullableNum(row.clock_out_lat),
    clockOutLng: nullableNum(row.clock_out_lng),
    accuracyM: nullableNum(row.accuracy_m),
    deviceId: nullableText(row.device_id),
    notes: nullableText(row.notes),
  };
}

export interface ClockInInput {
  outletId: string;
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  source?: AttendanceSessionView["source"];
  deviceId?: string;
}

export async function clockIn(
  supabase: SupabaseClient,
  input: ClockInInput,
): Promise<AttendanceSessionView> {
  const { data, error } = await supabase.rpc("clock_in", {
    p_outlet: input.outletId,
    p_lat: input.latitude,
    p_lng: input.longitude,
    p_accuracy_m: input.accuracyM == null ? null : Math.round(input.accuracyM),
    p_source: input.source ?? "mobile",
    p_device_id: input.deviceId ?? null,
  });

  if (error) throw error;
  return mapAttendanceSession(data);
}

export interface ClockOutInput {
  latitude?: number | null;
  longitude?: number | null;
  accuracyM?: number | null;
  source?: AttendanceSessionView["source"];
}

export async function clockOut(
  supabase: SupabaseClient,
  input: ClockOutInput = {},
): Promise<AttendanceSessionView> {
  const { data, error } = await supabase.rpc("clock_out", {
    p_lat: input.latitude ?? null,
    p_lng: input.longitude ?? null,
    p_accuracy_m: input.accuracyM == null ? null : Math.round(input.accuracyM),
    p_source: input.source ?? "mobile",
  });

  if (error) throw error;
  return mapAttendanceSession(data);
}

export async function flagAttendanceSession(
  supabase: SupabaseClient,
  input: { sessionId: string; reason: string },
): Promise<AttendanceSessionView> {
  const { data, error } = await supabase.rpc("flag_attendance_session", {
    p_session: input.sessionId,
    p_reason: input.reason,
  });

  if (error) throw error;
  return mapAttendanceSession(data);
}

export async function getOpenAttendanceSession(
  supabase: SupabaseClient,
): Promise<AttendanceSessionView | null> {
  const { data, error } = await supabase.rpc("my_open_attendance");

  if (error) throw error;
  if (data == null) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? mapAttendanceSession(row) : null;
}

export interface AttendanceListOptions {
  outletId: string;
  staffId?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export async function listAttendance(
  supabase: SupabaseClient,
  options: AttendanceListOptions,
): Promise<Array<AttendanceSessionView & { staffName: string | null }>> {
  let query = supabase
    .from("attendance_sessions")
    .select("*, staff(display_name)")
    .eq("outlet_id", options.outletId)
    .order("clock_in_at", { ascending: false })
    .limit(options.limit ?? 200);

  if (options.staffId) query = query.eq("staff_id", options.staffId);
  if (options.from) query = query.gte("clock_in_at", options.from);
  if (options.to) query = query.lte("clock_in_at", options.to);

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map((raw) => {
    const row = record(raw);
    const staff = record(row.staff);
    return {
      ...mapAttendanceSession(raw),
      staffName: nullableText(staff.display_name),
    };
  });
}

export interface GeofenceView {
  id: string;
  outletId: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  maxAccuracyM: number;
  driftToleranceM: number;
  isActive: boolean;
}

export async function getGeofence(
  supabase: SupabaseClient,
  outletId: string,
): Promise<GeofenceView | null> {
  const { data, error } = await supabase
    .from("outlet_geofences")
    .select("*")
    .eq("outlet_id", outletId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const row = record(data);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    latitude: num(row.latitude),
    longitude: num(row.longitude),
    radiusM: num(row.radius_m),
    maxAccuracyM: num(row.max_accuracy_m),
    driftToleranceM: num(row.drift_tolerance_m),
    isActive: bool(row.is_active),
  };
}

export interface UpsertGeofenceInput {
  outletId: string;
  latitude: number;
  longitude: number;
  radiusM?: number;
  maxAccuracyM?: number;
  driftToleranceM?: number;
}

export async function upsertGeofence(
  supabase: SupabaseClient,
  input: UpsertGeofenceInput,
): Promise<GeofenceView> {
  const { data, error } = await supabase
    .from("outlet_geofences")
    .upsert(
      {
        outlet_id: input.outletId,
        latitude: input.latitude,
        longitude: input.longitude,
        radius_m: input.radiusM ?? 150,
        max_accuracy_m: input.maxAccuracyM ?? 80,
        drift_tolerance_m: input.driftToleranceM ?? 40,
        is_active: true,
      },
      { onConflict: "outlet_id" },
    )
    .select("*")
    .single();

  if (error) throw error;
  const row = record(data);
  return {
    id: text(row.id),
    outletId: text(row.outlet_id),
    latitude: num(row.latitude),
    longitude: num(row.longitude),
    radiusM: num(row.radius_m),
    maxAccuracyM: num(row.max_accuracy_m),
    driftToleranceM: num(row.drift_tolerance_m),
    isActive: bool(row.is_active),
  };
}
