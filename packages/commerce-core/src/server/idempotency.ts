import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export type IdempotencyClaim = "new" | "replay" | "conflict" | "in_progress";

export class IdempotencyConflictError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";

  constructor(readonly key: string) {
    super(`idempotency key reused with a different payload: ${key}`);
    this.name = "IdempotencyConflictError";
  }
}

export async function claimIdempotency(
  supabase: SupabaseClient,
  input: { scope: string; key: string; requestHash: string },
): Promise<IdempotencyClaim> {
  const { data, error } = await supabase.rpc("claim_idempotency", {
    p_scope: input.scope,
    p_key: input.key,
    p_request_hash: input.requestHash,
  });
  if (error) throw error;
  return (data ?? "conflict") as IdempotencyClaim;
}

export async function completeIdempotency(
  supabase: SupabaseClient,
  input: { scope: string; key: string; response: unknown },
): Promise<void> {
  const { error } = await supabase.rpc("complete_idempotency", {
    p_scope: input.scope,
    p_key: input.key,
    p_response: input.response,
  });
  if (error) throw error;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(",")}}`;
}

/** Stable SHA-256 of a JSON payload, used to detect key reuse. */
export async function hashRequest(payload: unknown): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(stableStringify(payload)),
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
