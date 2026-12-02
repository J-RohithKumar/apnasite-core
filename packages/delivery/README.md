# @apnasite-studio/delivery

Delivery provider contracts and adapters for apnasite commerce deployments.

- **Shiprocket Quick** — hyperlocal quote + dispatch + cancel.
- **Shiprocket Courier** — nationwide courier with AWB assignment and webhook
  status updates.
- **Own rider (WhatsApp)** — free fallback that sends the rider a signed
  tracking link over WhatsApp.

The database owns delivery state. Providers only quote and dispatch; status
changes are written through `public.apply_delivery_event`.

## Install

```bash
pnpm add @apnasite-studio/delivery @apnasite-studio/commerce-core @supabase/supabase-js
```

Apply [`supabase/migrations/003_delivery.sql`](../commerce-core/supabase/migrations/003_delivery.sql).

## Entry points

| Import | Runs on | Contains |
| --- | --- | --- |
| `@apnasite-studio/delivery/shared` | both | status labels, status mapping, WhatsApp helpers |
| `@apnasite-studio/delivery/server` | server only | provider factories, HMAC verification, composition |
| `@apnasite-studio/delivery/client` | browser | `useDeliveryTracking`, `DeliveryStatusTimeline` |

## Environment

```dotenv
# Shiprocket Quick
SHIPROCKET_QUICK_BASE_URL=
SHIPROCKET_QUICK_TOKEN=
SHIPROCKET_QUICK_WEBHOOK_SECRET=
SHIPROCKET_QUICK_QUOTE_PATH=/quotes
SHIPROCKET_QUICK_CREATE_PATH=/orders
SHIPROCKET_QUICK_CANCEL_PATH=/orders/{id}/cancel

# Shiprocket Courier
SHIPROCKET_COURIER_BASE_URL=https://apiv2.shiprocket.in/v1/external
SHIPROCKET_EMAIL=
SHIPROCKET_PASSWORD=
SHIPROCKET_BILLING_EMAIL=
SHIPROCKET_WEBHOOK_SECRET=

# Own rider
OWN_RIDER_WHATSAPP_NUMBER=
NEXT_PUBLIC_APP_URL=
DELIVERY_LINK_SECRET=
```

A provider only reads its env when used, so a deployment can enable just one.

## Compose providers

```ts
import { PluginRegistry } from "@apnasite-studio/commerce-core/plugins";
import {
  createDeliveryProviders,
  registerDeliveryProviders,
} from "@apnasite-studio/delivery/server";

// Every provider, constructed lazily:
const providers = createDeliveryProviders();

// Or register them all at once:
const registry = registerDeliveryProviders(new PluginRegistry());
```

Provider ids: `shiprocket_quick`, `shiprocket_courier`,
`own_rider_whatsapp`.

## Webhook route

`app/api/delivery/shiprocket/route.ts`:

```ts
import { createServiceRoleSupabase } from "@apnasite-studio/commerce-core/server";
import { verifyWebhookHmac } from "@apnasite-studio/delivery/server";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-shiprocket-signature") ?? "";

  if (
    !verifyWebhookHmac({
      rawBody,
      signature,
      secret: process.env.SHIPROCKET_WEBHOOK_SECRET!,
    })
  ) {
    return new Response("invalid signature", { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  const supabase = createServiceRoleSupabase();

  await supabase.rpc("apply_delivery_event", {
    p_provider: payload.provider ?? "shiprocket_courier",
    p_provider_event_id: payload.event_id,
    p_provider_shipment_id: payload.shipment_id,
    p_status: payload.status,
    p_payload: payload,
  });

  return Response.json({ ok: true });
}
```

Use `request.text()` for the raw body; re-serialising JSON breaks the HMAC.

## Client tracking

```tsx
"use client";

import { useDeliveryTracking } from "@apnasite-studio/delivery/client";
import { DeliveryStatusTimeline } from "@apnasite-studio/delivery/client";

const { data, loading, error } = useDeliveryTracking({
  supabase,
  token: trackingToken,
});

if (data) {
  return (
    <DeliveryStatusTimeline
      status={data.deliveryStatus}
      trackingUrl={data.trackingUrl}
    />
  );
}
```

Tracking is keyed by the opaque token issued when the assignment is created, so
the page works for anonymous customers.

## License

UNLICENSED — private use by apnasite clients only.
