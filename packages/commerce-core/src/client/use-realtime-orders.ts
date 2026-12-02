"use client";

import { useEffect } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface UseRealtimeOrdersOptions {
  supabase: SupabaseClient;
  outletId: string;
  onChange: () => void;
  enabled?: boolean;
  /** Use a private channel authorised by realtime.messages RLS. */
  privateChannel?: boolean;
}

/**
 * Subscribes to the outlet's KDS channel. Postgres Changes respect RLS, so a
 * cashier only receives rows they can already select.
 */
export function useRealtimeOrders({
  supabase,
  outletId,
  onChange,
  enabled = true,
  privateChannel = true,
}: UseRealtimeOrdersOptions): void {
  useEffect(() => {
    if (!enabled) return;

    const channel = supabase
      .channel(`outlet:${outletId}:kds`, {
        config: privateChannel ? { private: true } : {},
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `outlet_id=eq.${outletId}` },
        () => onChange(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "order_items",
          filter: `outlet_id=eq.${outletId}`,
        },
        () => onChange(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, onChange, outletId, privateChannel, supabase]);
}
