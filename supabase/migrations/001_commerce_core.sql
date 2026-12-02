-- ============================================================================
-- 001_commerce_core.sql
-- Catalog, orders, GST billing, gapless invoice numbers, RLS, Realtime.
-- Target: Supabase Postgres 15+.
-- ============================================================================

begin;

create extension if not exists pgcrypto;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to anon, authenticated, service_role;

-- ─────────────────────────────── Enums ─────────────────────────────────────

create type public.order_channel as enum ('website', 'walk_in_pos', 'zomato', 'swiggy');
create type public.gst_liability as enum ('merchant', 'aggregator_section_9_5');
create type public.order_status as enum (
  'draft', 'placed', 'accepted', 'preparing', 'ready', 'dispatched', 'completed', 'cancelled'
);
create type public.order_item_status as enum ('queued', 'preparing', 'ready', 'served', 'cancelled');
create type public.payment_status as enum ('unpaid', 'partially_paid', 'paid', 'refunded', 'failed');
create type public.staff_role as enum ('owner', 'manager', 'cashier', 'kitchen', 'rider', 'accountant');
create type public.item_kind as enum ('goods', 'service');
create type public.invoice_status as enum ('draft', 'finalized');

-- ─────────────────────────────── Outlets ───────────────────────────────────

create table public.outlets (
  id                        uuid primary key default gen_random_uuid(),
  slug                      text not null unique,
  legal_name                text not null,
  display_name              text not null,
  gstin                     text,
  state_code                text not null default '29',
  address                   jsonb not null default '{}'::jsonb,
  phone                     text,
  email                     text,
  timezone                  text not null default 'Asia/Kolkata',
  currency                  char(3) not null default 'INR',
  invoice_prefix            text not null default 'INV',
  credit_note_prefix        text not null default 'CN',
  fiscal_year_start_month   smallint not null default 4,
  round_off_enabled         boolean not null default true,
  is_active                 boolean not null default true,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint outlets_gstin_format check (
    gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  constraint outlets_state_code_format check (state_code ~ '^[0-9]{2}$'),
  constraint outlets_invoice_prefix_format check (invoice_prefix ~ '^[A-Z0-9]{2,8}$'),
  constraint outlets_credit_note_prefix_format check (credit_note_prefix ~ '^[A-Z0-9]{2,8}$'),
  constraint outlets_fiscal_month_range check (fiscal_year_start_month between 1 and 12)
);

create index outlets_active_idx on public.outlets (is_active) where is_active;

-- ─────────────────────────────── Staff ─────────────────────────────────────

create table public.staff (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  outlet_id     uuid not null references public.outlets(id) on delete cascade,
  role          public.staff_role not null default 'cashier',
  display_name  text not null,
  phone         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index staff_outlet_idx on public.staff (outlet_id);
create index staff_user_idx on public.staff (user_id);
create index staff_outlet_active_idx on public.staff (outlet_id, is_active) where is_active;

-- ─────────────────────────────── Tax ───────────────────────────────────────

create table public.tax_rates (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  label       text not null,
  rate_bps    integer not null,
  cess_bps    integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint tax_rates_rate_range check (rate_bps between 0 and 5000),
  constraint tax_rates_cess_range check (cess_bps between 0 and 5000)
);

insert into public.tax_rates (code, label, rate_bps, cess_bps) values
  ('GST_0',  'GST 0%',  0,    0),
  ('GST_5',  'GST 5%',  500,  0),
  ('GST_12', 'GST 12%', 1200, 0),
  ('GST_18', 'GST 18%', 1800, 0),
  ('GST_28', 'GST 28%', 2800, 0)
on conflict (code) do nothing;

-- ─────────────────────────────── Catalog ───────────────────────────────────

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  outlet_id   uuid not null references public.outlets(id) on delete cascade,
  name        text not null,
  slug        text not null,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (outlet_id, slug),
  unique (id, outlet_id)
);

create index categories_outlet_idx on public.categories (outlet_id);
create index categories_outlet_active_idx on public.categories (outlet_id, is_active);

create table public.catalog_items (
  id                  uuid primary key default gen_random_uuid(),
  outlet_id           uuid not null references public.outlets(id) on delete cascade,
  category_id         uuid not null,
  kind                public.item_kind not null default 'service',
  name                text not null,
  slug                text not null,
  description         text,
  hsn_sac_code        text not null,
  tax_rate_id         uuid not null references public.tax_rates(id) on delete restrict,
  price_includes_tax  boolean not null default true,
  base_price_paise    bigint not null default 0,
  image_key           text,
  is_published        boolean not null default true,
  is_active           boolean not null default true,
  sort_order          integer not null default 0,
  metadata            jsonb not null default '{}'::jsonb,
  deleted_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (outlet_id, slug),
  constraint catalog_items_hsn_format check (hsn_sac_code ~ '^[0-9]{4,8}$'),
  constraint catalog_items_price_non_negative check (base_price_paise >= 0),
  constraint catalog_items_category_outlet_fk
    foreign key (category_id, outlet_id)
    references public.categories (id, outlet_id)
    on delete restrict
);

create index catalog_items_outlet_idx on public.catalog_items (outlet_id);
create index catalog_items_category_idx on public.catalog_items (category_id);
create index catalog_items_tax_rate_idx on public.catalog_items (tax_rate_id);
create index catalog_items_public_idx
  on public.catalog_items (outlet_id, sort_order)
  where is_published and is_active and deleted_at is null;

create table public.catalog_variants (
  id          uuid primary key default gen_random_uuid(),
  item_id     uuid not null references public.catalog_items(id) on delete cascade,
  name        text not null,
  sku         text,
  price_paise bigint,
  is_default  boolean not null default false,
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (item_id, name),
  unique (item_id, sku),
  constraint catalog_variants_price_non_negative check (price_paise is null or price_paise >= 0)
);

create index catalog_variants_item_idx on public.catalog_variants (item_id);

create table public.modifier_groups (
  id          uuid primary key default gen_random_uuid(),
  outlet_id   uuid not null references public.outlets(id) on delete cascade,
  name        text not null,
  min_select  integer not null default 0,
  max_select  integer not null default 1,
  is_required boolean not null default false,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint modifier_groups_selection_range check (min_select >= 0 and max_select >= min_select)
);

create index modifier_groups_outlet_idx on public.modifier_groups (outlet_id);

create table public.modifiers (
  id                 uuid primary key default gen_random_uuid(),
  group_id           uuid not null references public.modifier_groups(id) on delete cascade,
  name               text not null,
  price_delta_paise  bigint not null default 0,
  is_active          boolean not null default true,
  sort_order         integer not null default 0,
  created_at         timestamptz not null default now()
);

create index modifiers_group_idx on public.modifiers (group_id);

create table public.catalog_item_modifier_groups (
  item_id    uuid not null references public.catalog_items(id) on delete cascade,
  group_id   uuid not null references public.modifier_groups(id) on delete cascade,
  sort_order integer not null default 0,
  primary key (item_id, group_id)
);

create index catalog_item_modifier_groups_group_idx
  on public.catalog_item_modifier_groups (group_id);

-- ─────────────────────────────── Orders ────────────────────────────────────

create table public.orders (
  id                    uuid primary key default gen_random_uuid(),
  outlet_id             uuid not null references public.outlets(id) on delete restrict,
  order_number          bigint generated always as identity,
  channel               public.order_channel not null,
  status                public.order_status not null default 'placed',
  gst_liability         public.gst_liability not null default 'merchant',
  place_of_supply_state text not null,
  customer_user_id      uuid references auth.users(id) on delete set null,
  customer_name         text,
  customer_phone        text,
  customer_gstin        text,
  delivery_address      jsonb,
  subtotal_paise        bigint not null default 0,
  discount_paise        bigint not null default 0,
  taxable_paise         bigint not null default 0,
  cgst_paise            bigint not null default 0,
  sgst_paise            bigint not null default 0,
  igst_paise            bigint not null default 0,
  cess_paise            bigint not null default 0,
  round_off_paise       bigint not null default 0,
  total_paise           bigint not null default 0,
  payment_status        public.payment_status not null default 'unpaid',
  client_request_id     uuid not null,
  tracking_token        uuid not null default gen_random_uuid(),
  invoice_id            uuid,
  notes                 text,
  aggregator_order_ref  text,
  aggregator_gstin      text,
  placed_at             timestamptz not null default now(),
  accepted_at           timestamptz,
  ready_at              timestamptz,
  completed_at          timestamptz,
  cancelled_at          timestamptz,
  cancel_reason         text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (outlet_id, client_request_id),
  unique (tracking_token),
  constraint orders_amounts_non_negative check (
    subtotal_paise >= 0 and discount_paise >= 0 and taxable_paise >= 0 and
    cgst_paise >= 0 and sgst_paise >= 0 and igst_paise >= 0 and cess_paise >= 0 and
    total_paise >= 0
  ),
  constraint orders_gst_liability_matches_channel check (
    (gst_liability = 'aggregator_section_9_5' and channel in ('zomato', 'swiggy'))
    or
    (gst_liability = 'merchant' and channel in ('website', 'walk_in_pos'))
  )
);

create index orders_outlet_placed_idx on public.orders (outlet_id, placed_at desc);
create index orders_outlet_status_idx on public.orders (outlet_id, status);
create index orders_customer_idx on public.orders (customer_user_id) where customer_user_id is not null;
create index orders_payment_status_idx on public.orders (outlet_id, payment_status);
create index orders_invoice_idx on public.orders (invoice_id) where invoice_id is not null;
create index orders_tracking_idx on public.orders (tracking_token);

create table public.order_items (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders(id) on delete cascade,
  outlet_id           uuid not null references public.outlets(id) on delete restrict,
  catalog_item_id     uuid references public.catalog_items(id) on delete set null,
  variant_id          uuid references public.catalog_variants(id) on delete set null,
  name_snapshot       text not null,
  sku_snapshot        text,
  hsn_sac_code        text not null,
  kind                public.item_kind not null,
  quantity            numeric(10, 3) not null,
  unit_price_paise    bigint not null,
  modifiers_snapshot  jsonb not null default '[]'::jsonb,
  gross_paise         bigint not null,
  discount_paise      bigint not null default 0,
  taxable_paise       bigint not null,
  tax_rate_bps        integer not null,
  cess_rate_bps       integer not null default 0,
  price_includes_tax  boolean not null,
  cgst_paise          bigint not null default 0,
  sgst_paise          bigint not null default 0,
  igst_paise          bigint not null default 0,
  cess_paise          bigint not null default 0,
  total_paise         bigint not null,
  status              public.order_item_status not null default 'queued',
  kitchen_station     text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint order_items_quantity_positive check (quantity > 0),
  constraint order_items_amounts_non_negative check (
    unit_price_paise >= 0 and gross_paise >= 0 and discount_paise >= 0 and
    taxable_paise >= 0 and cgst_paise >= 0 and sgst_paise >= 0 and
    igst_paise >= 0 and cess_paise >= 0 and total_paise >= 0
  )
);

create index order_items_order_idx on public.order_items (order_id);
create index order_items_outlet_idx on public.order_items (outlet_id);
create index order_items_status_idx on public.order_items (outlet_id, status);
create index order_items_catalog_idx on public.order_items (catalog_item_id) where catalog_item_id is not null;
create index order_items_variant_idx on public.order_items (variant_id) where variant_id is not null;

create table public.order_status_history (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  from_status public.order_status,
  to_status   public.order_status not null,
  changed_by  uuid references public.staff(id) on delete set null,
  reason      text,
  created_at  timestamptz not null default now()
);

create index order_status_history_order_idx on public.order_status_history (order_id, created_at);

create table public.order_item_status_events (
  id            bigint generated always as identity primary key,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  from_status   public.order_item_status,
  to_status     public.order_item_status not null,
  changed_by    uuid references public.staff(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index order_item_status_events_item_idx
  on public.order_item_status_events (order_item_id, created_at);

-- ─────────────────────────────── Invoices ──────────────────────────────────

create table public.invoices (
  id                    uuid primary key default gen_random_uuid(),
  outlet_id             uuid not null references public.outlets(id) on delete restrict,
  order_id              uuid not null unique references public.orders(id) on delete restrict,
  invoice_number        text not null,
  fiscal_year           text not null,
  sequence_no           bigint not null,
  status                public.invoice_status not null default 'finalized',
  issued_at             timestamptz not null default now(),
  place_of_supply_state text not null,
  gst_liability         public.gst_liability not null,
  buyer_name            text,
  buyer_gstin           text,
  buyer_address         jsonb,
  subtotal_paise        bigint not null,
  discount_paise        bigint not null default 0,
  taxable_paise         bigint not null,
  cgst_paise            bigint not null default 0,
  sgst_paise            bigint not null default 0,
  igst_paise            bigint not null default 0,
  cess_paise            bigint not null default 0,
  round_off_paise       bigint not null default 0,
  total_paise           bigint not null,
  tax_breakup           jsonb not null default '[]'::jsonb,
  created_by            uuid references public.staff(id) on delete set null,
  created_at            timestamptz not null default now(),
  unique (outlet_id, invoice_number),
  unique (outlet_id, fiscal_year, sequence_no),
  constraint invoices_sequence_positive check (sequence_no > 0)
);

create index invoices_outlet_issued_idx on public.invoices (outlet_id, issued_at desc);
create index invoices_order_idx on public.invoices (order_id);
create index invoices_created_by_idx on public.invoices (created_by) where created_by is not null;

create table public.invoice_items (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references public.invoices(id) on delete restrict,
  order_item_id   uuid,
  name_snapshot   text not null,
  hsn_sac_code    text not null,
  quantity        numeric(10, 3) not null,
  unit_price_paise bigint not null,
  taxable_paise   bigint not null,
  tax_rate_bps    integer not null,
  cess_rate_bps   integer not null default 0,
  cgst_paise      bigint not null default 0,
  sgst_paise      bigint not null default 0,
  igst_paise      bigint not null default 0,
  cess_paise      bigint not null default 0,
  total_paise     bigint not null
);

create index invoice_items_invoice_idx on public.invoice_items (invoice_id);

create table public.credit_notes (
  id                  uuid primary key default gen_random_uuid(),
  outlet_id           uuid not null references public.outlets(id) on delete restrict,
  invoice_id          uuid not null references public.invoices(id) on delete restrict,
  credit_note_number  text not null,
  fiscal_year         text not null,
  sequence_no         bigint not null,
  reason              text not null,
  taxable_paise       bigint not null,
  cgst_paise          bigint not null default 0,
  sgst_paise          bigint not null default 0,
  igst_paise          bigint not null default 0,
  cess_paise          bigint not null default 0,
  total_paise         bigint not null,
  issued_at           timestamptz not null default now(),
  created_by          uuid references public.staff(id) on delete set null,
  unique (outlet_id, credit_note_number),
  unique (outlet_id, fiscal_year, sequence_no),
  constraint credit_notes_sequence_positive check (sequence_no > 0)
);

create index credit_notes_invoice_idx on public.credit_notes (invoice_id);
create index credit_notes_outlet_idx on public.credit_notes (outlet_id, issued_at desc);

create table public.credit_note_items (
  id            uuid primary key default gen_random_uuid(),
  credit_note_id uuid not null references public.credit_notes(id) on delete restrict,
  invoice_item_id uuid,
  name_snapshot text not null,
  hsn_sac_code  text not null,
  quantity      numeric(10, 3) not null,
  unit_price_paise bigint not null,
  taxable_paise bigint not null,
  tax_rate_bps  integer not null,
  cgst_paise    bigint not null default 0,
  sgst_paise    bigint not null default 0,
  igst_paise    bigint not null default 0,
  cess_paise    bigint not null default 0,
  total_paise   bigint not null
);

create index credit_note_items_note_idx on public.credit_note_items (credit_note_id);

create table public.einvoice_records (
  id          uuid primary key default gen_random_uuid(),
  invoice_id  uuid not null unique references public.invoices(id) on delete restrict,
  irn         text not null,
  ack_no      text,
  ack_date    timestamptz,
  signed_qr   text,
  raw         jsonb,
  created_at  timestamptz not null default now()
);

alter table public.orders
  add constraint orders_invoice_fk
  foreign key (invoice_id) references public.invoices(id) on delete restrict;

-- ─────────────────────── Internal counters and guards ──────────────────────

create table app.document_counters (
  outlet_id   uuid not null references public.outlets(id) on delete cascade,
  doc_type    text not null,
  fiscal_year text not null,
  last_number bigint not null default 0,
  primary key (outlet_id, doc_type, fiscal_year),
  constraint document_counters_type check (doc_type in ('invoice', 'credit_note'))
);

create table app.idempotency_keys (
  scope        text not null,
  key          text not null,
  request_hash text not null,
  status       text not null default 'in_progress',
  response     jsonb,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '24 hours',
  primary key (scope, key),
  constraint idempotency_status check (status in ('in_progress', 'completed'))
);

create index idempotency_expiry_idx on app.idempotency_keys (expires_at);

create table app.rate_limit_counters (
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (bucket, window_start)
);

create index rate_limit_window_idx on app.rate_limit_counters (window_start);

create table app.order_transitions (
  from_status public.order_status not null,
  to_status   public.order_status not null,
  primary key (from_status, to_status)
);

insert into app.order_transitions (from_status, to_status) values
  ('draft', 'placed'), ('draft', 'cancelled'),
  ('placed', 'accepted'), ('placed', 'cancelled'),
  ('accepted', 'preparing'), ('accepted', 'cancelled'),
  ('preparing', 'ready'), ('preparing', 'cancelled'),
  ('ready', 'dispatched'), ('ready', 'completed'), ('ready', 'cancelled'),
  ('dispatched', 'completed')
on conflict do nothing;

create table app.order_item_transitions (
  from_status public.order_item_status not null,
  to_status   public.order_item_status not null,
  primary key (from_status, to_status)
);

insert into app.order_item_transitions (from_status, to_status) values
  ('queued', 'preparing'), ('queued', 'cancelled'),
  ('preparing', 'ready'), ('preparing', 'cancelled'),
  ('ready', 'served'), ('ready', 'cancelled')
on conflict do nothing;

-- ───────────────────────────── Helper functions ────────────────────────────

create or replace function app.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function app.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.staff s
    where s.user_id = auth.uid() and s.is_active
  );
$$;

create or replace function app.current_staff_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id from public.staff s
  where s.user_id = auth.uid() and s.is_active
  limit 1;
$$;

create or replace function app.current_outlet_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.outlet_id from public.staff s
  where s.user_id = auth.uid() and s.is_active
  limit 1;
$$;

create or replace function app.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case s.role
      when 'owner' then true
      when 'manager' then p_permission not in ('settings.security', 'settings.manage')
      when 'cashier' then p_permission in (
        'orders.create', 'orders.read', 'payments.collect', 'payments.read',
        'catalog.read', 'kds.read'
      )
      when 'kitchen' then p_permission in ('orders.read', 'kds.read', 'kds.manage', 'catalog.read')
      when 'accountant' then p_permission in (
        'orders.read', 'billing.read', 'billing.invoice', 'billing.credit_note',
        'payments.read', 'payroll.read', 'expenses.read', 'reports.read'
      )
      when 'rider' then p_permission in ('delivery.read', 'delivery.update')
      else false
    end
    from public.staff s
    where s.user_id = auth.uid() and s.is_active
    limit 1
  ), false);
$$;

create or replace function app.is_public_item(p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.catalog_items i
    where i.id = p_item
      and i.is_published and i.is_active and i.deleted_at is null
  );
$$;

create or replace function app.can_read_order(p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order
      and (
        o.customer_user_id = auth.uid()
        or (app.is_active_staff() and o.outlet_id = app.current_outlet_id())
      )
  );
$$;

create or replace function app.fiscal_year_start_year(p_outlet uuid, p_at timestamptz default now())
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_timezone text;
  v_start_month smallint;
  v_local_date date;
  v_year int;
  v_month int;
begin
  select o.timezone, o.fiscal_year_start_month
    into v_timezone, v_start_month
  from public.outlets o where o.id = p_outlet;

  if v_timezone is null then
    raise exception 'outlet_not_found:%', p_outlet using errcode = '22023';
  end if;

  v_local_date := (p_at at time zone v_timezone)::date;
  v_year := extract(year from v_local_date)::int;
  v_month := extract(month from v_local_date)::int;

  if v_month < v_start_month then
    v_year := v_year - 1;
  end if;

  return v_year::text;
end;
$$;

create or replace function app.fiscal_year_label(p_outlet uuid, p_at timestamptz default now())
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start_year int;
begin
  v_start_year := app.fiscal_year_start_year(p_outlet, p_at)::int;
  return v_start_year::text || '-' || lpad(((v_start_year + 1) % 100)::text, 2, '0');
end;
$$;

/**
 * Gapless allocator. A SEQUENCE would burn a number on rollback; this counter
 * row is updated inside the invoice transaction, so it rolls back with it.
 */
create or replace function app.allocate_document_number(
  p_outlet uuid,
  p_doc_type text,
  p_fiscal_year text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sequence bigint;
begin
  insert into app.document_counters (outlet_id, doc_type, fiscal_year, last_number)
  values (p_outlet, p_doc_type, p_fiscal_year, 1)
  on conflict (outlet_id, doc_type, fiscal_year)
  do update set last_number = app.document_counters.last_number + 1
  returning last_number into v_sequence;

  return v_sequence;
end;
$$;

/**
 * Integer-only GST split. Mirror of splitLineTax() in TypeScript.
 * p_intra_state true  -> CGST + SGST
 * p_intra_state false -> IGST
 */
create or replace function app.split_line_tax(
  p_gross bigint,
  p_rate_bps integer,
  p_cess_bps integer,
  p_inclusive boolean,
  p_intra_state boolean,
  out taxable_paise bigint,
  out cgst_paise bigint,
  out sgst_paise bigint,
  out igst_paise bigint,
  out cess_paise bigint,
  out total_paise bigint
)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_taxable bigint;
  v_cess bigint;
  v_gst bigint;
  v_cgst bigint;
begin
  if p_gross < 0 then
    raise exception 'gross cannot be negative' using errcode = '22023';
  end if;

  if p_inclusive then
    v_taxable := round(p_gross::numeric * 10000 / (10000 + p_rate_bps + p_cess_bps))::bigint;
    v_cess := round(v_taxable::numeric * p_cess_bps / 10000)::bigint;
    v_gst := p_gross - v_taxable - v_cess;
  else
    v_taxable := p_gross;
    v_cess := round(p_gross::numeric * p_cess_bps / 10000)::bigint;
    v_gst := round(p_gross::numeric * p_rate_bps / 10000)::bigint;
  end if;

  if p_intra_state then
    v_cgst := v_gst / 2;
    cgst_paise := v_cgst;
    sgst_paise := v_gst - v_cgst;
    igst_paise := 0;
  else
    cgst_paise := 0;
    sgst_paise := 0;
    igst_paise := v_gst;
  end if;

  taxable_paise := v_taxable;
  cess_paise := v_cess;
  total_paise := case when p_inclusive then p_gross else p_gross + v_gst + v_cess end;
end;
$$;

-- ─────────────────────── Immutability and append-only ──────────────────────

create or replace function app.prevent_finalized_invoice_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalized' then
      raise exception
        'invoice % is finalized and immutable; issue a credit note instead',
        old.invoice_number
        using errcode = '23514';
    end if;
    return old;
  end if;

  if old.status = 'finalized' then
    raise exception
      'invoice % is finalized and immutable; issue a credit note instead',
      old.invoice_number
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function app.prevent_append_only_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception
    '% is append-only; corrections must be a new linked document',
    tg_table_name
    using errcode = '23514';
end;
$$;

create trigger invoices_immutable
  before update or delete on public.invoices
  for each row execute function app.prevent_finalized_invoice_mutation();

create trigger invoice_items_immutable
  before update or delete on public.invoice_items
  for each row execute function app.prevent_append_only_mutation();

create trigger credit_notes_immutable
  before update or delete on public.credit_notes
  for each row execute function app.prevent_append_only_mutation();

create trigger credit_note_items_immutable
  before update or delete on public.credit_note_items
  for each row execute function app.prevent_append_only_mutation();

create trigger einvoice_records_immutable
  before update or delete on public.einvoice_records
  for each row execute function app.prevent_append_only_mutation();

-- ───────────────────────────── Order commands ──────────────────────────────

/*
 * Shared implementation for staff sales and customer storefront orders.
 * Authorisation is done by the public wrappers below; this function assumes
 * the caller has already decided that the actor may create the order.
 * Not granted to any role.
 */
create or replace function app.create_order_impl(
  p_outlet uuid,
  p_channel public.order_channel,
  p_lines jsonb,
  p_client_request uuid,
  p_customer jsonb,
  p_place_of_supply text,
  p_notes text,
  p_actor uuid,
  p_published_only boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_existing uuid;
  v_outlet public.outlets;
  v_line jsonb;
  v_item public.catalog_items;
  v_variant public.catalog_variants;
  v_tax public.tax_rates;
  v_mod_ids uuid[];
  v_mods jsonb;
  v_mod_sum bigint;
  v_qty numeric;
  v_unit bigint;
  v_gross bigint;
  v_taxable bigint;
  v_cgst bigint;
  v_sgst bigint;
  v_igst bigint;
  v_cess bigint;
  v_total bigint;
  v_tax_rate integer;
  v_cess_rate integer;
  v_liability public.gst_liability;
  v_intra boolean;
  v_place text;
  v_subtotal bigint := 0;
  v_sum_taxable bigint := 0;
  v_sum_cgst bigint := 0;
  v_sum_sgst bigint := 0;
  v_sum_igst bigint := 0;
  v_sum_cess bigint := 0;
  v_round bigint := 0;
  v_grand_total bigint;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'empty_order' using errcode = '22023';
  end if;

  select o.id into v_existing
  from public.orders o
  where o.outlet_id = p_outlet and o.client_request_id = p_client_request;

  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_outlet from public.outlets o where o.id = p_outlet;
  if not found then
    raise exception 'outlet_not_found' using errcode = '22023';
  end if;

  v_liability := case
    when p_channel in ('zomato', 'swiggy') then 'aggregator_section_9_5'::public.gst_liability
    else 'merchant'::public.gst_liability
  end;

  v_place := coalesce(p_place_of_supply, v_outlet.state_code);
  v_intra := (v_place = v_outlet.state_code);

  insert into public.orders (
    outlet_id, channel, gst_liability, place_of_supply_state,
    customer_user_id, customer_name, customer_phone, customer_gstin,
    delivery_address, client_request_id, notes, aggregator_order_ref, aggregator_gstin
  ) values (
    p_outlet, p_channel, v_liability, v_place,
    p_actor,
    nullif(p_customer ->> 'name', ''),
    nullif(p_customer ->> 'phone', ''),
    nullif(p_customer ->> 'gstin', ''),
    case when p_customer ? 'address' then p_customer -> 'address' else null end,
    p_client_request,
    p_notes,
    nullif(p_customer ->> 'aggregatorOrderRef', ''),
    nullif(p_customer ->> 'aggregatorGstin', '')
  )
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_lines)
  loop
    select * into v_item
    from public.catalog_items i
    where i.id = (v_line ->> 'item_id')::uuid
      and i.outlet_id = p_outlet
      and i.is_active
      and (not p_published_only or i.is_published)
      and i.deleted_at is null;

    if not found then
      raise exception 'item_not_found:%', v_line ->> 'item_id' using errcode = '22023';
    end if;

    select * into v_tax from public.tax_rates t where t.id = v_item.tax_rate_id;

    v_qty := coalesce((v_line ->> 'quantity')::numeric, 1);
    if v_qty <= 0 then
      raise exception 'invalid_quantity' using errcode = '22023';
    end if;

    v_unit := v_item.base_price_paise;
    v_variant := null;

    if nullif(v_line ->> 'variant_id', '') is not null then
      select * into v_variant
      from public.catalog_variants v
      where v.id = (v_line ->> 'variant_id')::uuid
        and v.item_id = v_item.id
        and v.is_active;

      if found and v_variant.price_paise is not null then
        v_unit := v_variant.price_paise;
      end if;
    end if;

    select coalesce(array_agg(distinct x::uuid), '{}'::uuid[])
      into v_mod_ids
    from jsonb_array_elements_text(coalesce(v_line -> 'modifier_ids', '[]'::jsonb)) as t(x);

    v_mods := '[]'::jsonb;
    v_mod_sum := 0;

    if coalesce(array_length(v_mod_ids, 1), 0) > 0 then
      select
        coalesce(jsonb_agg(
          jsonb_build_object(
            'id', m.id,
            'name', m.name,
            'priceDeltaPaise', m.price_delta_paise
          ) order by m.sort_order, m.name
        ), '[]'::jsonb),
        coalesce(sum(m.price_delta_paise), 0)
      into v_mods, v_mod_sum
      from public.modifiers m
      join public.modifier_groups g on g.id = m.group_id
      join public.catalog_item_modifier_groups j on j.group_id = g.id and j.item_id = v_item.id
      where m.id = any(v_mod_ids)
        and m.is_active
        and g.is_active;

      if jsonb_array_length(v_mods) <> array_length(v_mod_ids, 1) then
        raise exception 'invalid_modifier_selection' using errcode = '22023';
      end if;

      v_unit := v_unit + v_mod_sum;
    end if;

    v_gross := round(v_unit * v_qty)::bigint;

    if v_liability = 'merchant' then
      select taxable_paise, cgst_paise, sgst_paise, igst_paise, cess_paise, total_paise
        into v_taxable, v_cgst, v_sgst, v_igst, v_cess, v_total
      from app.split_line_tax(v_gross, v_tax.rate_bps, v_tax.cess_bps, v_item.price_includes_tax, v_intra);
      v_tax_rate := v_tax.rate_bps;
      v_cess_rate := v_tax.cess_bps;
    else
      -- Section 9(5): value is recorded, tax is zero, aggregator remits.
      select taxable_paise, cgst_paise, sgst_paise, igst_paise, cess_paise, total_paise
        into v_taxable, v_cgst, v_sgst, v_igst, v_cess, v_total
      from app.split_line_tax(v_gross, 0, 0, true, v_intra);
      v_tax_rate := 0;
      v_cess_rate := 0;
    end if;

    insert into public.order_items (
      order_id, outlet_id, catalog_item_id, variant_id,
      name_snapshot, sku_snapshot, hsn_sac_code, kind,
      quantity, unit_price_paise, modifiers_snapshot, gross_paise, discount_paise,
      taxable_paise, tax_rate_bps, cess_rate_bps, price_includes_tax,
      cgst_paise, sgst_paise, igst_paise, cess_paise, total_paise,
      status, notes
    ) values (
      v_order_id, p_outlet, v_item.id, v_variant.id,
      v_item.name, v_variant.sku, v_item.hsn_sac_code, v_item.kind,
      v_qty, v_unit, v_mods, v_gross, 0,
      v_taxable, v_tax_rate, v_cess_rate, v_item.price_includes_tax,
      v_cgst, v_sgst, v_igst, v_cess, v_total,
      'queued', nullif(v_line ->> 'notes', '')
    );

    v_subtotal := v_subtotal + v_total;
    v_sum_taxable := v_sum_taxable + v_taxable;
    v_sum_cgst := v_sum_cgst + v_cgst;
    v_sum_sgst := v_sum_sgst + v_sgst;
    v_sum_igst := v_sum_igst + v_igst;
    v_sum_cess := v_sum_cess + v_cess;
  end loop;

  v_grand_total := v_subtotal;

  if v_outlet.round_off_enabled then
    v_round := (((v_grand_total + 50) / 100) * 100) - v_grand_total;
    v_grand_total := v_grand_total + v_round;
  end if;

  update public.orders
  set subtotal_paise = v_subtotal,
      taxable_paise = v_sum_taxable,
      cgst_paise = v_sum_cgst,
      sgst_paise = v_sum_sgst,
      igst_paise = v_sum_igst,
      cess_paise = v_sum_cess,
      round_off_paise = v_round,
      total_paise = v_grand_total,
      updated_at = now()
  where id = v_order_id;

  insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
  values (v_order_id, null, 'placed', app.current_staff_id(), 'created');

  return v_order_id;
end;
$$;

revoke all on function app.create_order_impl(
  uuid, public.order_channel, jsonb, uuid, jsonb, text, text, uuid, boolean
) from public;

/** Cashier / manager sale. Recomputes every price and tax server-side. */
create or replace function public.create_order(
  p_outlet uuid,
  p_channel public.order_channel,
  p_lines jsonb,
  p_client_request uuid,
  p_customer jsonb default '{}'::jsonb,
  p_place_of_supply text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if app.current_outlet_id() is distinct from p_outlet then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  if not app.has_permission('orders.create') then
    raise exception 'forbidden: orders.create' using errcode = '42501';
  end if;

  return app.create_order_impl(
    p_outlet, p_channel, p_lines, p_client_request, p_customer,
    p_place_of_supply, p_notes, auth.uid(), false
  );
end;
$$;

/**
 * Storefront checkout. Anyone may call it (guest or signed-in customer), but
 * only published items are sellable and the channel is forced to `website`.
 * Rate limiting is applied by the caller before invoking this function.
 */
create or replace function public.place_customer_order(
  p_outlet uuid,
  p_lines jsonb,
  p_client_request uuid,
  p_customer jsonb default '{}'::jsonb,
  p_place_of_supply text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_result jsonb;
begin
  if p_client_request is null then
    raise exception 'client_request_id_required' using errcode = '22023';
  end if;

  if not exists (select 1 from public.outlets o where o.id = p_outlet and o.is_active) then
    raise exception 'outlet_not_found' using errcode = '22023';
  end if;

  v_order_id := app.create_order_impl(
    p_outlet, 'website', p_lines, p_client_request, p_customer,
    p_place_of_supply, p_notes, auth.uid(), true
  );

  select jsonb_build_object(
    'order_id', o.id,
    'order_number', o.order_number,
    'status', o.status,
    'payment_status', o.payment_status,
    'total_paise', o.total_paise,
    'tracking_token', o.tracking_token,
    'placed_at', o.placed_at
  )
  into v_result
  from public.orders o
  where o.id = v_order_id;

  return v_result;
end;
$$;

create or replace function public.transition_order(
  p_order uuid,
  p_next public.order_status,
  p_reason text default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_old_status public.order_status;
begin
  select * into v_order from public.orders o where o.id = p_order for update;
  if not found then
    raise exception 'order_not_found' using errcode = '22023';
  end if;

  if not app.is_active_staff() or v_order.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not exists (
    select 1 from app.order_transitions t
    where t.from_status = v_order.status and t.to_status = p_next
  ) then
    raise exception 'invalid_transition:%->%', v_order.status, p_next using errcode = '22023';
  end if;

  v_old_status := v_order.status;

  update public.orders
  set status = p_next,
      accepted_at = case when p_next = 'accepted' then now() else accepted_at end,
      ready_at = case when p_next = 'ready' then now() else ready_at end,
      completed_at = case when p_next = 'completed' then now() else completed_at end,
      cancelled_at = case when p_next = 'cancelled' then now() else cancelled_at end,
      cancel_reason = case when p_next = 'cancelled' then p_reason else cancel_reason end,
      updated_at = now()
  where id = p_order
  returning * into v_order;

  insert into public.order_status_history (order_id, from_status, to_status, changed_by, reason)
  values (p_order, v_old_status, p_next, app.current_staff_id(), p_reason);

  return v_order;
end;
$$;

create or replace function public.set_order_item_status(
  p_item uuid,
  p_status public.order_item_status
)
returns public.order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.order_items;
  v_order_status public.order_status;
  v_old public.order_item_status;
begin
  select * into v_item from public.order_items i where i.id = p_item for update;
  if not found then
    raise exception 'order_item_not_found' using errcode = '22023';
  end if;

  if not app.is_active_staff() or v_item.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('kds.manage') and not app.has_permission('orders.create') then
    raise exception 'forbidden: kds.manage' using errcode = '42501';
  end if;

  if not exists (
    select 1 from app.order_item_transitions t
    where t.from_status = v_item.status and t.to_status = p_status
  ) then
    raise exception 'invalid_item_transition:%->%', v_item.status, p_status using errcode = '22023';
  end if;

  v_old := v_item.status;

  update public.order_items
  set status = p_status, updated_at = now()
  where id = p_item
  returning * into v_item;

  insert into public.order_item_status_events (order_item_id, from_status, to_status, changed_by)
  values (p_item, v_old, p_status, app.current_staff_id());

  select o.status into v_order_status from public.orders o where o.id = v_item.order_id;

  if p_status = 'preparing' and v_order_status = 'accepted' then
    perform public.transition_order(v_item.order_id, 'preparing', 'item started');
  end if;

  if p_status in ('ready', 'served')
     and v_order_status in ('accepted', 'preparing')
     and not exists (
       select 1 from public.order_items i
       where i.order_id = v_item.order_id
         and i.status not in ('ready', 'served', 'cancelled')
     )
  then
    perform public.transition_order(v_item.order_id, 'ready', 'all items ready');
  end if;

  return v_item;
end;
$$;

-- ───────────────────────────── Billing commands ────────────────────────────

create or replace function public.issue_invoice(p_order uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_outlet public.outlets;
  v_fy_start text;
  v_fy_label text;
  v_seq bigint;
  v_number text;
  v_invoice_id uuid;
  v_breakup jsonb;
begin
  select * into v_order from public.orders o where o.id = p_order for update;
  if not found then
    raise exception 'order_not_found' using errcode = '22023';
  end if;

  if not app.is_active_staff() or v_order.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('billing.invoice') then
    raise exception 'forbidden: billing.invoice' using errcode = '42501';
  end if;

  if v_order.invoice_id is not null then
    return v_order.invoice_id;
  end if;

  if v_order.status in ('draft', 'cancelled') then
    raise exception 'order_not_invoiceable:%', v_order.status using errcode = '22023';
  end if;

  select * into v_outlet from public.outlets o where o.id = v_order.outlet_id;

  v_fy_start := app.fiscal_year_start_year(v_order.outlet_id, now());
  v_fy_label := app.fiscal_year_label(v_order.outlet_id, now());
  v_seq := app.allocate_document_number(v_order.outlet_id, 'invoice', v_fy_label);
  v_number := v_outlet.invoice_prefix || '-' || v_fy_start || '-' || lpad(v_seq::text, 4, '0');

  select coalesce(jsonb_agg(jsonb_build_object(
      'rateBps', rate_bps,
      'taxablePaise', taxable,
      'cgstPaise', cgst,
      'sgstPaise', sgst,
      'igstPaise', igst,
      'cessPaise', cess
    ) order by rate_bps), '[]'::jsonb)
  into v_breakup
  from (
    select tax_rate_bps as rate_bps,
           sum(taxable_paise) as taxable,
           sum(cgst_paise) as cgst,
           sum(sgst_paise) as sgst,
           sum(igst_paise) as igst,
           sum(cess_paise) as cess
    from public.order_items
    where order_id = p_order
    group by tax_rate_bps
  ) s;

  insert into public.invoices (
    outlet_id, order_id, invoice_number, fiscal_year, sequence_no, status,
    place_of_supply_state, gst_liability,
    buyer_name, buyer_gstin, buyer_address,
    subtotal_paise, discount_paise, taxable_paise,
    cgst_paise, sgst_paise, igst_paise, cess_paise, round_off_paise, total_paise,
    tax_breakup, created_by
  ) values (
    v_order.outlet_id, p_order, v_number, v_fy_label, v_seq, 'finalized',
    v_order.place_of_supply_state, v_order.gst_liability,
    v_order.customer_name, v_order.customer_gstin, v_order.delivery_address,
    v_order.subtotal_paise, v_order.discount_paise, v_order.taxable_paise,
    v_order.cgst_paise, v_order.sgst_paise, v_order.igst_paise, v_order.cess_paise,
    v_order.round_off_paise, v_order.total_paise,
    v_breakup, app.current_staff_id()
  )
  returning id into v_invoice_id;

  insert into public.invoice_items (
    invoice_id, order_item_id, name_snapshot, hsn_sac_code, quantity,
    unit_price_paise, taxable_paise, tax_rate_bps, cess_rate_bps,
    cgst_paise, sgst_paise, igst_paise, cess_paise, total_paise
  )
  select
    v_invoice_id, i.id, i.name_snapshot, i.hsn_sac_code, i.quantity,
    i.unit_price_paise, i.taxable_paise, i.tax_rate_bps, i.cess_rate_bps,
    i.cgst_paise, i.sgst_paise, i.igst_paise, i.cess_paise, i.total_paise
  from public.order_items i
  where i.order_id = p_order;

  update public.orders set invoice_id = v_invoice_id, updated_at = now() where id = p_order;

  return v_invoice_id;
end;
$$;

create or replace function public.issue_credit_note(
  p_invoice uuid,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_outlet public.outlets;
  v_fy_start text;
  v_fy_label text;
  v_seq bigint;
  v_number text;
  v_credit_id uuid;
  v_already bigint;
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'credit_note_reason_required' using errcode = '22023';
  end if;

  select * into v_invoice from public.invoices i where i.id = p_invoice for update;
  if not found then
    raise exception 'invoice_not_found' using errcode = '22023';
  end if;

  if not app.is_active_staff() or v_invoice.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('billing.credit_note') then
    raise exception 'forbidden: billing.credit_note' using errcode = '42501';
  end if;

  select coalesce(sum(c.total_paise), 0) into v_already
  from public.credit_notes c where c.invoice_id = p_invoice;

  if v_already >= v_invoice.total_paise then
    raise exception 'invoice_already_fully_credited' using errcode = '22023';
  end if;

  select * into v_outlet from public.outlets o where o.id = v_invoice.outlet_id;

  v_fy_start := app.fiscal_year_start_year(v_invoice.outlet_id, now());
  v_fy_label := app.fiscal_year_label(v_invoice.outlet_id, now());
  v_seq := app.allocate_document_number(v_invoice.outlet_id, 'credit_note', v_fy_label);
  v_number := v_outlet.credit_note_prefix || '-' || v_fy_start || '-' || lpad(v_seq::text, 4, '0');

  insert into public.credit_notes (
    outlet_id, invoice_id, credit_note_number, fiscal_year, sequence_no, reason,
    taxable_paise, cgst_paise, sgst_paise, igst_paise, cess_paise, total_paise, created_by
  ) values (
    v_invoice.outlet_id, p_invoice, v_number, v_fy_label, v_seq, trim(p_reason),
    v_invoice.taxable_paise, v_invoice.cgst_paise, v_invoice.sgst_paise,
    v_invoice.igst_paise, v_invoice.cess_paise,
    v_invoice.total_paise - v_already, app.current_staff_id()
  )
  returning id into v_credit_id;

  insert into public.credit_note_items (
    credit_note_id, invoice_item_id, name_snapshot, hsn_sac_code, quantity,
    unit_price_paise, taxable_paise, tax_rate_bps,
    cgst_paise, sgst_paise, igst_paise, cess_paise, total_paise
  )
  select
    v_credit_id, i.id, i.name_snapshot, i.hsn_sac_code, i.quantity,
    i.unit_price_paise, i.taxable_paise, i.tax_rate_bps,
    i.cgst_paise, i.sgst_paise, i.igst_paise, i.cess_paise, i.total_paise
  from public.invoice_items i
  where i.invoice_id = p_invoice;

  return v_credit_id;
end;
$$;

create or replace function public.track_order(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', o.id,
    'order_number', o.order_number,
    'status', o.status,
    'payment_status', o.payment_status,
    'placed_at', o.placed_at,
    'total_paise', o.total_paise,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.name_snapshot,
        'quantity', i.quantity,
        'status', i.status
      ) order by i.created_at)
      from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.orders o
  where o.tracking_token = p_token;
$$;

-- ───────────────────── Idempotency and rate limiting ───────────────────────

create or replace function public.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_hits integer;
begin
  if p_limit <= 0 or p_window_seconds <= 0 then
    return false;
  end if;

  v_window := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  insert into app.rate_limit_counters (bucket, window_start, hits)
  values (p_bucket, v_window, 1)
  on conflict (bucket, window_start)
  do update set hits = app.rate_limit_counters.hits + 1
  returning hits into v_hits;

  if random() < 0.01 then
    delete from app.rate_limit_counters where window_start < now() - interval '1 day';
  end if;

  return v_hits <= p_limit;
end;
$$;

create or replace function public.claim_idempotency(
  p_scope text,
  p_key text,
  p_request_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
  v_hash text;
  v_status text;
begin
  insert into app.idempotency_keys (scope, key, request_hash)
  values (p_scope, p_key, p_request_hash)
  on conflict (scope, key) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 1 then
    return 'new';
  end if;

  select k.request_hash, k.status into v_hash, v_status
  from app.idempotency_keys k
  where k.scope = p_scope and k.key = p_key;

  if v_hash is distinct from p_request_hash then
    return 'conflict';
  end if;

  if v_status = 'completed' then
    return 'replay';
  end if;

  return 'in_progress';
end;
$$;

create or replace function public.complete_idempotency(
  p_scope text,
  p_key text,
  p_response jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  update app.idempotency_keys
  set status = 'completed', response = p_response
  where scope = p_scope and key = p_key;
$$;

-- ───────────────────────────── RLS policies ────────────────────────────────

alter table public.outlets enable row level security;
alter table public.staff enable row level security;
alter table public.tax_rates enable row level security;
alter table public.categories enable row level security;
alter table public.catalog_items enable row level security;
alter table public.catalog_variants enable row level security;
alter table public.modifier_groups enable row level security;
alter table public.modifiers enable row level security;
alter table public.catalog_item_modifier_groups enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_history enable row level security;
alter table public.order_item_status_events enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.credit_notes enable row level security;
alter table public.credit_note_items enable row level security;
alter table public.einvoice_records enable row level security;

-- Outlets: active outlets are public (storefront needs the name/address).
create policy outlets_public_read on public.outlets
  for select to anon, authenticated
  using (is_active);

create policy outlets_staff_update on public.outlets
  for update to authenticated
  using (id = app.current_outlet_id() and app.has_permission('settings.manage'))
  with check (id = app.current_outlet_id() and app.has_permission('settings.manage'));

-- Staff: a person can read their own row; managers can read/manage the outlet.
create policy staff_read_self on public.staff
  for select to authenticated
  using (user_id = auth.uid());

create policy staff_read_outlet on public.staff
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('staff.read'));

create policy staff_manage on public.staff
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('staff.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('staff.manage'));

-- Tax rates are reference data.
create policy tax_rates_read on public.tax_rates
  for select to anon, authenticated
  using (is_active);

-- Categories: public read of active rows, staff read all, managers write.
create policy categories_public_read on public.categories
  for select to anon, authenticated
  using (is_active);

create policy categories_staff_read on public.categories
  for select to authenticated
  using (outlet_id = app.current_outlet_id());

create policy categories_write on public.categories
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('catalog.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('catalog.manage'));

-- Catalog items: published rows are public; staff see everything.
create policy catalog_items_public_read on public.catalog_items
  for select to anon, authenticated
  using (is_published and is_active and deleted_at is null);

create policy catalog_items_staff_read on public.catalog_items
  for select to authenticated
  using (outlet_id = app.current_outlet_id());

create policy catalog_items_write on public.catalog_items
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('catalog.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('catalog.manage'));

create policy catalog_variants_public_read on public.catalog_variants
  for select to anon, authenticated
  using (is_active and app.is_public_item(item_id));

create policy catalog_variants_staff_read on public.catalog_variants
  for select to authenticated
  using (exists (
    select 1 from public.catalog_items i
    where i.id = catalog_variants.item_id and i.outlet_id = app.current_outlet_id()
  ));

create policy catalog_variants_write on public.catalog_variants
  for all to authenticated
  using (
    app.has_permission('catalog.manage')
    and exists (
      select 1 from public.catalog_items i
      where i.id = catalog_variants.item_id and i.outlet_id = app.current_outlet_id()
    )
  )
  with check (
    app.has_permission('catalog.manage')
    and exists (
      select 1 from public.catalog_items i
      where i.id = catalog_variants.item_id and i.outlet_id = app.current_outlet_id()
    )
  );

create policy modifier_groups_public_read on public.modifier_groups
  for select to anon, authenticated
  using (is_active and exists (
    select 1 from public.catalog_item_modifier_groups j
    join public.catalog_items i on i.id = j.item_id
    where j.group_id = modifier_groups.id and i.is_published and i.is_active and i.deleted_at is null
  ));

create policy modifier_groups_staff_read on public.modifier_groups
  for select to authenticated
  using (outlet_id = app.current_outlet_id());

create policy modifier_groups_write on public.modifier_groups
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('catalog.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('catalog.manage'));

create policy modifiers_public_read on public.modifiers
  for select to anon, authenticated
  using (is_active and exists (
    select 1 from public.modifier_groups g
    join public.catalog_item_modifier_groups j on j.group_id = g.id
    join public.catalog_items i on i.id = j.item_id
    where g.id = modifiers.group_id and g.is_active
      and i.is_published and i.is_active and i.deleted_at is null
  ));

create policy modifiers_staff_read on public.modifiers
  for select to authenticated
  using (exists (
    select 1 from public.modifier_groups g
    where g.id = modifiers.group_id and g.outlet_id = app.current_outlet_id()
  ));

create policy modifiers_write on public.modifiers
  for all to authenticated
  using (
    app.has_permission('catalog.manage')
    and exists (
      select 1 from public.modifier_groups g
      where g.id = modifiers.group_id and g.outlet_id = app.current_outlet_id()
    )
  )
  with check (
    app.has_permission('catalog.manage')
    and exists (
      select 1 from public.modifier_groups g
      where g.id = modifiers.group_id and g.outlet_id = app.current_outlet_id()
    )
  );

create policy item_modifier_groups_public_read on public.catalog_item_modifier_groups
  for select to anon, authenticated
  using (app.is_public_item(item_id));

create policy item_modifier_groups_staff_read on public.catalog_item_modifier_groups
  for select to authenticated
  using (exists (
    select 1 from public.catalog_items i
    where i.id = catalog_item_modifier_groups.item_id
      and i.outlet_id = app.current_outlet_id()
  ));

create policy item_modifier_groups_write on public.catalog_item_modifier_groups
  for all to authenticated
  using (
    app.has_permission('catalog.manage')
    and exists (
      select 1 from public.catalog_items i
      where i.id = catalog_item_modifier_groups.item_id
        and i.outlet_id = app.current_outlet_id()
    )
  )
  with check (
    app.has_permission('catalog.manage')
    and exists (
      select 1 from public.catalog_items i
      where i.id = catalog_item_modifier_groups.item_id
        and i.outlet_id = app.current_outlet_id()
    )
  );

-- Orders: reads only. Writes go through SECURITY DEFINER commands.
create policy orders_staff_read on public.orders
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.is_active_staff());

create policy orders_customer_read on public.orders
  for select to authenticated
  using (customer_user_id = auth.uid());

create policy order_items_read on public.order_items
  for select to authenticated
  using (app.can_read_order(order_id));

create policy order_status_history_read on public.order_status_history
  for select to authenticated
  using (app.can_read_order(order_id));

create policy order_item_status_events_read on public.order_item_status_events
  for select to authenticated
  using (exists (
    select 1 from public.order_items i
    where i.id = order_item_status_events.order_item_id and app.can_read_order(i.order_id)
  ));

-- Billing documents: staff with the right permission only.
create policy invoices_read on public.invoices
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('billing.read'));

create policy invoice_items_read on public.invoice_items
  for select to authenticated
  using (exists (
    select 1 from public.invoices i
    where i.id = invoice_items.invoice_id
      and i.outlet_id = app.current_outlet_id()
      and app.has_permission('billing.read')
  ));

create policy credit_notes_read on public.credit_notes
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('billing.read'));

create policy credit_note_items_read on public.credit_note_items
  for select to authenticated
  using (exists (
    select 1 from public.credit_notes c
    where c.id = credit_note_items.credit_note_id
      and c.outlet_id = app.current_outlet_id()
      and app.has_permission('billing.read')
  ));

create policy einvoice_records_read on public.einvoice_records
  for select to authenticated
  using (exists (
    select 1 from public.invoices i
    where i.id = einvoice_records.invoice_id
      and i.outlet_id = app.current_outlet_id()
      and app.has_permission('billing.read')
  ));

-- ───────────────────────────── updated_at ──────────────────────────────────

create trigger outlets_touch before update on public.outlets
  for each row execute function app.touch_updated_at();
create trigger staff_touch before update on public.staff
  for each row execute function app.touch_updated_at();
create trigger categories_touch before update on public.categories
  for each row execute function app.touch_updated_at();
create trigger catalog_items_touch before update on public.catalog_items
  for each row execute function app.touch_updated_at();
create trigger orders_touch before update on public.orders
  for each row execute function app.touch_updated_at();
create trigger order_items_touch before update on public.order_items
  for each row execute function app.touch_updated_at();

-- ───────────────────────────── Realtime ────────────────────────────────────

alter table public.orders replica identity full;
alter table public.order_items replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.orders;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.order_items;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

-- Private Realtime channels: only active staff may read their outlet's topics.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    begin
      create policy "staff read outlet realtime topics"
        on realtime.messages
        for select to authenticated
        using (
          app.is_active_staff()
          and realtime.topic() like 'outlet:' || app.current_outlet_id()::text || ':%'
        );
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

-- ───────────────────────────── Grants ──────────────────────────────────────

revoke all on all tables in schema app from anon, authenticated;
revoke all on all sequences in schema app from anon, authenticated;

-- The gapless allocator must never be callable by a browser: a stray call
-- would consume a fiscal number and create an audit gap.
revoke all on function app.allocate_document_number(uuid, text, text)
  from public, anon, authenticated;

revoke all on function public.create_order(uuid, public.order_channel, jsonb, uuid, jsonb, text, text) from public;
grant execute on function public.create_order(uuid, public.order_channel, jsonb, uuid, jsonb, text, text) to authenticated;

revoke all on function public.place_customer_order(uuid, jsonb, uuid, jsonb, text, text) from public;
grant execute on function public.place_customer_order(uuid, jsonb, uuid, jsonb, text, text) to anon, authenticated;

revoke all on function public.transition_order(uuid, public.order_status, text) from public;
grant execute on function public.transition_order(uuid, public.order_status, text) to authenticated;

revoke all on function public.set_order_item_status(uuid, public.order_item_status) from public;
grant execute on function public.set_order_item_status(uuid, public.order_item_status) to authenticated;

revoke all on function public.issue_invoice(uuid) from public;
grant execute on function public.issue_invoice(uuid) to authenticated;

revoke all on function public.issue_credit_note(uuid, text) from public;
grant execute on function public.issue_credit_note(uuid, text) to authenticated;

revoke all on function public.track_order(uuid) from public;
grant execute on function public.track_order(uuid) to anon, authenticated;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
grant execute on function public.consume_rate_limit(text, integer, integer) to anon, authenticated, service_role;

revoke all on function public.claim_idempotency(text, text, text) from public;
grant execute on function public.claim_idempotency(text, text, text) to authenticated, service_role;

revoke all on function public.complete_idempotency(text, text, jsonb) from public;
grant execute on function public.complete_idempotency(text, text, jsonb) to authenticated, service_role;

commit;
