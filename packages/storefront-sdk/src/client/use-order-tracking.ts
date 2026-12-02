"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StorefrontTrackingView } from "../shared/types";

export interface UseOrderTrackingOptions {
  supabase: SupabaseClient;
  trackingToken: string;
  pollMs?: number;
  enabled?: boolean;
}

export interface UseOrderTrackingResult {
  order: StorefrontTrackingView | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

function record(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return record(value[0]);
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function mapTracking(value: unknown): StorefrontTrackingView | null {
  const row = record(value);
  if (!row.order_id) return null;

  return {
    orderId: String(row.order_id),
    orderNumber: Number(row.order_number ?? 0),
    status: String(row.status ?? "placed") as StorefrontTrackingView["status"],
    paymentStatus: String(row.payment_status ?? "unpaid") as StorefrontTrackingView["paymentStatus"],
    placedAt: String(row.placed_at ?? ""),
    totalPaise: Number(row.total_paise ?? 0),
    items: Array.isArray(row.items)
      ? row.items.map((entry) => {
          const item = record(entry);
          return {
            name: String(item.name ?? ""),
            quantity: Number(item.quantity ?? 0),
            status: String(item.status ?? "queued") as StorefrontTrackingView["items"][number]["status"],
          };
        })
      : [],
  };
}

export function useOrderTracking({
  supabase,
  trackingToken,
  pollMs = 20_000,
  enabled = true,
}: UseOrderTrackingOptions): UseOrderTrackingResult {
  const [order, setOrder] = useState<StorefrontTrackingView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    if (!enabled || !trackingToken) {
      setLoading(false);
      return;
    }

    try {
      const { data, error: rpcError } = await supabase.rpc("track_order", {
        p_token: trackingToken,
      });

      if (rpcError) throw rpcError;
      setOrder(mapTracking(data));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      setLoading(false);
    }
  }, [enabled, supabase, trackingToken]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!enabled || pollMs <= 0 || !trackingToken) return;
    const timer = window.setInterval(() => void load(), pollMs);
    return () => window.clearInterval(timer);
  }, [enabled, load, pollMs, trackingToken]);

  return { order, loading, error, refresh: load };
}
