"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let cache: { url: string; anonKey: string; client: SupabaseClient } | null = null;

export function createBrowserSupabase(url: string, anonKey: string): SupabaseClient {
  if (cache && cache.url === url && cache.anonKey === anonKey) return cache.client;
  const client = createBrowserClient(url, anonKey);
  cache = { url, anonKey, client };
  return client;
}

export function hasBrowserSupabaseEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export function optionalBrowserSupabaseFromEnv(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createBrowserSupabase(url, anonKey);
}

export function browserSupabaseFromEnv(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required");
  }
  return createBrowserSupabase(url, anonKey);
}
