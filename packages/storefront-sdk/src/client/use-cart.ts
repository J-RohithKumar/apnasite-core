"use client";

/**
 * The cart reducer is shared with the POS: same tax preview, same line keys,
 * same `toOrderLines()` shape the checkout RPC expects.
 */
export {
  useCart,
  type UseCartOptions,
  type UseCartResult,
} from "@apnasite-studio/commerce-core/client";
