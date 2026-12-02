# @apnasite-studio/ops

Back-office helpers for apnasite deployments: geofenced attendance, payroll runs
and vendor expenses.

- GPS clock-in/out with drift tolerance and accuracy checks.
- Daily / monthly pay profiles.
- Payroll runs with immutable finalized lines.
- Vendor and expense tracking, including GST paid.

## Install

```bash
pnpm add @apnasite-studio/ops @apnasite-studio/commerce-core @supabase/supabase-js
```

Apply [`supabase/migrations/004_ops.sql`](../commerce-core/supabase/migrations/004_ops.sql).

## Entry points

| Import | Runs on | Contains |
| --- | --- | --- |
| `@apnasite-studio/ops/shared` | both | haversine, geofence evaluation, payroll math, types |
| `@apnasite-studio/ops/server` | server only | attendance, payroll and expense RPC wrappers |
| `@apnasite-studio/ops/client` | browser | `AttendanceClock`, `PayrollTable`, `ExpenseForm`, client actions |

## Environment

```dotenv
ATTENDANCE_DEFAULT_RADIUS_M=150
ATTENDANCE_MAX_ACCURACY_M=80
ATTENDANCE_DRIFT_TOLERANCE_M=40
```

## Attendance

```tsx
"use client";

import { AttendanceClock } from "@apnasite-studio/ops/client";

<AttendanceClock
  supabase={supabase}
  outletId={outlet.id}
  geofence={outlet.geofence}
  onChanged={(session) => console.log(session?.status)}
/>;
```

The component asks the browser for a position, sends it to `public.clock_in` /
`public.clock_out`, and shows the computed distance from the outlet. Clock-in is
rejected when the fix is outside the radius plus the drift tolerance.

Server-side equivalent:

```ts
import { clockIn } from "@apnasite-studio/ops/server";

await clockIn(supabase, {
  outletId,
  latitude: 12.9716,
  longitude: 77.5946,
  accuracyM: 25,
  source: "mobile",
});
```

## Payroll

```ts
import { createPayrollRun, finalizePayrollRun } from "@apnasite-studio/ops/server";

const runId = await createPayrollRun(supabase, {
  outletId,
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
});

const run = await finalizePayrollRun(supabase, runId);
```

Render a run with:

```tsx
<PayrollTable run={run} lines={lines} onFinalize={() => finalize()} />
```

Finalized runs are immutable. Use a new run for corrections.

## Expenses

```tsx
"use client";

import { ExpenseForm } from "@apnasite-studio/ops/client";

<ExpenseForm
  supabase={supabase}
  outletId={outlet.id}
  vendors={vendors}
  onSaved={(expense) => refresh()}
/>;
```

Server-side:

```ts
import { addVendorExpense } from "@apnasite-studio/ops/server";

await addVendorExpense(supabase, {
  outletId,
  vendorName: "Fresh Farms",
  category: "vegetables",
  amountPaise: 240000,
  gstPaise: 12000,
  paidVia: "upi",
});
```

Amounts are integer paise. Attachment uploads go through the R2 presigner in
`@apnasite-studio/commerce-core/server`; pass the returned key as `receiptKey`.

## Permissions

The RPCs reuse `app.has_permission`:

| Role | Ops access |
| --- | --- |
| `owner` | everything |
| `manager` | attendance, payroll, expenses |
| `accountant` | payroll read, expenses read/write |
| `rider` | delivery only |

## License

UNLICENSED — private use by apnasite clients only.
