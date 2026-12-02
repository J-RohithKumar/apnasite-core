# @apnasite-studio/commerce-core

Domain core for apnasite commerce deployments: catalog, GST billing, the order
state machine, the Cashier POS, the kitchen display, and the Supabase schema
that backs all of it.

## Install

```bash
pnpm add @apnasite-studio/commerce-core @supabase/supabase-js @supabase/ssr
```

The package is published privately to GitHub Packages. Point the
`@apnasite-studio` scope at `npm.pkg.github.com` and authenticate with a token
that has `read:packages` (locally) or `GITHUB_TOKEN` (in Actions).

## Database

Apply the migrations in order to a Supabase project:

```bash
supabase db push
# or, from the packed package:
# supabase/migrations/001_commerce_core.sql
# supabase/migrations/002_payments.sql
# supabase/migrations/003_delivery.sql
# supabase/migrations/004_ops.sql
# supabase/seed.sql (demo data, optional)
```

All money is stored as integer paise. Invoice numbers are allocated inside the
invoice transaction so the `INV-YYYY-XXXX` sequence has no gaps.

## Entry points

| Import | Runs on | Contains |
| --- | --- | --- |
| `@apnasite-studio/commerce-core/shared` | both | money, GST math, media URLs, order-state machine, types |
| `@apnasite-studio/commerce-core/plugins` | server | `PaymentProvider`, `DeliveryProvider`, `OrderLifecycleHooks` contracts |
| `@apnasite-studio/commerce-core/server` | server only | Supabase clients, order/billing RPC wrappers, R2 presigner, rate limit/idempotency |
| `@apnasite-studio/commerce-core/client` | browser | `useCatalog`, `useCart`, realtime orders, `CashierPos`, `KitchenDisplay` |
| `@apnasite-studio/commerce-core/admin` | browser | outlet settings forms |

`server` imports `server-only`; importing it from a client component fails the
build instead of leaking the service-role key.

## Environment

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=      # server only
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=
R2_PUBLIC_BASE_URL=
```

## License

UNLICENSED — private use by apnasite clients only.
