# Architecture

`apnasite-core` is a set of private npm packages that a client's **own** Next.js
repository installs. There is no shared runtime, no central database, and no
`tenant_id`: one client = one Vercel project + one Supabase project + one R2
bucket. Branches inside that client are modelled with `outlet_id`.

```
Client Next.js repo (bespoke UI, Vercel)
        │
        ├── @apnasite-studio/commerce-core   required
        ├── @apnasite-studio/storefront-sdk  optional
        ├── @apnasite-studio/payments        optional
        ├── @apnasite-studio/delivery        optional
        └── @apnasite-studio/ops             optional
                    │
                    ▼
        Supabase (Postgres + Auth + Realtime + RLS)
                    │
                    ▼
        Cloudflare R2 (presigned uploads, custom media domain)
```

## What the four reference repositories contributed

Only **patterns** were taken. No source code was copied from
`Raktim94/orderrestro` (AGPL-3.0), `ahmedali5530/restaurant-pos` (PSAL
source-available) or `TSunny007/kitchen-pos-system` (no licence file). The
KitchenAsty repository is MIT, but the implementation here is still original.

| Repository | Pattern extracted | How it appears here |
|---|---|---|
| `TSunny007/kitchen-pos-system` | One deployment per organisation, so RLS only answers "is this active staff?", not "which tenant?" | `outlets` + `staff`; no `tenant_id` anywhere |
| | Append-only item status events for prep-time analytics | `order_item_status_events` |
| | Supabase Realtime publication is a migration concern, not a dashboard toggle | `001_commerce_core.sql` adds tables to `supabase_realtime` |
| | Money totals computed in a DB view to dodge the PostgREST 1,000-row cap | Invoice/order totals are stored, and reports aggregate in SQL |
| | Service-role key is never read by application code | Server key only in `server/` entrypoints; RLS is the boundary |
| `Raktim94/orderrestro` | Server-authoritative money; the client never supplies prices | `create_order()` recomputes every line from `catalog_items` |
| | GST inclusive vs exclusive is a property of the item, not a global switch | `catalog_items.price_includes_tax` + `split_line_tax()` |
| | Shared invoice counter minted server-side; terminal-reserved ranges create gaps | One transactional counter per outlet/FY, not per device |
| | Paid bills are immutable; corrections are linked credit notes | `BEFORE UPDATE OR DELETE` trigger + `credit_notes` |
| | Payment retries are replays, never second charges | `unique(order_id, client_request_id)` on `payments` |
| | Attendance/payroll runs are idempotent and finalisable | open-session unique index, `unique(run_id, staff_id)`, finalised-run trigger |
| | Provider integrations are event-driven, not called from screens | `OrderLifecycleHooks` + provider registry |
| `mighty840/kitchenasty` | Order lines snapshot name/price/options at creation | `order_items` snapshot columns + `modifiers_snapshot` |
| | DB-first settings with `.env` fallback and masked secrets | `outlets` settings + `admin` form; secrets stay in env |
| | Room-scoped realtime channels (`kitchen:{locationId}`, `order:{id}`) | `outlet:{id}:kds`, `order:{id}`, private channels + RLS |
| | Explicit price-tampering regression tests | Server recomputes; clients send only IDs and quantities |
| `ahmedali5530/restaurant-pos` | Local-first POS via IndexedDB projection + outbox | `storefront-sdk` and POS cart persist locally; writes still land via RPC |
| | Gateway-assigned invoice numbers avoid per-terminal gaps | Same conclusion, implemented as a transactional counter |
| | Pay profiles: hourly, daily wage, monthly/contract | `staff_pay_profiles.pay_type` |
| | Split/merge/void/refund are first-class order commands | Order state machine + credit notes; split/merge reserved for v0.2 |
| | Offline queue must dedupe on replay | `client_request_id` on orders and payments |

## Non-negotiable decisions

1. **Integer money.** Every amount is `bigint` paise (`₹1 = 100`). Rates are
   basis points (`18% = 1800`). No `float`, no `numeric` in TypeScript.
2. **Writes are RPCs.** Browser clients hold the anon key and a staff JWT.
   They can `select` what RLS allows, but every mutation goes through a
   `SECURITY DEFINER` function that re-reads the catalog and re-computes tax.
   Direct `insert`/`update` policies are deliberately absent on `orders`,
   `payments`, `invoices` and `credit_notes`.
3. **Idempotency is a unique index.** Webhooks, payments, orders, delivery
   assignments and attendance events all carry a provider or client event id
   with a unique constraint. No Redis.
4. **Rate limiting is a table.** `app.rate_limit_counters` is incremented in a
   single upsert; the window is derived from `clock_timestamp()`. No Redis.
5. **Gapless numbering needs a row lock, not a `SEQUENCE`.** `nextval()` is
   non-transactional: a rolled-back invoice still burns a number. The allocator
   is therefore a transactional counter row (`app.document_counters`) updated
   with `ON CONFLICT ... DO UPDATE`, inside the same transaction that inserts
   the invoice. See `docs/gst-invoicing.md`.
6. **Add-ons depend on core, never the reverse.** `commerce-core` declares the
   interfaces; `payments`, `delivery` and `ops` implement them and are wired at
   composition time in the client app.
7. **Boundaries are build-enforced.** `./server` begins with `import
   "server-only"`, `./client` and `./admin` begin with `"use client"`, and
   `package.json#exports` makes the server entry unreachable from a client
   component without a build error.

## Order lifecycle

```
draft → placed → accepted → preparing → ready → dispatched → completed
                     │           │          │
                     └───────────┴──────────┴──────→ cancelled
```

`completed` is terminal for money. Refunds do not mutate the order or the
invoice; they create a `refund` row (payments add-on) and, for a tax
correction, a `credit_note` linked to the original invoice.

Channels:

| Channel | GST liability | Tax on merchant invoice |
|---|---|---|
| `walk_in_pos`, `website` | merchant | CGST/SGST or IGST |
| `zomato`, `swiggy` | aggregator, Section 9(5) | zero; aggregator collects and remits |

The `orders_gst_liability_matches_channel` check constraint makes the
aggregator case impossible to forget in application code.

## Data flow for a POS sale

1. Cashier adds items to a local cart (IDs, variant, modifiers, quantity only).
2. `create_order()` locks nothing in the catalog but re-reads every item,
   validates active/published state, sums modifier deltas, computes tax per
   line, writes snapshot rows and stores `client_request_id`.
3. A retry with the same `client_request_id` returns the existing order id.
4. `record_payment()` locks the order, rejects overpayment, inserts the
   payment, and a trigger recomputes `orders.payment_status`.
5. `issue_invoice()` allocates the next number in the outlet/FY counter,
   copies snapshot lines into `invoice_items`, and sets `orders.invoice_id`.
6. The immutability trigger now blocks any `UPDATE`/`DELETE` on that invoice.

## Realtime

Postgres Changes are enabled for `orders`, `order_items` and
`delivery_assignments`. The KDS subscribes to the private channel
`outlet:{outletId}:kds` and listens to `postgres_changes` filtered by
`outlet_id`. Supabase Realtime Authorization is enforced by an RLS policy on
`realtime.messages` that checks `app.is_active_staff()` and the outlet prefix in
`realtime.topic()`. Customers never get a realtime subscription; they poll
`track_order(token)` with an opaque UUID.
