import { describe, expect, it } from "vitest";
import { mapStorefrontItem, type RawCatalogItem } from "./catalog";

const RAW: RawCatalogItem = {
  id: "item-1",
  outlet_id: "outlet-1",
  category_id: "cat-1",
  kind: "service",
  name: "Paneer Tikka",
  slug: "paneer-tikka",
  description: "Charred cottage cheese",
  hsn_sac_code: "996331",
  tax_rate_id: "tax-5",
  price_includes_tax: true,
  base_price_paise: 34500,
  image_key: "https://images.example.com/paneer.jpg",
  metadata: { veg: true, spice: 2, tag: "Bestseller" },
  is_published: true,
  is_active: true,
  sort_order: 10,
  tax_rates: { rate_bps: 500, cess_bps: 0 },
  catalog_variants: [
    {
      id: "variant-1",
      item_id: "item-1",
      name: "Regular",
      sku: "PT-REG",
      price_paise: 34500,
      is_default: true,
      is_active: true,
    },
    {
      id: "variant-2",
      item_id: "item-1",
      name: "Large",
      sku: "PT-LRG",
      price_paise: 49500,
      is_default: false,
      is_active: false,
    },
  ],
  catalog_item_modifier_groups: [
    {
      modifier_groups: {
        id: "group-1",
        outlet_id: "outlet-1",
        name: "Spice level",
        min_select: 1,
        max_select: 1,
        is_required: true,
        modifiers: [
          {
            id: "mod-1",
            group_id: "group-1",
            name: "Mild",
            price_delta_paise: 0,
            is_active: true,
          },
          {
            id: "mod-2",
            group_id: "group-1",
            name: "Hot",
            price_delta_paise: 1000,
            is_active: false,
          },
        ],
      },
    },
  ],
};

describe("mapStorefrontItem", () => {
  it("maps snake_case rows into the shared catalog shape", () => {
    expect(mapStorefrontItem(RAW)).toMatchObject({
      id: "item-1",
      outletId: "outlet-1",
      categoryId: "cat-1",
      kind: "service",
      taxRateBps: 500,
      cessBps: 0,
      priceIncludesTax: true,
      basePricePaise: 34500,
      imageKey: "https://images.example.com/paneer.jpg",
      metadata: { veg: true, spice: 2, tag: "Bestseller" },
    });
  });

  it("drops inactive variants and modifiers", () => {
    const item = mapStorefrontItem(RAW);

    expect(item.variants.map((variant) => variant.id)).toEqual(["variant-1"]);
    expect(item.modifierGroups[0]?.modifiers.map((modifier) => modifier.id)).toEqual(["mod-1"]);
  });

  it("defaults missing metadata to an empty object", () => {
    expect(mapStorefrontItem({ ...RAW, metadata: null }).metadata).toEqual({});
  });
});
