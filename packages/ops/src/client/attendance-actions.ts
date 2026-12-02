"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

export type AttendanceSource = "pos" | "mobile" | "manual";

export interface ClientAttendanceSession {
  id: string;
  clockInAt: string;
  clockOutAt: string | null;
  status: string;
}

function mapSession(value: unknown): ClientAttendanceSession | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (typeof row !== "object" || row === null) return null;
  const record = row as Record<string, unknown>;
  if (record.id == null) return null;
  return {
    id: String(record.id),
    clockInAt: String(record.clock_in_at ?? ""),
    clockOutAt: record.clock_out_at == null ? null : String(record.clock_out_at),
    status: String(record.status ?? "open"),
  };
}

export async function getMyOpenSession(
  supabase: SupabaseClient,
): Promise<ClientAttendanceSession | null> {
  const { data, error } = await supabase.rpc("my_open_attendance");
  if (error) throw error;
  return mapSession(data);
}

export interface ClientClockInInput {
  outletId: string;
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  source?: AttendanceSource;
  deviceId?: string;
}

export async function clockIn(
  supabase: SupabaseClient,
  input: ClientClockInInput,
): Promise<ClientAttendanceSession> {
  const { data, error } = await supabase.rpc("clock_in", {
    p_outlet: input.outletId,
    p_lat: input.latitude,
    p_lng: input.longitude,
    p_accuracy_m: input.accuracyM == null ? null : Math.round(input.accuracyM),
    p_source: input.source ?? "mobile",
    p_device_id: input.deviceId ?? null,
  });

  if (error) throw error;
  const session = mapSession(data);
  if (!session) throw new Error("clock_in returned no session");
  return session;
}

export async function clockOut(
  supabase: SupabaseClient,
  input: { latitude?: number | null; longitude?: number | null; accuracyM?: number | null } = {},
): Promise<ClientAttendanceSession> {
  const { data, error } = await supabase.rpc("clock_out", {
    p_lat: input.latitude ?? null,
    p_lng: input.longitude ?? null,
    p_accuracy_m: input.accuracyM == null ? null : Math.round(input.accuracyM),
    p_source: "mobile",
  });

  if (error) throw error;
  const session = mapSession(data);
  if (!session) throw new Error("clock_out returned no session");
  return session;
}
