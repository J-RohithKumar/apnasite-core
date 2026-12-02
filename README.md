# apnasite-core

Shared commerce layer for apnasite deployments: Next.js App Router storefronts
and POS terminals on Supabase, with media on Cloudflare R2.

Every package is published privately to GitHub Packages under
`@apnasite-studio/*`.

## Packages

| Package | Required | What it does |
| --- | --- | --- |
| [`@apnasite-studio/commerce-core`](packages/commerce-core) | yes | Catalog, GST billing engine, order state machine, Cashier POS, KDS, R2 presigner, plugin contracts, SQL migrations |
| [`@apnasite-studio/storefront-sdk`](packages/storefront-sdk) | no | Customer storefront hooks: catalog, cart, order placement, tracking |
| [`@apnasite-studio/payments`](packages/payments) | no | Razorpay provider, HMAC verification, idempotent webhooks, UPI intents, settlement parsers |
| [`@apnasite-studio/delivery`](packages/delivery) | no | Shiprocket Quick, Shiprocket Courier, own-rider WhatsApp fallback |
| [`@apnasite-studio/ops`](packages/ops) | no | Geofenced attendance, payroll runs, vendor expenses |

## Stack

- Next.js App Router + TypeScript + Tailwind CSS
- Supabase (PostgreSQL, `@supabase/ssr`, `@supabase/supabase-js`, RLS)
- Cloudflare R2 over the S3-compatible API (presigned uploads, media subdomain)
- Vercel for hosting

No Redis, Docker, Kafka, Prisma, Cloudinary or external database. Rate limits,
idempotency and realtime all run on PostgreSQL and Supabase primitives.

## Repository layout

```text
packages/
  commerce-core/    catalog, orders, GST, POS, KDS, migrations
  storefront-sdk/   customer storefront hooks
  payments/         Razorpay + UPI
  delivery/         Shiprocket + own rider
  ops/              attendance, payroll, expenses
supabase/
  migrations/       001_commerce_core.sql … 004_ops.sql
  seed.sql          optional demo outlet, menu and vendors
docs/               architecture, GST rules, security boundaries
scripts/            build-time helpers
```

## Quick start

```bash
corepack enable
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## Database

Apply the migrations in order to a Supabase project:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

Then optionally load demo data:

```bash
psql "$DATABASE_URL" -f supabase/seed.sql
```

The migrations create two schemas:

- `public` — RPCs that server actions and clients are allowed to call.
- `app` — internal tables and helpers; direct access is revoked.

All writes go through security-definer RPCs, never direct table writes.

## Environment

Copy `.env.example` and fill it in. Values prefixed with `NEXT_PUBLIC_` are safe
for the browser. Everything else must stay on the server.

| Variable | Used by |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser and server |
| `SUPABASE_SERVICE_ROLE_KEY` | webhook and cron routes only |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | server upload signing |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | media URLs |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | payments |
| `SHIPROCKET_*`, `OWN_RIDER_WHATSAPP_NUMBER`, `DELIVERY_LINK_SECRET` | delivery |
| `ATTENDANCE_*` | ops geofencing |

## Using a package

Configure the scope once in the consuming app:

```ini
@apnasite-studio:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Then install and import:

```bash
pnpm add @apnasite-studio/commerce-core
```

```tsx
import { formatPaise } from "@apnasite-studio/commerce-core/shared";
import { CashierPos } from "@apnasite-studio/commerce-core/client";
```

## Security model

Each package exposes separate entry points:

| Entry | Target | Guard |
| --- | --- | --- |
| `/shared` | browser + server | pure functions and types |
| `/client` | browser | `"use client"` banner |
| `/server` | server only | `import "server-only"` |
| `/admin` | browser | `"use client"` |

The export map makes it impossible to import a server entry from a client
component without a build error, so `SUPABASE_SERVICE_ROLE_KEY`, R2 secrets and
Razorpay secrets never enter a client bundle. See
[`docs/security-boundaries.md`](docs/security-boundaries.md).

## Audit safety

- Invoice numbers are allocated inside the invoice transaction, so
  `INV-YYYY-XXXX` has no gaps.
- `order_items` store the price, tax rate and HSN/SAC used at sale time.
- Finalized invoices are immutable: `BEFORE UPDATE OR DELETE` triggers reject
  changes.
- Credit notes are linked to their invoice instead of editing it.
- Aggregator orders (`zomato`, `swiggy`) carry
  `gst_liability = 'aggregator_section_9_5'`: the merchant charges no GST but
  still records taxable turnover.

See [`docs/gst-invoicing.md`](docs/gst-invoicing.md) for the full rules.

## Tests

```bash
pnpm test          # one run
pnpm test:watch    # watch mode
```

Vitest runs against TypeScript sources, so no build is required. The suite covers
the pure, highest-risk logic:

| Package | Covered |
| --- | --- |
| `commerce-core` | paise parsing/rounding, GST splitting and inclusive pricing, order and item state machines |
| `payments` | UPI deep links and amount formatting, Razorpay/aggregator settlement CSV parsing |
| `ops` | payroll computation (daily/monthly/hourly, overtime), haversine and geofence checks |

Both CI workflows run `pnpm typecheck`, `pnpm test` and `pnpm build` before a
release is opened or published.

## Releases

Releases use [Changesets](https://github.com/changesets/changesets). Add a
changeset to any pull request that changes a published package:

```bash
pnpm changeset
```

On `master`, CI opens a **Version Packages** pull request. Merging that PR bumps
versions, writes changelogs and publishes to GitHub Packages. The bot never
commits to `master`, so local branches do not diverge. See
[`.changeset/README.md`](.changeset/README.md).

## License

Proprietary. See [`LICENSE`](LICENSE). Do not redistribute.
