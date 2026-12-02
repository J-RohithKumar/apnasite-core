# Package boundaries

The threat model is simple: **anything in a client bundle is public**. The
Supabase anon key is designed to be public; the service-role key, R2 secret and
Razorpay secret are not.

## Export map

`@apnasite-studio/commerce-core` publishes five entries:

| Entry | Directive | May import | Contains |
|---|---|---|---|
| `.` / `./shared` | none (isomorphic) | nothing server-only | types, money, GST math, state machine |
| `./plugins` | none (isomorphic) | `./shared` | `PaymentProvider`, `DeliveryProvider`, `OrderLifecycleHooks` |
| `./client` | `"use client"` | `./shared`, `./plugins`, browser Supabase | hooks, Cashier POS, KDS |
| `./server` | `import "server-only"` | `./shared`, `./plugins`, `node:*` | service-role client, RPC wrappers, R2 presign |
| `./admin` | `"use client"` | `./shared` | settings forms |

`server-only` is a real package whose browser export throws at build time. Next.js
resolves it during bundling, so an accidental
`import { presignPut } from "@apnasite-studio/commerce-core/server"` inside a
`"use client"` file fails the build instead of shipping a secret.

## Rules

1. **No secrets in module scope of a shared entry.** `shared/` never reads
   `process.env`.
2. **Server modules read env lazily**, inside the function that needs it, and
   throw a descriptive error when missing. This keeps `next build` working
   without production secrets.
3. **No barrel from `client` may re-export a server symbol.** tsup builds each
   entry separately; a stray import would be bundled into the client chunk.
4. **Add-ons never import `commerce-core/client`.** They implement contracts
   from `commerce-core/plugins` and are composed in the app.
5. **ESLint enforces the import graph.** See `eslint.config.mjs`:
   `no-restricted-imports` blocks `@apnasite-studio/*/server` in files that contain
   `"use client"` or live under `src/client` / `src/admin`.

## Environment matrix

| Variable | Client | Server | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | ✅ | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | ✅ | public, RLS-protected |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | ✅ | ✅ | public media domain |
| `SUPABASE_SERVICE_ROLE_KEY` | ❌ | ✅ | bypasses RLS |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | ❌ | ✅ | presign only |
| `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | ❌ | ✅ | HMAC |
| `SHIPROCKET_PASSWORD` | ❌ | ✅ | token exchange |
| `DELIVERY_LINK_SECRET` | ❌ | ✅ | rider claim links |

## Why the service-role key exists at all

RLS cannot express every invariant (price recomputation, gapless numbering,
cross-row payment sums). Those live in `SECURITY DEFINER` SQL functions, which
are callable with the anon key + staff JWT. The service-role key is reserved
for:

- webhook routes (no user session),
- admin/backfill scripts,
- storage cleanup jobs.

It is never used to serve a normal page.
