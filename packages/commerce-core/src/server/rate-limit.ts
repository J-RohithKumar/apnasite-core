import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export interface RateLimitInput {
  bucket: string;
  limit: number;
  windowSeconds: number;
}

export class RateLimitExceededError extends Error {
  readonly code = "RATE_LIMITED";

  constructor(readonly bucket: string) {
    super(`rate limit exceeded for ${bucket}`);
    this.name = "RateLimitExceededError";
  }
}

/**
 * Fixed-window counter in Postgres. Atomic because the upsert takes a row lock.
 * No Redis, no in-memory state, works across every Vercel region.
 */
export async function consumeRateLimit(
  supabase: SupabaseClient,
  input: RateLimitInput,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    p_bucket: input.bucket,
    p_limit: input.limit,
    p_window_seconds: input.windowSeconds,
  });
  if (error) throw error;
  return data === true;
}

export async function enforceRateLimit(
  supabase: SupabaseClient,
  input: RateLimitInput,
): Promise<void> {
  const allowed = await consumeRateLimit(supabase, input);
  if (!allowed) throw new RateLimitExceededError(input.bucket);
}
