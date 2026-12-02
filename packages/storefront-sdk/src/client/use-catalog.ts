"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CatalogItem } from "@apnasite-studio/commerce-core/shared";
import { mediaUrlFromBase } from "@apnasite-studio/commerce-core/shared";
import {
  STOREFRONT_CATALOG_SELECT,
  mapStorefrontCategory,
  mapStorefrontItem,
  type RawCatalogItem,
  type RawCategory,
  type StorefrontCategory,
} from "../shared/catalog";

export interface UseStorefrontCatalogOptions {
  supabase: SupabaseClient;
  outletId: string;
  /** Defaults to the public R2 media domain. */
  mediaBaseUrl?: string;
  /** Storefronts should always leave this true. */
  publishedOnly?: boolean;
}

export interface UseStorefrontCatalogResult {
  categories: StorefrontCategory[];
  items: CatalogItem[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export function useCatalog({
  supabase,
  outletId,
  mediaBaseUrl = process.env.NEXT_PUBLIC_R2_PUBLIC_URL,
  publishedOnly = true,
}: UseStorefrontCatalogOptions): UseStorefrontCatalogResult {
  const [categories, setCategories] = useState<StorefrontCategory[]>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    if (!outletId) {
      setCategories([]);
      setItems([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);

    try {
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

      setCategories(((categoryResult.data ?? []) as unknown as RawCategory[]).map(mapStorefrontCategory));
      setItems(((itemResult.data ?? []) as unknown as RawCatalogItem[]).map(mapStorefrontItem));
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      setLoading(false);
    }
  }, [outletId, publishedOnly, supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  return { categories, items, loading, error, refresh: load };
}

export function itemImageUrl(item: CatalogItem, mediaBaseUrl?: string): string | null {
  return mediaUrlFromBase(mediaBaseUrl, item.imageKey);
}

export function useCatalogIndex(items: readonly CatalogItem[]) {
  return useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    return {
      byId,
      byCategory: (categoryId: string) => items.filter((item) => item.categoryId === categoryId),
      search: (term: string) => {
        const needle = term.trim().toLowerCase();
        if (!needle) return items;
        return items.filter(
          (item) =>
            item.name.toLowerCase().includes(needle) ||
            item.description?.toLowerCase().includes(needle),
        );
      },
    };
  }, [items]);
}
