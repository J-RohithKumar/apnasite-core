"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DeliveryStatus } from "@apnasite-studio/commerce-core/shared";

export interface DeliveryTrackingView {
  orderNumber: number;
  orderStatus: string;
  paymentStatus: string;
  deliveryStatus: DeliveryStatus | null;
  provider: string | null;
  riderName: string | null;
  riderPhone: string | null;
  trackingUrl: string | null;
  etaMinutes: number | null;
  assignedAt: string | null;
  deliveredAt: string | null;
}

export interface UseDeliveryTrackingOptions {
  supabase: SupabaseClient;
  token: string;
  pollMs?: number;
  enabled?: boolean;
}

function record(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return record(value[0]);
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | null {
  return value == null ? null : String(value);
}

function num(value: unknown): number | null {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function useDeliveryTracking({
  supabase,
  token,
  pollMs = 30_000,
  enabled = true,
}: UseDeliveryTrackingOptions) {
  const [data, setData] = useState<DeliveryTrackingView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    if (!enabled || !token) {
      setLoading(false);
      return;
    }
    try {
      const { data: raw, error: rpcError } = await supabase.rpc("track_delivery", {
        p_token: token,
      });

      if (rpcError) throw rpcError;
      const row = record(raw);

      if (Object.keys(row).length === 0) {
        setData(null);
        return;
      }

      setData({
        orderNumber: num(row.order_number) ?? 0,
        orderStatus: String(row.order_status ?? ""),
        paymentStatus: String(row.payment_status ?? ""),
        deliveryStatus: (str(row.delivery_status) as DeliveryStatus | null) ?? null,
        provider: str(row.provider),
        riderName: str(row.rider_name),
        riderPhone: str(row.rider_phone),
        trackingUrl: str(row.tracking_url),
        etaMinutes: num(row.eta_minutes),
        assignedAt: str(row.assigned_at),
        deliveredAt: str(row.delivered_at),
      });
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      setLoading(false);
    }
  }, [enabled, supabase, token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!enabled || pollMs <= 0) return;
    const timer = window.setInterval(() => void load(), pollMs);
    return () => window.clearInterval(timer);
  }, [enabled, load, pollMs]);

  return { data, loading, error, refresh: load };
}
