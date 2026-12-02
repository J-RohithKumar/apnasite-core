# @apnasite-studio/payments

Razorpay and UPI helpers for apnasite commerce deployments.

- Server-authoritative amounts: the database owns the order total and the
  provider is only asked to charge it.
- HMAC verification for payment callbacks and webhooks.
- Webhook idempotency through the `payment_events` unique constraint and
  `claim_payment_event` / `complete_payment_event` RPCs.
- Exact-amount UPI intents with a TTL.
- Settlement CSV parsers for Razorpay and aggregator payouts.

## Install

```bash
pnpm add @apnasite-studio/payments @apnasite-studio/commerce-core @supabase/supabase-js
```

Apply [`supabase/migrations/002_payments.sql`](../commerce-core/supabase/migrations/002_payments.sql)
before using the provider.

## Entry points

| Import | Runs on | Contains |
| --- | --- | --- |
| `@apnasite-studio/payments/shared` | both | UPI helpers, settlement parsers, types |
| `@apnasite-studio/payments/server` | server only | Razorpay provider, signature checks, webhook pipeline, UPI RPCs |
| `@apnasite-studio/payments/client` | browser | `useRazorpayCheckout`, `UpiPaymentPanel` |

`/server` imports `server-only`, so it cannot be pulled into a client bundle.

## Environment

```dotenv
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
# optional, for a proxy or tests
RAZORPAY_API_BASE_URL=https://api.razorpay.com/v1
```

Each tenant uses their own Razorpay account. Never share keys between outlets.

## Server: provider

```ts
import { createRazorpayProvider } from "@apnasite-studio/payments/server";

const razorpay = createRazorpayProvider();
```

`createRazorpayProvider` does not read env until a method is called, so it is
safe to construct at module scope.

## Webhook route

`app/api/payments/razorpay/route.ts`:

```ts
import { createServiceRoleSupabase } from "@apnasite-studio/commerce-core/server";
import {
  createRazorpayProvider,
  handlePaymentWebhook,
} from "@apnasite-studio/payments/server";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const supabase = createServiceRoleSupabase();

  const result = await handlePaymentWebhook({
    supabase,
    provider: createRazorpayProvider(),
    request: { rawBody, headers: Object.fromEntries(request.headers) },
    ctx: {
      supabase,
      outletId: process.env.DEFAULT_OUTLET_ID ?? "",
      now: () => new Date(),
      logger: console,
      env: process.env,
    },
  });

  return Response.json(result, { status: result.status === "failed" ? 500 : 200 });
}
```

Read the body with `request.text()`; signature verification needs the exact raw
bytes. `handlePaymentWebhook` returns `duplicate` for a retried event, so the
route can answer `200` without double-crediting the order.

## UPI intents

```ts
import { createUpiIntent, confirmUpiIntent } from "@apnasite-studio/payments/server";

const intent = await createUpiIntent(supabase, {
  orderId,
  vpa: "merchant@upi",
  payeeName: "Apnasite Kitchen",
  ttlSeconds: 300,
});

// After the customer pays and the reference is verified:
await confirmUpiIntent(supabase, { reference: intent.reference, clientRequestId });
```

`UpiPaymentPanel` renders the URI, VPA and copy buttons. It accepts an optional
`qrDataUrl`; the package ships no QR encoder, so use your own renderer.

## Client checkout

```tsx
"use client";

import { useRazorpayCheckout } from "@apnasite-studio/payments/client";
import type { PaymentIntent } from "@apnasite-studio/commerce-core/plugins";

const { ready, error, pay } = useRazorpayCheckout({
  name: "Apnasite Kitchen",
  description: "Order #1042",
});

// `intent` is a PaymentIntent created on the server with
// provider.createIntent(...). It already carries the amount and the
// publishable key, so the browser cannot choose what to charge.
const intent: PaymentIntent = await fetch("/api/payments/intent", {
  method: "POST",
}).then((response) => response.json());

const success = await pay(intent, {
  name: customer.name,
  email: customer.email,
  contact: customer.phone,
});
```

## Settlement parsers

```ts
import {
  parseRazorpaySettlementCsv,
  parseAggregatorSettlementCsv,
  summariseSettlement,
} from "@apnasite-studio/payments/shared";

const rows = parseRazorpaySettlementCsv(csvText);
const summary = summariseSettlement(rows);
```

## License

UNLICENSED — private use by apnasite clients only.
