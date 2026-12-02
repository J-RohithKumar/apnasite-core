"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CatalogItem,
  CatalogVariant,
  Category,
  Modifier,
  ModifierGroup,
} from "../shared/types";
import { mediaUrlFromBase } from "../shared/media";

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

interface RawModifier {
  id: string;
  group_id: string;
  name: string;
  price_delta_paise: number;
  is_active: boolean;
}

interface RawModifierGroup {
  id: string;
  outlet_id: string;
  name: string;
  min_select: number;
  max_select: number;
  is_required: boolean;
  modifiers?: RawModifier[];
}

interface RawVariant {
  id: string;
  item_id: string;
  name: string;
  sku: string | null;
  price_paise: number | null;
  is_default: boolean;
  is_active: boolean;
}

interface RawItem {
  id: string;
  outlet_id: string;
  category_id: string;
  kind: string;
  name: string;
  slug: string;
  description: string | null;
  hsn_sac_code: string;
  tax_rate_id: string;
  price_includes_tax: boolean;
  base_price_paise: number;
  image_key: string | null;
  metadata: Record<string, unknown> | null;
  is_published: boolean;
  is_active: boolean;
  sort_order: number;
  tax_rates?: { rate_bps: number; cess_bps: number } | null;
  catalog_variants?: RawVariant[];
  catalog_item_modifier_groups?: Array<{ modifier_groups?: RawModifierGroup | null }>;
}

export interface UseCatalogOptions {
  supabase: SupabaseClient;
  outletId: string;
  publishedOnly?: boolean;
  mediaBaseUrl?: string;
}

export interface UseCatalogResult {
  categories: Category[];
  items: CatalogItem[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export function useCatalog({
  supabase,
  outletId,
  publishedOnly = false,
  mediaBaseUrl = process.env.NEXT_PUBLIC_R2_PUBLIC_URL,
}: UseCatalogOptions): UseCatalogResult {
  const [categories, setCategories] = useState<Category[]>([]);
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
        .select(
          `id, outlet_id, category_id, kind, name, slug, description, hsn_sac_code, tax_rate_id,
           price_includes_tax, base_price_paise, image_key, metadata, is_published, is_active, sort_order,
           tax_rates ( rate_bps, cess_bps ),
           catalog_variants ( id, item_id, name, sku, price_paise, is_default, is_active ),
           catalog_item_modifier_groups ( modifier_groups ( id, outlet_id, name, min_select, max_select, is_required,
             modifiers ( id, group_id, name, price_delta_paise, is_active ) ) )`,
        )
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

      setCategories(
        (categoryResult.data ?? []).map((row) => ({
          id: row.id,
          outletId: row.outlet_id,
          name: row.name,
          slug: row.slug,
          sortOrder: row.sort_order,
          isActive: row.is_active,
        })),
      );

      setItems(
        ((itemResult.data ?? []) as unknown as RawItem[]).map((row) => {
          const groups = asArray<{ modifier_groups?: RawModifierGroup | null }>(
            row.catalog_item_modifier_groups,
          )
            .map((join) => join.modifier_groups)
            .filter((group): group is RawModifierGroup => Boolean(group))
            .map<ModifierGroup>((group) => ({
              id: group.id,
              outletId: group.outlet_id,
              name: group.name,
              minSelect: group.min_select,
              maxSelect: group.max_select,
              isRequired: group.is_required,
              modifiers: asArray<RawModifier>(group.modifiers)
                .filter((modifier) => modifier.is_active)
                .map<Modifier>((modifier) => ({
                  id: modifier.id,
                  groupId: modifier.group_id,
                  name: modifier.name,
                  priceDeltaPaise: modifier.price_delta_paise,
                  isActive: modifier.is_active,
                })),
            }));

          return {
            id: row.id,
            outletId: row.outlet_id,
            categoryId: row.category_id,
            kind: row.kind === "goods" ? "goods" : "service",
            name: row.name,
            slug: row.slug,
            description: row.description,
            hsnSacCode: row.hsn_sac_code,
            taxRateId: row.tax_rate_id,
            taxRateBps: toNumber(row.tax_rates?.rate_bps),
            cessBps: toNumber(row.tax_rates?.cess_bps),
            priceIncludesTax: row.price_includes_tax,
            basePricePaise: row.base_price_paise,
            imageKey: row.image_key,
            metadata: row.metadata ?? {},
            isPublished: row.is_published,
            isActive: row.is_active,
            sortOrder: row.sort_order,
            variants: asArray<RawVariant>(row.catalog_variants)
              .filter((variant) => variant.is_active)
              .map<CatalogVariant>((variant) => ({
                id: variant.id,
                itemId: variant.item_id,
                name: variant.name,
                sku: variant.sku,
                pricePaise: variant.price_paise,
                isDefault: variant.is_default,
                isActive: variant.is_active,
              })),
            modifierGroups: groups,
          };
        }),
      );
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
