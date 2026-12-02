"use client";

import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { splitLineTax } from "../shared/gst";
import type { CartLine, CatalogItem, CreateOrderLineInput } from "../shared/types";

interface CartState {
  lines: CartLine[];
}

type CartAction =
  | { type: "hydrate"; lines: CartLine[] }
  | { type: "add"; line: CartLine }
  | { type: "quantity"; key: string; quantity: number }
  | { type: "remove"; key: string }
  | { type: "clear" };

function reducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case "hydrate":
      return { lines: action.lines };
    case "add": {
      const existing = state.lines.find((line) => line.key === action.line.key);
      if (!existing) return { lines: [...state.lines, action.line] };
      return {
        lines: state.lines.map((line) =>
          line.key === action.line.key
            ? { ...line, quantity: line.quantity + action.line.quantity }
            : line,
        ),
      };
    }
    case "quantity":
      return {
        lines: state.lines
          .map((line) =>
            line.key === action.key ? { ...line, quantity: action.quantity } : line,
          )
          .filter((line) => line.quantity > 0),
      };
    case "remove":
      return { lines: state.lines.filter((line) => line.key !== action.key) };
    case "clear":
      return { lines: [] };
    default:
      return state;
  }
}

export interface UseCartOptions {
  outletId: string;
  /** Disable persistence for kiosk mode or tests. */
  persist?: boolean;
}

export interface UseCartResult {
  lines: CartLine[];
  count: number;
  /** Sum of taxable values. `subtotalPaise + taxPaise === totalPaise`. */
  subtotalPaise: number;
  taxablePaise: number;
  taxPaise: number;
  /** What the customer actually pays, including tax and round-off-free totals. */
  totalPaise: number;
  addItem: (
    item: CatalogItem,
    options?: { variantId?: string | null; modifierIds?: string[]; quantity?: number; notes?: string },
  ) => void;
  setQuantity: (key: string, quantity: number) => void;
  removeLine: (key: string) => void;
  clear: () => void;
  toOrderLines: () => CreateOrderLineInput[];
}

const VERSION = 1;

function storageKey(outletId: string): string {
  return `apnasite:cart:v${VERSION}:${outletId}`;
}

export function useCart({ outletId, persist = true }: UseCartOptions): UseCartResult {
  const [state, dispatch] = useReducer(reducer, { lines: [] });
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    if (!persist) {
      setHydrated(true);
      return;
    }
    try {
      const raw = window.localStorage.getItem(storageKey(outletId));
      if (raw) {
        const parsed = JSON.parse(raw) as { lines?: CartLine[] };
        if (Array.isArray(parsed.lines)) dispatch({ type: "hydrate", lines: parsed.lines });
      }
    } catch {
      // Corrupt cart is not worth crashing a sale over.
      window.localStorage.removeItem(storageKey(outletId));
    }
    setHydrated(true);
  }, [outletId, persist]);

  useEffect(() => {
    if (!persist || !hydrated) return;
    try {
      window.localStorage.setItem(storageKey(outletId), JSON.stringify({ lines: state.lines }));
    } catch {
      // Storage full / private mode: keep the in-memory cart.
    }
  }, [hydrated, outletId, persist, state.lines]);

  const addItem = useCallback<UseCartResult["addItem"]>(
    (item, options = {}) => {
      const variantId = options.variantId ?? null;
      const modifierIds = [...(options.modifierIds ?? [])].sort();
      const variant = variantId ? item.variants.find((entry) => entry.id === variantId) : undefined;

      const allModifiers = item.modifierGroups.flatMap((group) => group.modifiers);
      const modifiers = modifierIds
        .map((id) => allModifiers.find((modifier) => modifier.id === id))
        .filter((modifier): modifier is NonNullable<typeof modifier> => Boolean(modifier));

      const modifierTotal = modifiers.reduce((sum, modifier) => sum + modifier.priceDeltaPaise, 0);
      const unitPricePaise = (variant?.pricePaise ?? item.basePricePaise) + modifierTotal;

      const line: CartLine = {
        key: `${item.id}:${variantId ?? "base"}:${modifierIds.join(",")}`,
        itemId: item.id,
        variantId,
        quantity: Math.max(1, Math.trunc(options.quantity ?? 1)),
        modifierIds,
        name: item.name,
        variantName: variant?.name ?? null,
        unitPricePaise,
        modifiers: modifiers.map((modifier) => ({
          id: modifier.id,
          name: modifier.name,
          priceDeltaPaise: modifier.priceDeltaPaise,
        })),
        taxRateBps: item.taxRateBps,
        cessBps: item.cessBps,
        priceIncludesTax: item.priceIncludesTax,
        notes: options.notes,
      };

      dispatch({ type: "add", line });
    },
    [],
  );

  const totals = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    let total = 0;
    for (const line of state.lines) {
      const gross = line.unitPricePaise * line.quantity;
      const split = splitLineTax({
        grossPaise: gross,
        rateBps: line.taxRateBps,
        cessBps: line.cessBps,
        priceIncludesTax: line.priceIncludesTax,
        intraState: true,
      });
      taxable += split.taxablePaise;
      tax += split.cgstPaise + split.sgstPaise + split.igstPaise + split.cessPaise;
      total += split.totalPaise;
    }
    return { taxable, tax, total };
  }, [state.lines]);

  return {
    lines: state.lines,
    count: state.lines.reduce((sum, line) => sum + line.quantity, 0),
    subtotalPaise: totals.taxable,
    taxablePaise: totals.taxable,
    taxPaise: totals.tax,
    totalPaise: totals.total,
    addItem,
    setQuantity: (key, quantity) => dispatch({ type: "quantity", key, quantity }),
    removeLine: (key) => dispatch({ type: "remove", key }),
    clear: () => dispatch({ type: "clear" }),
    toOrderLines: () =>
      state.lines.map((line) => ({
        itemId: line.itemId,
        variantId: line.variantId,
        quantity: line.quantity,
        modifierIds: line.modifierIds,
        notes: line.notes,
      })),
  };
}
