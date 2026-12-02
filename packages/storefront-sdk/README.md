# @apnasite-studio/storefront-sdk

Customer-facing hooks and helpers for an apnasite storefront.

- Published-only catalog with media URLs.
- Local cart re-exported from `commerce-core`.
- Guest checkout through the `place_customer_order` RPC, with an optional
  Postgres-backed rate limiter.
- Anonymous order tracking keyed by an opaque token.
- Server helpers for React Server Components.

The storefront never computes the money that is charged. It renders a preview
from `useCart`; the database recomputes and returns the authoritative total.

## Install

```bash
pnpm add @apnasite-studio/storefront-sdk @apnasite-studio/commerce-core @supabase/supabase-js
```

## Entry points

| Import | Runs on | Contains |
| --- | --- | --- |
| `@apnasite-studio/storefront-sdk/shared` | both | catalog mapping, status labels, types |
| `@apnasite-studio/storefront-sdk/server` | server only | `fetchStorefrontCatalog`, `fetchStorefrontOutlet`, `placeStorefrontOrder`, `trackStorefrontOrder` |
| `@apnasite-studio/storefront-sdk/client` | browser | `useCatalog`, `useCart`, `usePlaceOrder`, `useOrderTracking`, `OrderTrackingTimeline` |

## Environment

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_R2_PUBLIC_URL=https://media.yourbrand.com
```

The storefront only needs the anon key. Do not ship the service-role key.

## Catalog and cart

```tsx
"use client";

import { useCatalog, useCart } from "@apnasite-studio/storefront-sdk/client";

const { categories, items, loading, error } = useCatalog({
  supabase,
  outletId,
});

const cart = useCart({ outletId });
cart.addItem(item, {
  variantId: variant?.id,
  modifierIds: modifiers.map((modifier) => modifier.id),
  quantity,
});
```

`useCatalog` filters to published items and categories by default. Leave
`publishedOnly` at `true` for customer-facing pages.

## Place an order

```tsx
"use client";

import { usePlaceOrder } from "@apnasite-studio/storefront-sdk/client";

const { place, placing, error, result } = usePlaceOrder({
  rateLimit: { limit: 5, windowSeconds: 60 },
});

const order = await place(supabase, {
  outletId,
  lines: cart.lines.map((line) => ({
    itemId: line.itemId,
    variantId: line.variantId,
    quantity: line.quantity,
    modifierIds: line.modifierIds,
  })),
  customer: { name, phone, address },
  clientRequestId: crypto.randomUUID(),
});
```

The returned object is the confirmation payload:

```ts
{
  orderId, orderNumber, status, paymentStatus,
  totalPaise, trackingToken, placedAt
}
```

Reuse the same `clientRequestId` when retrying so the database deduplicates.

## Track an order

```tsx
"use client";

import {
  useOrderTracking,
  OrderTrackingTimeline,
} from "@apnasite-studio/storefront-sdk/client";

const { order, loading } = useOrderTracking({
  supabase,
  trackingToken,
  pollMs: 20_000,
});

if (order) return <OrderTrackingTimeline order={order} />;
```

`track_order` is callable by `anon`. The tracking token is the only credential,
so treat the URL as a secret.

## Server components

```tsx
import {
  fetchStorefrontCatalog,
  fetchStorefrontOutlet,
} from "@apnasite-studio/storefront-sdk/server";

const outlet = await fetchStorefrontOutlet(supabase, outletSlug);
if (!outlet) notFound();

const catalog = await fetchStorefrontCatalog(supabase, outlet.id);
```

## Rate limiting

`usePlaceOrder` can call `consume_rate_limit` before checkout. The default is a
per-token budget stored in Postgres; there is no Redis dependency. Omit
`rateLimit` to disable it for trusted channels.

## License

UNLICENSED — private use by apnasite clients only.
