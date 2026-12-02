"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  PlaceStorefrontOrderInput,
  StorefrontOrderResult,
} from "../shared/types";

export class StorefrontRateLimitError extends Error {
  readonly code = "STOREFRONT_RATE_LIMIT";

  constructor() {
    super("Too many checkout attempts. Wait a minute and try again.");
    this.name = "StorefrontRateLimitError";
  }
}

export interface UsePlaceOrderOptions {
  /** Enable the Postgres-backed limiter for guest checkout. */
  rateLimit?: {
    limit?: number;
    windowSeconds?: number;
    bucket?: string;
  } | null;
}

export interface UsePlaceOrderResult {
  place: (
    supabase: SupabaseClient,
    input: PlaceStorefrontOrderInput,
  ) => Promise<StorefrontOrderResult>;
  placing: boolean;
  error: Error | null;
  result: StorefrontOrderResult | null;
  reset: () => void;
}

function newRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // Fallback for very old browsers; the database still enforces uniqueness.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function mapResult(value: unknown): StorefrontOrderResult {
  const row = (value ?? {}) as Record<string, unknown>;
  return {
    orderId: String(row.order_id ?? ""),
    orderNumber: Number(row.order_number ?? 0),
    status: String(row.status ?? "placed") as StorefrontOrderResult["status"],
    paymentStatus: String(row.payment_status ?? "unpaid") as StorefrontOrderResult["paymentStatus"],
    totalPaise: Number(row.total_paise ?? 0),
    trackingToken: String(row.tracking_token ?? ""),
    placedAt: String(row.placed_at ?? new Date().toISOString()),
  };
}

export function usePlaceOrder(options: UsePlaceOrderOptions = {}): UsePlaceOrderResult {
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<StorefrontOrderResult | null>(null);

  const place = useCallback(
    async (
      supabase: SupabaseClient,
      input: PlaceStorefrontOrderInput,
    ): Promise<StorefrontOrderResult> => {
      if (input.lines.length === 0) throw new Error("Add at least one item before checking out.");

      setPlacing(true);
      setError(null);

      try {
        const limiter = options.rateLimit;
        if (limiter) {
          const { data: allowed, error: limitError } = await supabase.rpc("consume_rate_limit", {
            p_bucket: limiter.bucket ?? `storefront_order:${input.outletId}`,
            p_limit: limiter.limit ?? 20,
            p_window_seconds: limiter.windowSeconds ?? 60,
          });

          if (limitError) throw limitError;
          if (allowed === false) throw new StorefrontRateLimitError();
        }

        const clientRequestId = input.clientRequestId ?? newRequestId();

        const { data, error: rpcError } = await supabase.rpc("place_customer_order", {
          p_outlet: input.outletId,
          p_lines: input.lines.map((line) => ({
            item_id: line.itemId,
            variant_id: line.variantId ?? null,
            quantity: line.quantity,
            modifier_ids: line.modifierIds ?? [],
            notes: line.notes ?? null,
          })),
          p_client_request: clientRequestId,
          p_customer: input.customer ?? {},
          p_place_of_supply: input.placeOfSupplyState ?? null,
          p_notes: input.notes ?? null,
        });

        if (rpcError) throw rpcError;

        const mapped = mapResult(data);
        setResult(mapped);
        return mapped;
      } catch (cause) {
        const next = cause instanceof Error ? cause : new Error(String(cause));
        setError(next);
        throw next;
      } finally {
        setPlacing(false);
      }
    },
    [options.rateLimit],
  );

  const reset = useCallback(() => {
    setError(null);
    setResult(null);
  }, []);

  return { place, placing, error, result, reset };
}
