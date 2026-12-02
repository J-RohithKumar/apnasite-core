-- ============================================================================
-- 003_delivery.sql
-- Delivery assignments, provider webhook events, own-rider WhatsApp links.
-- Depends on 001_commerce_core.sql.
-- ============================================================================

begin;

-- ─────────────────────────────── Enums ─────────────────────────────────────

create type public.delivery_provider as enum (
  'shiprocket_quick', 'shiprocket_courier', 'own_rider_whatsapp'
);

create type public.delivery_status as enum (
  'pending', 'assigned', 'picked_up', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled'
);

-- ─────────────────────────── Assignments ───────────────────────────────────

create table public.delivery_assignments (
  id             uuid primary key default gen_random_uuid(),
  outlet_id      uuid not null references public.outlets(id) on delete restrict,
  order_id       uuid not null references public.orders(id) on delete restrict,
  provider       public.delivery_provider not null,
  status         public.delivery_status not null default 'pending',
  external_id    text,
  rider_name     text,
  rider_phone    text,
  tracking_url   text,
  fee_paise      bigint not null default 0,
  eta_minutes    integer,
  pickup         jsonb not null default '{}'::jsonb,
  dropoff        jsonb not null default '{}'::jsonb,
  request_payload  jsonb,
  response_payload jsonb,
  assigned_at    timestamptz not null default now(),
  picked_up_at   timestamptz,
  delivered_at   timestamptz,
  failed_at      timestamptz,
  cancelled_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint delivery_fee_non_negative check (fee_paise >= 0),
  constraint delivery_eta_non_negative check (eta_minutes is null or eta_minutes >= 0)
);

create index delivery_assignments_outlet_idx on public.delivery_assignments (outlet_id, created_at desc);
create index delivery_assignments_order_idx on public.delivery_assignments (order_id);
create index delivery_assignments_status_idx on public.delivery_assignments (outlet_id, status);
create unique index delivery_assignments_active_order_uidx
  on public.delivery_assignments (order_id)
  where status in ('pending', 'assigned', 'picked_up', 'out_for_delivery');
create unique index delivery_assignments_provider_external_uidx
  on public.delivery_assignments (provider, external_id)
  where external_id is not null;

create table public.delivery_events (
  id            bigint generated always as identity primary key,
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  provider      public.delivery_provider not null,
  event_id      text not null,
  status        public.delivery_status not null,
  payload       jsonb not null default '{}'::jsonb,
  occurred_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (provider, event_id)
);

create index delivery_events_assignment_idx on public.delivery_events (assignment_id, occurred_at);
create index delivery_events_provider_idx on public.delivery_events (provider, created_at desc);

create table public.rider_links (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  phone         text not null,
  token         uuid not null default gen_random_uuid() unique,
  expires_at    timestamptz not null,
  claimed_at    timestamptz,
  created_at    timestamptz not null default now(),
  constraint rider_links_phone_format check (phone ~ '^\+?[0-9]{8,15}$')
);

create index rider_links_assignment_idx on public.rider_links (assignment_id);
create index rider_links_expiry_idx on public.rider_links (expires_at) where claimed_at is null;

-- ─────────────────────────── Commands ──────────────────────────────────────

create or replace function public.create_delivery_assignment(
  p_order uuid,
  p_provider public.delivery_provider,
  p_fee_paise bigint default 0,
  p_eta_minutes integer default null,
  p_pickup jsonb default '{}'::jsonb,
  p_dropoff jsonb default '{}'::jsonb,
  p_request_payload jsonb default null
)
returns public.delivery_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_existing public.delivery_assignments;
  v_assignment public.delivery_assignments;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('delivery.manage') then
    raise exception 'forbidden: delivery.manage' using errcode = '42501';
  end if;

  select * into v_order from public.orders o where o.id = p_order for update;
  if not found then
    raise exception 'order_not_found' using errcode = '22023';
  end if;

  if v_order.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  if v_order.status in ('draft', 'cancelled') then
    raise exception 'order_not_dispatchable:%', v_order.status using errcode = '22023';
  end if;

  select * into v_existing from public.delivery_assignments d
  where d.order_id = p_order
    and d.status in ('pending', 'assigned', 'picked_up', 'out_for_delivery');

  if found then
    return v_existing;
  end if;

  insert into public.delivery_assignments (
    outlet_id, order_id, provider, status, fee_paise, eta_minutes,
    pickup, dropoff, request_payload
  ) values (
    v_order.outlet_id, p_order, p_provider, 'pending', greatest(coalesce(p_fee_paise, 0), 0),
    p_eta_minutes, coalesce(p_pickup, '{}'::jsonb), coalesce(p_dropoff, '{}'::jsonb),
    p_request_payload
  )
  returning * into v_assignment;

  return v_assignment;
end;
$$;

create or replace function public.update_delivery_assignment(
  p_assignment uuid,
  p_status public.delivery_status,
  p_external_id text default null,
  p_rider_name text default null,
  p_rider_phone text default null,
  p_tracking_url text default null
)
returns public.delivery_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignment public.delivery_assignments;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('delivery.update') then
    raise exception 'forbidden: delivery.update' using errcode = '42501';
  end if;

  select * into v_assignment from public.delivery_assignments d
  where d.id = p_assignment for update;

  if not found then
    raise exception 'delivery_assignment_not_found' using errcode = '22023';
  end if;

  if v_assignment.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  update public.delivery_assignments
  set status = p_status,
      external_id = coalesce(nullif(p_external_id, ''), external_id),
      rider_name = coalesce(nullif(p_rider_name, ''), rider_name),
      rider_phone = coalesce(nullif(p_rider_phone, ''), rider_phone),
      tracking_url = coalesce(nullif(p_tracking_url, ''), tracking_url),
      picked_up_at = case
        when p_status = 'picked_up' and picked_up_at is null then now() else picked_up_at end,
      delivered_at = case
        when p_status = 'delivered' and delivered_at is null then now() else delivered_at end,
      failed_at = case
        when p_status = 'failed' and failed_at is null then now() else failed_at end,
      cancelled_at = case
        when p_status = 'cancelled' and cancelled_at is null then now() else cancelled_at end,
      updated_at = now()
  where id = p_assignment
  returning * into v_assignment;

  return v_assignment;
end;
$$;

/**
 * Provider webhook / cron path. Service role only. Idempotent on
 * (provider, event_id): a replayed delivery webhook changes nothing.
 */
create or replace function public.apply_delivery_event(
  p_provider public.delivery_provider,
  p_event_id text,
  p_external_id text,
  p_status public.delivery_status,
  p_rider_name text default null,
  p_rider_phone text default null,
  p_tracking_url text default null,
  p_payload jsonb default '{}'::jsonb,
  p_occurred_at timestamptz default now()
)
returns public.delivery_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignment public.delivery_assignments;
  v_rows integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'forbidden: service_role required' using errcode = '42501';
  end if;

  if coalesce(trim(p_event_id), '') = '' then
    raise exception 'event_id_required' using errcode = '22023';
  end if;

  select * into v_assignment from public.delivery_assignments d
  where d.provider = p_provider and d.external_id = p_external_id
  for update;

  if not found then
    raise exception 'delivery_assignment_not_found:%', p_external_id using errcode = '22023';
  end if;

  insert into public.delivery_events (assignment_id, provider, event_id, status, payload, occurred_at)
  values (v_assignment.id, p_provider, p_event_id, p_status, coalesce(p_payload, '{}'::jsonb), p_occurred_at)
  on conflict (provider, event_id) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return v_assignment;
  end if;

  update public.delivery_assignments
  set status = p_status,
      rider_name = coalesce(nullif(p_rider_name, ''), rider_name),
      rider_phone = coalesce(nullif(p_rider_phone, ''), rider_phone),
      tracking_url = coalesce(nullif(p_tracking_url, ''), tracking_url),
      picked_up_at = case
        when p_status = 'picked_up' and picked_up_at is null then p_occurred_at else picked_up_at end,
      delivered_at = case
        when p_status = 'delivered' and delivered_at is null then p_occurred_at else delivered_at end,
      failed_at = case
        when p_status = 'failed' and failed_at is null then p_occurred_at else failed_at end,
      cancelled_at = case
        when p_status = 'cancelled' and cancelled_at is null then p_occurred_at else cancelled_at end,
      updated_at = now()
  where id = v_assignment.id
  returning * into v_assignment;

  return v_assignment;
end;
$$;

create or replace function public.create_rider_link(
  p_assignment uuid,
  p_phone text,
  p_ttl_seconds integer default 3600
)
returns public.rider_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignment public.delivery_assignments;
  v_link public.rider_links;
begin
  if auth.role() is distinct from 'service_role' then
    if auth.uid() is null or not app.is_active_staff() then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if not app.has_permission('delivery.manage') then
      raise exception 'forbidden: delivery.manage' using errcode = '42501';
    end if;
  end if;

  select * into v_assignment from public.delivery_assignments d where d.id = p_assignment;
  if not found then
    raise exception 'delivery_assignment_not_found' using errcode = '22023';
  end if;

  if auth.role() is distinct from 'service_role'
     and v_assignment.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  insert into public.rider_links (assignment_id, phone, expires_at)
  values (
    p_assignment,
    trim(p_phone),
    now() + make_interval(secs => greatest(300, least(p_ttl_seconds, 86400)))
  )
  returning * into v_link;

  return v_link;
end;
$$;

/** Public rider claim page. The token is single-purpose and expiring. */
create or replace function public.claim_rider_link(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.rider_links;
  v_assignment public.delivery_assignments;
  v_order public.orders;
  v_outlet public.outlets;
begin
  select * into v_link from public.rider_links l where l.token = p_token for update;
  if not found then
    raise exception 'rider_link_not_found' using errcode = '22023';
  end if;

  if v_link.expires_at < now() then
    raise exception 'rider_link_expired' using errcode = '22023';
  end if;

  if v_link.claimed_at is null then
    update public.rider_links set claimed_at = now() where id = v_link.id;
  end if;

  select * into v_assignment from public.delivery_assignments d where d.id = v_link.assignment_id;
  select * into v_order from public.orders o where o.id = v_assignment.order_id;
  select * into v_outlet from public.outlets o where o.id = v_assignment.outlet_id;

  return jsonb_build_object(
    'assignment_id', v_assignment.id,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'status', v_assignment.status,
    'pickup', jsonb_build_object(
      'name', v_outlet.display_name,
      'phone', v_outlet.phone,
      'address', v_outlet.address
    ),
    'drop', coalesce(v_order.delivery_address, v_assignment.dropoff, '{}'::jsonb),
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'collect_paise', case
      when v_order.payment_status = 'paid' then 0 else v_order.total_paise end,
    'rider_phone', v_link.phone
  );
end;
$$;

/** Customer-facing delivery tracking, keyed by the order's opaque token. */
create or replace function public.track_delivery(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_number', o.order_number,
    'order_status', o.status,
    'payment_status', o.payment_status,
    'delivery_status', d.status,
    'provider', d.provider,
    'rider_name', d.rider_name,
    'rider_phone', d.rider_phone,
    'tracking_url', d.tracking_url,
    'eta_minutes', d.eta_minutes,
    'assigned_at', d.assigned_at,
    'delivered_at', d.delivered_at
  )
  from public.orders o
  left join lateral (
    select * from public.delivery_assignments a
    where a.order_id = o.id
    order by a.created_at desc
    limit 1
  ) d on true
  where o.tracking_token = p_token;
$$;

-- ───────────────────────────── RLS ─────────────────────────────────────────

alter table public.delivery_assignments enable row level security;
alter table public.delivery_events enable row level security;
alter table public.rider_links enable row level security;

create policy delivery_assignments_staff_read on public.delivery_assignments
  for select to authenticated
  using (
    outlet_id = app.current_outlet_id()
    and app.is_active_staff()
    and app.has_permission('delivery.read')
  );

create policy delivery_assignments_customer_read on public.delivery_assignments
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = delivery_assignments.order_id and o.customer_user_id = auth.uid()
  ));

create policy delivery_events_staff_read on public.delivery_events
  for select to authenticated
  using (exists (
    select 1 from public.delivery_assignments d
    where d.id = delivery_events.assignment_id
      and d.outlet_id = app.current_outlet_id()
      and app.has_permission('delivery.read')
  ));

create policy rider_links_staff_read on public.rider_links
  for select to authenticated
  using (exists (
    select 1 from public.delivery_assignments d
    where d.id = rider_links.assignment_id
      and d.outlet_id = app.current_outlet_id()
      and app.has_permission('delivery.read')
  ));

-- ───────────────────────────── Triggers ────────────────────────────────────

create trigger delivery_assignments_touch before update on public.delivery_assignments
  for each row execute function app.touch_updated_at();

-- ───────────────────────────── Realtime ────────────────────────────────────

alter table public.delivery_assignments replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.delivery_assignments;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

-- ───────────────────────────── Grants ──────────────────────────────────────

revoke all on function public.create_delivery_assignment(
  uuid, public.delivery_provider, bigint, integer, jsonb, jsonb, jsonb
) from public;
grant execute on function public.create_delivery_assignment(
  uuid, public.delivery_provider, bigint, integer, jsonb, jsonb, jsonb
) to authenticated;

revoke all on function public.update_delivery_assignment(
  uuid, public.delivery_status, text, text, text, text
) from public;
grant execute on function public.update_delivery_assignment(
  uuid, public.delivery_status, text, text, text, text
) to authenticated;

revoke all on function public.apply_delivery_event(
  public.delivery_provider, text, text, public.delivery_status, text, text, text, jsonb, timestamptz
) from public;
grant execute on function public.apply_delivery_event(
  public.delivery_provider, text, text, public.delivery_status, text, text, text, jsonb, timestamptz
) to service_role;

revoke all on function public.create_rider_link(uuid, text, integer) from public;
grant execute on function public.create_rider_link(uuid, text, integer) to authenticated, service_role;

revoke all on function public.claim_rider_link(uuid) from public;
grant execute on function public.claim_rider_link(uuid) to anon, authenticated;

revoke all on function public.track_delivery(uuid) from public;
grant execute on function public.track_delivery(uuid) to anon, authenticated;

commit;
