import "server-only";

import { DeliveryProviderError } from "./env";

export interface RequestJsonOptions {
  provider: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function requestJson<T>(url: string, options: RequestJsonOptions): Promise<T> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const response = await fetchImpl(url, {
    method: options.method ?? "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
  });

  const text = await response.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }

  if (!response.ok) {
    throw new DeliveryProviderError(
      options.provider,
      `HTTP ${response.status}`,
      response.status,
      parsed,
    );
  }

  return parsed as T;
}

export function atPath(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const segment of path.split(".")) {
    if (current == null) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      current = Number.isInteger(index) ? current[index] : undefined;
      continue;
    }
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function pickString(source: unknown, paths: readonly string[]): string | null {
  for (const path of paths) {
    const value = atPath(source, path);
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

export function pickNumber(source: unknown, paths: readonly string[]): number | null {
  for (const path of paths) {
    const value = atPath(source, path);
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const cleaned = value.replace(/[₹,\s]/g, "");
      if (cleaned === "") continue;
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export function pickBoolean(source: unknown, paths: readonly string[]): boolean | null {
  for (const path of paths) {
    const value = atPath(source, path);
    if (typeof value === "boolean") return value;
    if (value === "true" || value === "yes" || value === 1) return true;
    if (value === "false" || value === "no" || value === 0) return false;
  }
  return null;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
