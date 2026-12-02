"use client";

import { useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPaise } from "../../shared/money";
import type { CatalogItem, OrderChannel } from "../../shared/types";
import { placeOrder } from "../commands";
import { useCart } from "../use-cart";
import { itemImageUrl, useCatalog } from "../use-catalog";

export interface CashierPosProps {
  supabase: SupabaseClient;
  outletId: string;
  outletName?: string;
  channel?: Extract<OrderChannel, "walk_in_pos" | "website">;
  mediaBaseUrl?: string;
  onOrderCreated?: (orderId: string) => void;
  className?: string;
}

const buttonBase =
  "inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";

function newRequestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function ItemConfigurator({
  item,
  onClose,
  onAdd,
}: {
  item: CatalogItem;
  onClose: () => void;
  onAdd: (options: { variantId: string | null; modifierIds: string[]; quantity: number }) => void;
}) {
  const defaultVariant = item.variants.find((variant) => variant.isDefault) ?? item.variants[0];
  const [variantId, setVariantId] = useState<string | null>(defaultVariant?.id ?? null);
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);

  const variant = item.variants.find((entry) => entry.id === variantId);
  const unitPrice =
    (variant?.pricePaise ?? item.basePricePaise) +
    item.modifierGroups
      .flatMap((group) => group.modifiers)
      .filter((modifier) => selected.includes(modifier.id))
      .reduce((sum, modifier) => sum + modifier.priceDeltaPaise, 0);

  const missingRequired = item.modifierGroups.some((group) => {
    if (!group.isRequired) return false;
    const chosen = group.modifiers.filter((modifier) => selected.includes(modifier.id)).length;
    return chosen < group.minSelect;
  });

  const toggleModifier = (groupId: string, modifierId: string, maxSelect: number) => {
    setSelected((current) => {
      const groupModifierIds = item.modifierGroups
        .find((group) => group.id === groupId)
        ?.modifiers.map((modifier) => modifier.id) ?? [];
      const inGroup = current.filter((id) => groupModifierIds.includes(id));
      if (inGroup.includes(modifierId)) return current.filter((id) => id !== modifierId);
      if (maxSelect === 1) {
        return [...current.filter((id) => !groupModifierIds.includes(id)), modifierId];
      }
      if (inGroup.length >= maxSelect) return current;
      return [...current, modifierId];
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-6">
      <div className="w-full max-w-lg rounded-t-2xl bg-[var(--apna-surface,#fff)] p-5 shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-[var(--apna-text,#0f172a)]">{item.name}</h3>
            <p className="text-sm text-[var(--apna-muted,#64748b)]">
              {formatPaise(unitPrice)} · {item.taxRateBps / 100}% GST
              {item.priceIncludesTax ? " incl." : " extra"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-[var(--apna-muted,#64748b)] hover:bg-black/5"
          >
            Close
          </button>
        </div>

        {item.variants.length > 1 ? (
          <fieldset className="mt-5">
            <legend className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
              Size
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {item.variants.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setVariantId(entry.id)}
                  className={`${buttonBase} border ${
                    variantId === entry.id
                      ? "border-[var(--apna-primary,#0f172a)] bg-[var(--apna-primary,#0f172a)] text-[var(--apna-primary-contrast,#fff)]"
                      : "border-[var(--apna-border,#e2e8f0)] bg-transparent text-[var(--apna-text,#0f172a)]"
                  }`}
                >
                  {entry.name}
                  {entry.pricePaise != null ? ` · ${formatPaise(entry.pricePaise)}` : ""}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        {item.modifierGroups.map((group) => (
          <fieldset key={group.id} className="mt-5">
            <legend className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
              {group.name}
              {group.isRequired ? " *" : ""}
              <span className="ml-1 font-normal normal-case">
                (choose {group.minSelect}–{group.maxSelect})
              </span>
            </legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {group.modifiers.map((modifier) => {
                const checked = selected.includes(modifier.id);
                return (
                  <label
                    key={modifier.id}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-sm ${
                      checked
                        ? "border-[var(--apna-primary,#0f172a)] bg-[var(--apna-primary,#0f172a)]/5"
                        : "border-[var(--apna-border,#e2e8f0)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type={group.maxSelect === 1 ? "radio" : "checkbox"}
                        checked={checked}
                        onChange={() => toggleModifier(group.id, modifier.id, group.maxSelect)}
                        className="h-4 w-4"
                      />
                      {modifier.name}
                    </span>
                    <span className="text-[var(--apna-muted,#64748b)]">
                      {modifier.priceDeltaPaise === 0
                        ? "—"
                        : `+${formatPaise(modifier.priceDeltaPaise)}`}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}

        <div className="mt-6 flex items-center justify-between gap-4">
          <div className="flex items-center rounded-xl border border-[var(--apna-border,#e2e8f0)]">
            <button
              type="button"
              className="px-3 py-2 text-lg"
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
            >
              −
            </button>
            <span className="w-8 text-center text-sm font-semibold">{quantity}</span>
            <button
              type="button"
              className="px-3 py-2 text-lg"
              onClick={() => setQuantity((value) => value + 1)}
            >
              +
            </button>
          </div>
          <button
            type="button"
            disabled={missingRequired}
            onClick={() => {
              onAdd({ variantId, modifierIds: selected, quantity });
              onClose();
            }}
            className={`${buttonBase} flex-1 bg-[var(--apna-primary,#0f172a)] text-[var(--apna-primary-contrast,#fff)]`}
          >
            Add · {formatPaise(unitPrice * quantity)}
          </button>
        </div>
        {missingRequired ? (
          <p className="mt-2 text-xs text-[var(--apna-danger,#dc2626)]">
            Choose the required options before adding.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function CashierPos({
  supabase,
  outletId,
  outletName = "Counter",
  channel = "walk_in_pos",
  mediaBaseUrl,
  onOrderCreated,
  className = "",
}: CashierPosProps) {
  const { categories, items, loading, error } = useCatalog({
    supabase,
    outletId,
    mediaBaseUrl,
  });
  const cart = useCart({ outletId });
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [configuring, setConfiguring] = useState<CatalogItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);

  const visibleItems = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((item) => {
      if (activeCategory !== "all" && item.categoryId !== activeCategory) return false;
      if (!needle) return true;
      return (
        item.name.toLowerCase().includes(needle) ||
        (item.description ?? "").toLowerCase().includes(needle)
      );
    });
  }, [activeCategory, items, search]);

  const checkout = async () => {
    if (cart.lines.length === 0 || busy) return;
    setBusy(true);
    setCheckoutError(null);
    try {
      const orderId = await placeOrder(supabase, {
        outletId,
        channel,
        lines: cart.toOrderLines(),
        clientRequestId: newRequestId(),
      });
      cart.clear();
      setLastOrderId(orderId);
      onOrderCreated?.(orderId);
    } catch (cause) {
      setCheckoutError(cause instanceof Error ? cause.message : "Could not place the order.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`grid min-h-[70vh] grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px] ${className}`}
    >
      <section className="flex min-h-0 flex-col rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--apna-border,#e2e8f0)] p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--apna-muted,#64748b)]">
              {outletName}
            </p>
            <h2 className="text-xl font-semibold text-[var(--apna-text,#0f172a)]">New sale</h2>
          </div>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search the menu"
            className="w-full max-w-xs rounded-xl border border-[var(--apna-border,#e2e8f0)] bg-transparent px-3 py-2 text-sm outline-none focus:border-[var(--apna-primary,#0f172a)]"
          />
        </header>

        <div className="flex gap-2 overflow-x-auto border-b border-[var(--apna-border,#e2e8f0)] px-4 py-3">
          <button
            type="button"
            onClick={() => setActiveCategory("all")}
            className={`${buttonBase} shrink-0 border ${
              activeCategory === "all"
                ? "border-[var(--apna-primary,#0f172a)] bg-[var(--apna-primary,#0f172a)] text-[var(--apna-primary-contrast,#fff)]"
                : "border-[var(--apna-border,#e2e8f0)] text-[var(--apna-text,#0f172a)]"
            }`}
          >
            All
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => setActiveCategory(category.id)}
              className={`${buttonBase} shrink-0 border ${
                activeCategory === category.id
                  ? "border-[var(--apna-primary,#0f172a)] bg-[var(--apna-primary,#0f172a)] text-[var(--apna-primary-contrast,#fff)]"
                  : "border-[var(--apna-border,#e2e8f0)] text-[var(--apna-text,#0f172a)]"
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <p className="text-sm text-[var(--apna-muted,#64748b)]">Loading catalog…</p>
          ) : error ? (
            <p className="text-sm text-[var(--apna-danger,#dc2626)]">{error.message}</p>
          ) : visibleItems.length === 0 ? (
            <p className="text-sm text-[var(--apna-muted,#64748b)]">No items match.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {visibleItems.map((item) => {
                const image = itemImageUrl(item, mediaBaseUrl);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.variants.length <= 1 && item.modifierGroups.length === 0) {
                        cart.addItem(item);
                      } else {
                        setConfiguring(item);
                      }
                    }}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)] text-left transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="aspect-[4/3] w-full bg-[var(--apna-muted-bg,#f1f5f9)]">
                      {image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-2xl font-semibold text-[var(--apna-muted,#94a3b8)]">
                          {item.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-3">
                      <span className="line-clamp-2 text-sm font-semibold text-[var(--apna-text,#0f172a)]">
                        {item.name}
                      </span>
                      <span className="mt-auto text-sm font-semibold text-[var(--apna-text,#0f172a)]">
                        {formatPaise(item.basePricePaise)}
                      </span>
                      <span className="text-[11px] text-[var(--apna-muted,#64748b)]">
                        GST {item.taxRateBps / 100}% {item.priceIncludesTax ? "incl." : "extra"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <aside className="flex min-h-0 flex-col rounded-2xl border border-[var(--apna-border,#e2e8f0)] bg-[var(--apna-surface,#fff)]">
        <header className="flex items-center justify-between border-b border-[var(--apna-border,#e2e8f0)] p-4">
          <h2 className="text-lg font-semibold text-[var(--apna-text,#0f172a)]">Cart</h2>
          <span className="rounded-full bg-[var(--apna-muted-bg,#f1f5f9)] px-2.5 py-1 text-xs font-semibold text-[var(--apna-muted,#64748b)]">
            {cart.count} item{cart.count === 1 ? "" : "s"}
          </span>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {cart.lines.length === 0 ? (
            <p className="text-sm text-[var(--apna-muted,#64748b)]">
              Tap a menu item to start a sale.
            </p>
          ) : (
            <ul className="space-y-3">
              {cart.lines.map((line) => (
                <li key={line.key} className="rounded-xl border border-[var(--apna-border,#e2e8f0)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--apna-text,#0f172a)]">
                        {line.name}
                        {line.variantName ? ` · ${line.variantName}` : ""}
                      </p>
                      {line.modifiers.length > 0 ? (
                        <p className="text-xs text-[var(--apna-muted,#64748b)]">
                          {line.modifiers.map((modifier) => modifier.name).join(", ")}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => cart.removeLine(line.key)}
                      className="text-xs text-[var(--apna-danger,#dc2626)] hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center rounded-lg border border-[var(--apna-border,#e2e8f0)]">
                      <button
                        type="button"
                        className="px-2 py-1"
                        onClick={() => cart.setQuantity(line.key, line.quantity - 1)}
                      >
                        −
                      </button>
                      <span className="w-7 text-center text-sm font-semibold">{line.quantity}</span>
                      <button
                        type="button"
                        className="px-2 py-1"
                        onClick={() => cart.setQuantity(line.key, line.quantity + 1)}
                      >
                        +
                      </button>
                    </div>
                    <span className="text-sm font-semibold">
                      {formatPaise(line.unitPricePaise * line.quantity)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="space-y-3 border-t border-[var(--apna-border,#e2e8f0)] p-4">
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-[var(--apna-muted,#64748b)]">Subtotal</dt>
              <dd className="font-medium">{formatPaise(cart.subtotalPaise)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--apna-muted,#64748b)]">Tax (preview)</dt>
              <dd className="font-medium">{formatPaise(cart.taxPaise)}</dd>
            </div>
            <div className="flex justify-between border-t border-dashed border-[var(--apna-border,#e2e8f0)] pt-2 text-base">
              <dt className="font-semibold">Total</dt>
              <dd className="font-semibold">{formatPaise(cart.subtotalPaise)}</dd>
            </div>
          </dl>

          {checkoutError ? (
            <p className="rounded-lg bg-[var(--apna-danger,#dc2626)]/10 p-2 text-xs text-[var(--apna-danger,#dc2626)]">
              {checkoutError}
            </p>
          ) : null}
          {lastOrderId ? (
            <p className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700">
              Order placed · {lastOrderId.slice(0, 8)}
            </p>
          ) : null}

          <button
            type="button"
            disabled={cart.lines.length === 0 || busy}
            onClick={() => void checkout()}
            className={`${buttonBase} w-full bg-[var(--apna-primary,#0f172a)] py-3 text-base text-[var(--apna-primary-contrast,#fff)]`}
          >
            {busy ? "Placing…" : `Charge ${formatPaise(cart.subtotalPaise)}`}
          </button>
          <p className="text-center text-[11px] text-[var(--apna-muted,#64748b)]">
            Prices and tax are recalculated on the server.
          </p>
        </footer>
      </aside>

      {configuring ? (
        <ItemConfigurator
          item={configuring}
          onClose={() => setConfiguring(null)}
          onAdd={(options) => cart.addItem(configuring, options)}
        />
      ) : null}
    </div>
  );
}
