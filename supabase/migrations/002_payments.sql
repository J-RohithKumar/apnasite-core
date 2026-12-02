-- ============================================================================
-- 002_payments.sql
-- Payments, refunds, provider webhook idempotency, exact-amount UPI intents.
-- Depends on 001_commerce_core.sql.
-- ============================================================================

begin;

-- ─────────────────────────────── Enums ─────────────────────────────────────

create type public.payment_method as enum (
  'cash', 'card', 'upi', 'razorpay', 'wallet', 'aggregator_settlement', 'credit'
);

create type public.payment_txn_status as enum (
  'created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded'
);

create type public.refund_status as enum ('pending', 'processed', 'failed');

create type public.upi_intent_status as enum ('open', 'paid', 'expired', 'cancelled');

-- ─────────────────────────────── Payments ──────────────────────────────────

create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  outlet_id           uuid not null references public.outlets(id) on delete restrict,
  order_id            uuid not null references public.orders(id) on delete restrict,
  method              public.payment_method not null,
  status              public.payment_txn_status not null default 'captured',
  amount_paise        bigint not null,
  tendered_paise      bigint,
  change_paise        bigint,
  provider            text,
  provider_order_id   text,
  provider_payment_id text,
  upi_vpa             text,
  client_request_id   uuid not null,
  notes               text,
  created_by          uuid references public.staff(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (order_id, client_request_id),
  constraint payments_amount_positive check (amount_paise > 0),
  constraint payments_tendered_covers_amount check (
    tendered_paise is null
    or (tendered_paise >= amount_paise and change_paise = tendered_paise - amount_paise)
  ),
  constraint payments_cash_requires_tender check (
    method <> 'cash' or tendered_paise is not null
  )
);

create index payments_order_idx on public.payments (order_id, created_at);
create index payments_outlet_created_idx on public.payments (outlet_id, created_at desc);
create index payments_status_idx on public.payments (outlet_id, status);
create index payments_created_by_idx on public.payments (created_by) where created_by is not null;
create unique index payments_provider_payment_uidx
  on public.payments (provider, provider_payment_id)
  where provider is not null and provider_payment_id is not null;

-- ─────────────────────────────── Refunds ───────────────────────────────────

create table public.refunds (
  id                 uuid primary key default gen_random_uuid(),
  outlet_id          uuid not null references public.outlets(id) on delete restrict,
  order_id           uuid not null references public.orders(id) on delete restrict,
  payment_id         uuid not null references public.payments(id) on delete restrict,
  amount_paise       bigint not null,
  reason             text not null,
  status             public.refund_status not null default 'pending',
  provider           text,
  provider_refund_id text,
  client_request_id  uuid not null,
  created_by         uuid references public.staff(id) on delete set null,
  created_at         timestamptz not null default now(),
  processed_at       timestamptz,
  unique (payment_id, client_request_id),
  constraint refunds_amount_positive check (amount_paise > 0)
);

create index refunds_payment_idx on public.refunds (payment_id);
create index refunds_order_idx on public.refunds (order_id);
create index refunds_outlet_idx on public.refunds (outlet_id, created_at desc);
create index refunds_status_idx on public.refunds (outlet_id, status);
create unique index refunds_provider_refund_uidx
  on public.refunds (provider, provider_refund_id)
  where provider is not null and provider_refund_id is not null;

-- ─────────────────────── Provider event idempotency ────────────────────────

create table public.payment_events (
  id           bigint generated always as identity primary key,
  provider     text not null,
  event_id     text not null,
  event_type   text not null,
  payload      jsonb not null,
  status       text not null default 'received',
  error        text,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id),
  constraint payment_events_status check (status in ('received', 'processed', 'ignored', 'failed'))
);

create index payment_events_received_idx on public.payment_events (received_at desc);
create index payment_events_status_idx on public.payment_events (status) where status <> 'processed';

-- ───────────────────────────── UPI intents ─────────────────────────────────

create table public.upi_intents (
  id             uuid primary key default gen_random_uuid(),
  outlet_id      uuid not null references public.outlets(id) on delete restrict,
  order_id       uuid references public.orders(id) on delete restrict,
  vpa            text not null,
  payee_name     text not null,
  amount_paise   bigint not null,
  reference      text not null unique,
  note           text,
  status         public.upi_intent_status not null default 'open',
  expires_at     timestamptz not null,
  paid_payment_id uuid references public.payments(id) on delete set null,
  created_by     uuid references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint upi_intents_amount_positive check (amount_paise > 0),
  constraint upi_intents_reference_format check (reference ~ '^[A-Z0-9]{4,35}$')
);

create index upi_intents_outlet_idx on public.upi_intents (outlet_id, status);
create index upi_intents_order_idx on public.upi_intents (order_id) where order_id is not null;
create index upi_intents_expiry_idx on public.upi_intents (expires_at) where status = 'open';

-- ─────────────────────── Payment status projection ─────────────────────────

create or replace function app.recompute_order_payment_status(p_order uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_paid bigint;
  v_refunded bigint;
  v_net bigint;
  v_status public.payment_status;
begin
  select o.total_paise into v_total from public.orders o where o.id = p_order;
  if v_total is null then
    return;
  end if;

  select coalesce(sum(p.amount_paise), 0) into v_paid
  from public.payments p
  where p.order_id = p_order and p.status in ('captured', 'authorized');

  select coalesce(sum(r.amount_paise), 0) into v_refunded
  from public.refunds r
  where r.order_id = p_order and r.status = 'processed';

  v_net := greatest(v_paid - v_refunded, 0);

  if v_net = 0 then
    v_status := case when v_refunded > 0 then 'refunded' else 'unpaid' end;
  elsif v_net < v_total then
    v_status := 'partially_paid';
  else
    v_status := 'paid';
  end if;

  update public.orders set payment_status = v_status, updated_at = now()
  where id = p_order;
end;
$$;

create or replace function app.payments_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform app.recompute_order_payment_status(old.order_id);
    return old;
  end if;
  perform app.recompute_order_payment_status(new.order_id);
  if tg_op = 'UPDATE' and old.order_id <> new.order_id then
    perform app.recompute_order_payment_status(old.order_id);
  end if;
  return new;
end;
$$;

create trigger payments_recompute_status
  after insert or update or delete on public.payments
  for each row execute function app.payments_after_change();

create trigger refunds_recompute_status
  after insert or update or delete on public.refunds
  for each row execute function app.payments_after_change();

-- ─────────────────────── Financial immutability guards ─────────────────────

create or replace function app.prevent_payment_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'payments are append-only; record a refund instead' using errcode = '23514';
  end if;

  if new.order_id <> old.order_id
     or new.amount_paise <> old.amount_paise
     or new.method <> old.method
     or new.provider is distinct from old.provider
     or new.provider_payment_id is distinct from old.provider_payment_id then
    raise exception 'payment financial fields are immutable' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function app.prevent_refund_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'refunds are append-only' using errcode = '23514';
  end if;

  if new.payment_id <> old.payment_id
     or new.amount_paise <> old.amount_paise
     or new.order_id <> old.order_id then
    raise exception 'refund financial fields are immutable' using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger payments_immutable_financials
  before update or delete on public.payments
  for each row execute function app.prevent_payment_mutation();

create trigger refunds_immutable_financials
  before update or delete on public.refunds
  for each row execute function app.prevent_refund_mutation();

create trigger payments_touch before update on public.payments
  for each row execute function app.touch_updated_at();

-- ───────────────────────────── Commands ────────────────────────────────────

create or replace function public.record_payment(
  p_order uuid,
  p_method public.payment_method,
  p_amount bigint,
  p_client_request uuid,
  p_tendered bigint default null,
  p_provider text default null,
  p_provider_order text default null,
  p_provider_payment text default null,
  p_upi_vpa text default null,
  p_notes text default null
)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_existing public.payments;
  v_paid bigint;
  v_payment public.payments;
  v_change bigint;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('payments.collect') then
    raise exception 'forbidden: payments.collect' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  select * into v_order from public.orders o where o.id = p_order for update;
  if not found then
    raise exception 'order_not_found' using errcode = '22023';
  end if;

  if v_order.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'order_cancelled' using errcode = '22023';
  end if;

  select * into v_existing from public.payments p
  where p.order_id = p_order and p.client_request_id = p_client_request;
  if found then
    return v_existing;
  end if;

  select coalesce(sum(p.amount_paise), 0) into v_paid
  from public.payments p
  where p.order_id = p_order and p.status in ('captured', 'authorized');

  if v_paid + p_amount > v_order.total_paise then
    raise exception 'overpayment:%>%', v_paid + p_amount, v_order.total_paise
      using errcode = '22023';
  end if;

  if p_method = 'cash' then
    if p_tendered is null or p_tendered < p_amount then
      raise exception 'cash_tender_too_low' using errcode = '22023';
    end if;
    v_change := p_tendered - p_amount;
  else
    v_change := null;
  end if;

  insert into public.payments (
    outlet_id, order_id, method, status, amount_paise, tendered_paise, change_paise,
    provider, provider_order_id, provider_payment_id, upi_vpa,
    client_request_id, notes, created_by
  ) values (
    v_order.outlet_id, p_order, p_method, 'captured', p_amount, p_tendered, v_change,
    nullif(p_provider, ''), nullif(p_provider_order, ''), nullif(p_provider_payment, ''),
    nullif(p_upi_vpa, ''), p_client_request, nullif(p_notes, ''), app.current_staff_id()
  )
  returning * into v_payment;

  return v_payment;
end;
$$;

/**
 * Webhook / cron entry point. Callable only with the service-role key, so it
 * intentionally has no auth.uid() check. Idempotent on provider_payment_id.
 */
create or replace function public.record_provider_payment(
  p_outlet uuid,
  p_order uuid,
  p_method public.payment_method,
  p_amount bigint,
  p_status public.payment_txn_status,
  p_provider text,
  p_provider_order text,
  p_provider_payment text
)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_order public.orders;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'forbidden: service_role required' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  select * into v_order from public.orders o where o.id = p_order;
  if not found or v_order.outlet_id <> p_outlet then
    raise exception 'order_not_found' using errcode = '22023';
  end if;

  select * into v_payment from public.payments p
  where p.provider = p_provider and p.provider_payment_id = p_provider_payment;
  if found then
    if v_payment.status is distinct from p_status then
      update public.payments set status = p_status where id = v_payment.id
      returning * into v_payment;
    end if;
    return v_payment;
  end if;

  insert into public.payments (
    outlet_id, order_id, method, status, amount_paise,
    provider, provider_order_id, provider_payment_id, client_request_id
  ) values (
    p_outlet, p_order, p_method, p_status, p_amount,
    p_provider, p_provider_order, p_provider_payment, gen_random_uuid()
  )
  returning * into v_payment;

  return v_payment;
end;
$$;

create or replace function public.record_refund(
  p_payment uuid,
  p_amount bigint,
  p_reason text,
  p_client_request uuid,
  p_provider text default null,
  p_provider_refund text default null,
  p_status public.refund_status default 'pending'
)
returns public.refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_existing public.refunds;
  v_refunded bigint;
  v_refund public.refunds;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('payments.refund') then
    raise exception 'forbidden: payments.refund' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  select * into v_payment from public.payments p where p.id = p_payment for update;
  if not found then
    raise exception 'payment_not_found' using errcode = '22023';
  end if;

  if v_payment.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  select * into v_existing from public.refunds r
  where r.payment_id = p_payment and r.client_request_id = p_client_request;
  if found then
    return v_existing;
  end if;

  select coalesce(sum(r.amount_paise), 0) into v_refunded
  from public.refunds r
  where r.payment_id = p_payment and r.status in ('pending', 'processed');

  if v_refunded + p_amount > v_payment.amount_paise then
    raise exception 'refund_exceeds_payment' using errcode = '22023';
  end if;

  insert into public.refunds (
    outlet_id, order_id, payment_id, amount_paise, reason, status,
    provider, provider_refund_id, client_request_id, created_by, processed_at
  ) values (
    v_payment.outlet_id, v_payment.order_id, p_payment, p_amount, trim(p_reason), p_status,
    nullif(p_provider, ''), nullif(p_provider_refund, ''), p_client_request,
    app.current_staff_id(), case when p_status = 'processed' then now() else null end
  )
  returning * into v_refund;

  return v_refund;
end;
$$;

/**
 * Provider refund webhook / reconciliation path. Service role only.
 * Idempotent on (provider, provider_refund_id).
 */
create or replace function public.record_provider_refund(
  p_provider text,
  p_provider_payment text,
  p_provider_refund text,
  p_amount bigint,
  p_status public.refund_status
)
returns public.refunds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_existing public.refunds;
  v_refunded bigint;
  v_refund public.refunds;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'forbidden: service_role required' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  select * into v_payment from public.payments p
  where p.provider = p_provider and p.provider_payment_id = p_provider_payment;

  if not found then
    raise exception 'payment_not_found:%', p_provider_payment using errcode = '22023';
  end if;

  select * into v_existing from public.refunds r
  where r.provider = p_provider and r.provider_refund_id = p_provider_refund;

  if found then
    if v_existing.status is distinct from p_status then
      update public.refunds
      set status = p_status,
          processed_at = case when p_status = 'processed' then now() else processed_at end
      where id = v_existing.id
      returning * into v_existing;
    end if;
    return v_existing;
  end if;

  select coalesce(sum(r.amount_paise), 0) into v_refunded
  from public.refunds r
  where r.payment_id = v_payment.id and r.status in ('pending', 'processed');

  if v_refunded + p_amount > v_payment.amount_paise then
    raise exception 'refund_exceeds_payment' using errcode = '22023';
  end if;

  insert into public.refunds (
    outlet_id, order_id, payment_id, amount_paise, reason, status,
    provider, provider_refund_id, client_request_id, processed_at
  ) values (
    v_payment.outlet_id, v_payment.order_id, v_payment.id, p_amount,
    'Provider refund', p_status, p_provider, p_provider_refund, gen_random_uuid(),
    case when p_status = 'processed' then now() else null end
  )
  returning * into v_refund;

  return v_refund;
end;
$$;

-- ─────────────────────────── UPI intent commands ───────────────────────────
create or replace function public.create_upi_intent(
  p_order uuid,
  p_vpa text,
  p_payee_name text,
  p_ttl_seconds integer default 300
)
returns public.upi_intents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_paid bigint;
  v_due bigint;
  v_intent public.upi_intents;
  v_reference text;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('payments.collect') then
    raise exception 'forbidden: payments.collect' using errcode = '42501';
  end if;

  if coalesce(trim(p_vpa), '') = '' then
    raise exception 'upi_vpa_required' using errcode = '22023';
  end if;

  select * into v_order from public.orders o where o.id = p_order for update;
  if not found then
    raise exception 'order_not_found' using errcode = '22023';
  end if;

  if v_order.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  select coalesce(sum(p.amount_paise), 0) into v_paid
  from public.payments p
  where p.order_id = p_order and p.status in ('captured', 'authorized');

  v_due := v_order.total_paise - v_paid;
  if v_due <= 0 then
    raise exception 'order_already_paid' using errcode = '22023';
  end if;

  v_reference := 'AS' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  insert into public.upi_intents (
    outlet_id, order_id, vpa, payee_name, amount_paise, reference, note,
    expires_at, created_by
  ) values (
    v_order.outlet_id, p_order, trim(p_vpa), trim(p_payee_name), v_due, v_reference,
    'Order ' || v_order.order_number,
    now() + make_interval(secs => greatest(60, least(p_ttl_seconds, 3600))),
    app.current_staff_id()
  )
  returning * into v_intent;

  return v_intent;
end;
$$;

create or replace function public.confirm_upi_intent(
  p_reference text,
  p_client_request uuid
)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_intent public.upi_intents;
  v_payment public.payments;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_intent from public.upi_intents u
  where u.reference = p_reference for update;

  if not found then
    raise exception 'upi_intent_not_found' using errcode = '22023';
  end if;

  if v_intent.status = 'paid' and v_intent.paid_payment_id is not null then
    select * into v_payment from public.payments p where p.id = v_intent.paid_payment_id;
    return v_payment;
  end if;

  if v_intent.status <> 'open' or v_intent.expires_at < now() then
    raise exception 'upi_intent_expired' using errcode = '22023';
  end if;

  select public.record_payment(
    v_intent.order_id, 'upi', v_intent.amount_paise, p_client_request,
    null, 'upi_manual', null, null, v_intent.vpa, 'UPI intent ' || v_intent.reference
  ) into v_payment;

  update public.upi_intents
  set status = 'paid', paid_payment_id = v_payment.id
  where id = v_intent.id;

  return v_payment;
end;
$$;

-- ─────────────────────── Webhook event claim helpers ───────────────────────

create or replace function public.claim_payment_event(
  p_provider text,
  p_event_id text,
  p_event_type text,
  p_payload jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'forbidden: service_role required' using errcode = '42501';
  end if;

  insert into public.payment_events (provider, event_id, event_type, payload)
  values (p_provider, p_event_id, p_event_type, p_payload)
  on conflict (provider, event_id) do update
    set status = 'received',
        error = null,
        payload = excluded.payload,
        event_type = excluded.event_type,
        received_at = now(),
        processed_at = null
    where public.payment_events.status = 'failed';

  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.complete_payment_event(
  p_provider text,
  p_event_id text,
  p_status text,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'forbidden: service_role required' using errcode = '42501';
  end if;

  update public.payment_events
  set status = p_status,
      error = p_error,
      processed_at = case when p_status in ('processed', 'ignored', 'failed') then now() else null end
  where provider = p_provider and event_id = p_event_id;
end;
$$;

-- ───────────────────────────── RLS ─────────────────────────────────────────

alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.upi_intents enable row level security;
alter table public.payment_events enable row level security;

create policy payments_staff_read on public.payments
  for select to authenticated
  using (
    outlet_id = app.current_outlet_id()
    and app.is_active_staff()
    and app.has_permission('payments.read')
  );

create policy payments_customer_read on public.payments
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = payments.order_id and o.customer_user_id = auth.uid()
  ));

create policy refunds_staff_read on public.refunds
  for select to authenticated
  using (
    outlet_id = app.current_outlet_id()
    and app.is_active_staff()
    and app.has_permission('payments.read')
  );

create policy upi_intents_staff_read on public.upi_intents
  for select to authenticated
  using (
    outlet_id = app.current_outlet_id()
    and app.is_active_staff()
    and app.has_permission('payments.read')
  );

-- payment_events has RLS enabled and no policies: service_role only.

-- ───────────────────────────── Grants ──────────────────────────────────────

revoke all on function public.record_payment(
  uuid, public.payment_method, bigint, uuid, bigint, text, text, text, text, text
) from public;
grant execute on function public.record_payment(
  uuid, public.payment_method, bigint, uuid, bigint, text, text, text, text, text
) to authenticated;

revoke all on function public.record_provider_payment(
  uuid, uuid, public.payment_method, bigint, public.payment_txn_status, text, text, text
) from public;
grant execute on function public.record_provider_payment(
  uuid, uuid, public.payment_method, bigint, public.payment_txn_status, text, text, text
) to service_role;

revoke all on function public.record_refund(
  uuid, bigint, text, uuid, text, text, public.refund_status
) from public;
grant execute on function public.record_refund(
  uuid, bigint, text, uuid, text, text, public.refund_status
) to authenticated;

revoke all on function public.record_provider_refund(
  text, text, text, bigint, public.refund_status
) from public;
grant execute on function public.record_provider_refund(
  text, text, text, bigint, public.refund_status
) to service_role;

revoke all on function public.create_upi_intent(uuid, text, text, integer) from public;
grant execute on function public.create_upi_intent(uuid, text, text, integer) to authenticated;

revoke all on function public.confirm_upi_intent(text, uuid) from public;
grant execute on function public.confirm_upi_intent(text, uuid) to authenticated;

revoke all on function public.claim_payment_event(text, text, text, jsonb) from public;
grant execute on function public.claim_payment_event(text, text, text, jsonb) to service_role;

revoke all on function public.complete_payment_event(text, text, text, text) from public;
grant execute on function public.complete_payment_event(text, text, text, text) to service_role;

revoke all on function app.recompute_order_payment_status(uuid) from public, anon, authenticated;

commit;
