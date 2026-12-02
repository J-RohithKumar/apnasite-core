"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Geofence } from "../shared/geo";
import { evaluateGeofence } from "../shared/geo";
import {
  clockIn,
  clockOut,
  getMyOpenSession,
  type ClientAttendanceSession,
} from "./attendance-actions";

export interface AttendanceClockProps {
  supabase: SupabaseClient;
  outletId: string;
  /** The outlet's geofence. Omit to allow clocking in without a location. */
  geofence?: Geofence | null;
  deviceId?: string;
  onChanged?: (session: ClientAttendanceSession | null) => void;
  className?: string;
}

interface BrowserFix {
  latitude: number;
  longitude: number;
  accuracyM: number;
}

function getPosition(): Promise<BrowserFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("This device does not support location access."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyM: position.coords.accuracy,
        });
      },
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Enable it in the browser settings."
            : "Could not read your location. Try again outdoors.";
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

function formatDuration(fromIso: string, now: number): string {
  const from = new Date(fromIso).getTime();
  if (!Number.isFinite(from)) return "—";
  const minutes = Math.max(0, Math.floor((now - from) / 60_000));
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function AttendanceClock({
  supabase,
  outletId,
  geofence,
  deviceId,
  onChanged,
  className = "",
}: AttendanceClockProps) {
  const [session, setSession] = useState<ClientAttendanceSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const open = await getMyOpenSession(supabase);
      setSession(open);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [session]);

  const handleClockIn = async () => {
    setBusy(true);
    setError(null);
    try {
      let fix: BrowserFix | null = null;

      if (geofence) {
        fix = await getPosition();
        const check = evaluateGeofence(
          { latitude: fix.latitude, longitude: fix.longitude, accuracyM: fix.accuracyM },
          geofence,
        );
        if (!check.ok) throw new Error(check.message);
      }

      const created = await clockIn(supabase, {
        outletId,
        latitude: fix?.latitude ?? 0,
        longitude: fix?.longitude ?? 0,
        accuracyM: fix?.accuracyM ?? null,
        source: "pos",
        deviceId,
      });

      setSession(created);
      setNow(Date.now());
      onChanged?.(created);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async () => {
    setBusy(true);
    setError(null);
    try {
      let fix: BrowserFix | null = null;
      if (geofence) {
        try {
          fix = await getPosition();
        } catch {
          // Clocking out must never be blocked by a bad GPS fix.
        }
      }

      await clockOut(supabase, {
        latitude: fix?.latitude ?? null,
        longitude: fix?.longitude ?? null,
        accuracyM: fix?.accuracyM ?? null,
      });

      setSession(null);
      onChanged?.(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={`rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)] p-5 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
            Attendance
          </p>
          <p className="mt-1 text-lg font-semibold text-[var(--apna-text,#0f172a)]">
            {loading ? "Checking…" : session ? "On shift" : "Not clocked in"}
          </p>
        </div>
        {session ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            {formatDuration(session.clockInAt, now)}
          </span>
        ) : null}
      </div>

      {session ? (
        <p className="mt-2 text-xs text-[var(--apna-muted,#64748b)]">
          Clocked in at {new Date(session.clockInAt).toLocaleTimeString("en-IN")}
        </p>
      ) : (
        <p className="mt-2 text-xs text-[var(--apna-muted,#64748b)]">
          {geofence
            ? `You must be within ${geofence.radiusM} m of the outlet to clock in.`
            : "Location checks are disabled for this outlet."}
        </p>
      )}

      {error ? (
        <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        disabled={loading || busy}
        onClick={() => void (session ? handleClockOut() : handleClockIn())}
        className={`mt-4 w-full rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${
          session
            ? "border border-[var(--apna-border,#e2e8f0)] bg-transparent"
            : "bg-[var(--apna-primary,#0f172a)] text-[var(--apna-primary-contrast,#fff)]"
        }`}
      >
        {busy ? "Working…" : session ? "Clock out" : "Clock in"}
      </button>
    </section>
  );
}
