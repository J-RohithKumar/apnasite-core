import type {
  CatalogItem,
  CatalogVariant,
  Category,
  Modifier,
  ModifierGroup,
} from "@apnasite-studio/commerce-core/shared";

/** PostgREST select string for a storefront-safe catalog read. */
export const STOREFRONT_CATALOG_SELECT = `id, outlet_id, category_id, kind, name, slug, description,
  hsn_sac_code, tax_rate_id, price_includes_tax, base_price_paise, image_key,
  metadata, is_published, is_active, sort_order,
  tax_rates ( rate_bps, cess_bps ),
  catalog_variants ( id, item_id, name, sku, price_paise, is_default, is_active ),
  catalog_item_modifier_groups ( modifier_groups ( id, outlet_id, name, min_select, max_select, is_required,
    modifiers ( id, group_id, name, price_delta_paise, is_active ) ) )`;

export interface StorefrontCategory extends Category {}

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

export interface RawCatalogItem {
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

export interface RawCategory {
  id: string;
  outlet_id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function mapStorefrontCategory(row: RawCategory): StorefrontCategory {
  return {
    id: row.id,
    outletId: row.outlet_id,
    name: row.name,
    slug: row.slug,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  };
}

export function mapStorefrontItem(row: RawCatalogItem): CatalogItem {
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
}
