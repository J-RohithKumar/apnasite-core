import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CatalogItem } from "@apnasite-studio/commerce-core/shared";
import {
  STOREFRONT_CATALOG_SELECT,
  mapStorefrontCategory,
  mapStorefrontItem,
  type RawCatalogItem,
  type RawCategory,
  type StorefrontCategory,
} from "../shared/catalog";
import type { StorefrontOutlet } from "../shared/types";

export interface StorefrontCatalog {
  categories: StorefrontCategory[];
  items: CatalogItem[];
}

export interface FetchStorefrontCatalogOptions {
  publishedOnly?: boolean;
}

/** Server-component read. Uses the caller's client so RLS still applies. */
export async function fetchStorefrontCatalog(
  supabase: SupabaseClient,
  outletId: string,
  options: FetchStorefrontCatalogOptions = {},
): Promise<StorefrontCatalog> {
  const publishedOnly = options.publishedOnly ?? true;

  let itemQuery = supabase
    .from("catalog_items")
    .select(STOREFRONT_CATALOG_SELECT)
    .eq("outlet_id", outletId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (publishedOnly) itemQuery = itemQuery.eq("is_published", true);

  const [categoryResult, itemResult] = await Promise.all([
    supabase
      .from("categories")
      .select("id, outlet_id, name, slug, sort_order, is_active")
      .eq("outlet_id", outletId)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    itemQuery,
  ]);

  if (categoryResult.error) throw categoryResult.error;
  if (itemResult.error) throw itemResult.error;

  return {
    categories: ((categoryResult.data ?? []) as unknown as RawCategory[]).map(
      mapStorefrontCategory,
    ),
    items: ((itemResult.data ?? []) as unknown as RawCatalogItem[]).map(mapStorefrontItem),
  };
}

export async function fetchStorefrontOutlet(
  supabase: SupabaseClient,
  slug: string,
): Promise<StorefrontOutlet | null> {
  const { data, error } = await supabase
    .from("outlets")
    .select("id, slug, display_name, gstin, state_code, currency, timezone")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    id: data.id,
    slug: data.slug,
    displayName: data.display_name,
    gstin: data.gstin,
    stateCode: data.state_code,
    currency: data.currency,
    timezone: data.timezone,
  };
}
