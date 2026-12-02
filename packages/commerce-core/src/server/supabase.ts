import "server-only";

import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export class MissingEnvError extends Error {
  readonly code = "MISSING_ENV";

  constructor(readonly variable: string) {
    super(`missing required environment variable: ${variable}`);
    this.name = "MissingEnvError";
  }
}

export function requireEnv(name: string, env: Record<string, string | undefined> = process.env): string {
  const value = env[name];
  if (!value) throw new MissingEnvError(name);
  return value;
}

export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

export function supabasePublicEnv(
  env: Record<string, string | undefined> = process.env,
): SupabasePublicEnv {
  return {
    url: requireEnv("NEXT_PUBLIC_SUPABASE_URL", env),
    anonKey: requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", env),
  };
}

export function hasSupabaseEnv(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export async function createOptionalServerSupabase(
  env: Record<string, string | undefined> = process.env,
): Promise<SupabaseClient | null> {
  if (!hasSupabaseEnv(env)) return null;
  return createServerSupabase(env);
}

/**
 * User-scoped client for Server Components, Server Actions and Route Handlers.
 * Reads the Supabase auth cookies and honours RLS.
 */
export async function createServerSupabase(
  env: Record<string, string | undefined> = process.env,
): Promise<SupabaseClient> {
  const { url, anonKey } = supabasePublicEnv(env);
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>,
      ) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies. Middleware refreshes the
          // session; this catch keeps rendering from failing.
        }
      },
    },
  });
}

/**
 * Bypasses RLS. Only for webhook routes, cron jobs and backfills. Never import
 * this from a client component — the `server-only` guard above enforces it.
 */
export function createServiceRoleSupabase(
  env: Record<string, string | undefined> = process.env,
): SupabaseClient {
  const { url } = supabasePublicEnv(env);
  const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY", env);

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "x-apnasite-client": "service-role" },
    },
  });
}

export async function requireUser(supabase: SupabaseClient): Promise<User> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) throw new Error("UNAUTHENTICATED");
  return user;
}
