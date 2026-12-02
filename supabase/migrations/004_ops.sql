-- ============================================================================
-- 004_ops.sql
-- Geo-fenced attendance, pay profiles, payroll runs, vendor expenses.
-- Depends on 001_commerce_core.sql.
-- ============================================================================

begin;

-- ─────────────────────────────── Enums ─────────────────────────────────────

create type public.pay_type as enum ('daily', 'monthly', 'hourly');
create type public.attendance_status as enum ('open', 'closed', 'flagged');
create type public.attendance_source as enum ('pos', 'mobile', 'manual');
create type public.payroll_run_status as enum ('draft', 'finalized');
create type public.expense_paid_via as enum ('cash', 'upi', 'card', 'bank', 'credit');

-- ─────────────────────────────── Geofence ──────────────────────────────────

create table public.outlet_geofences (
  id                uuid primary key default gen_random_uuid(),
  outlet_id         uuid not null unique references public.outlets(id) on delete cascade,
  latitude          double precision not null,
  longitude         double precision not null,
  radius_m          integer not null default 150,
  max_accuracy_m    integer not null default 80,
  drift_tolerance_m integer not null default 40,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint geofence_latitude_range check (latitude between -90 and 90),
  constraint geofence_longitude_range check (longitude between -180 and 180),
  constraint geofence_radius_positive check (radius_m between 10 and 5000),
  constraint geofence_accuracy_positive check (max_accuracy_m between 5 and 1000),
  constraint geofence_drift_non_negative check (drift_tolerance_m between 0 and 500)
);

create index outlet_geofences_outlet_idx on public.outlet_geofences (outlet_id);

-- ─────────────────────────────── Pay profiles ─────────────────────────────

create table public.staff_pay_profiles (
  id                        uuid primary key default gen_random_uuid(),
  outlet_id                 uuid not null references public.outlets(id) on delete cascade,
  staff_id                  uuid not null references public.staff(id) on delete cascade,
  pay_type                  public.pay_type not null,
  base_paise                bigint not null,
  overtime_per_hour_paise   bigint,
  daily_hours               numeric(4, 2) not null default 8,
  effective_from            date not null default current_date,
  effective_to              date,
  is_active                 boolean not null default true,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint pay_profile_base_non_negative check (base_paise >= 0),
  constraint pay_profile_overtime_non_negative check (
    overtime_per_hour_paise is null or overtime_per_hour_paise >= 0
  ),
  constraint pay_profile_daily_hours_range check (daily_hours > 0 and daily_hours <= 24),
  constraint pay_profile_effective_range check (
    effective_to is null or effective_to >= effective_from
  )
);

create index staff_pay_profiles_staff_idx on public.staff_pay_profiles (staff_id);
create index staff_pay_profiles_outlet_idx on public.staff_pay_profiles (outlet_id);
create unique index staff_pay_profiles_active_uidx
  on public.staff_pay_profiles (staff_id) where is_active;

-- ─────────────────────────────── Attendance ────────────────────────────────

create table public.attendance_sessions (
  id             uuid primary key default gen_random_uuid(),
  outlet_id      uuid not null references public.outlets(id) on delete restrict,
  staff_id       uuid not null references public.staff(id) on delete restrict,
  clock_in_at    timestamptz not null default now(),
  clock_out_at   timestamptz,
  clock_in_lat   double precision,
  clock_in_lng   double precision,
  clock_out_lat  double precision,
  clock_out_lng  double precision,
  distance_m     integer,
  accuracy_m     integer,
  status         public.attendance_status not null default 'open',
  source         public.attendance_source not null default 'mobile',
  device_id      text,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint attendance_out_after_in check (
    clock_out_at is null or clock_out_at >= clock_in_at
  ),
  constraint attendance_distance_non_negative check (distance_m is null or distance_m >= 0),
  constraint attendance_accuracy_non_negative check (accuracy_m is null or accuracy_m >= 0)
);

create index attendance_sessions_outlet_idx on public.attendance_sessions (outlet_id, clock_in_at desc);
create index attendance_sessions_staff_idx on public.attendance_sessions (staff_id, clock_in_at desc);
create index attendance_sessions_status_idx on public.attendance_sessions (outlet_id, status);
create unique index attendance_sessions_open_uidx
  on public.attendance_sessions (staff_id) where clock_out_at is null;

create table public.attendance_events (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.attendance_sessions(id) on delete cascade,
  outlet_id   uuid not null references public.outlets(id) on delete restrict,
  staff_id    uuid not null references public.staff(id) on delete restrict,
  event_type  text not null,
  latitude    double precision,
  longitude   double precision,
  accuracy_m  integer,
  distance_m  integer,
  source      public.attendance_source not null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  constraint attendance_event_type check (
    event_type in ('clock_in', 'clock_out', 'flagged', 'manual_adjust')
  )
);

create index attendance_events_session_idx on public.attendance_events (session_id, created_at);
create index attendance_events_staff_idx on public.attendance_events (staff_id, created_at desc);

-- ─────────────────────────────── Payroll ───────────────────────────────────

create table public.payroll_runs (
  id            uuid primary key default gen_random_uuid(),
  outlet_id     uuid not null references public.outlets(id) on delete restrict,
  period_start  date not null,
  period_end    date not null,
  status        public.payroll_run_status not null default 'draft',
  total_paise   bigint not null default 0,
  notes         text,
  created_by    uuid references public.staff(id) on delete set null,
  finalized_by  uuid references public.staff(id) on delete set null,
  finalized_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (outlet_id, period_start, period_end),
  constraint payroll_period_valid check (period_end >= period_start),
  constraint payroll_total_non_negative check (total_paise >= 0)
);

create index payroll_runs_outlet_idx on public.payroll_runs (outlet_id, period_start desc);
create index payroll_runs_status_idx on public.payroll_runs (outlet_id, status);

create table public.payroll_lines (
  id                uuid primary key default gen_random_uuid(),
  run_id            uuid not null references public.payroll_runs(id) on delete restrict,
  staff_id          uuid not null references public.staff(id) on delete restrict,
  days_present      numeric(5, 2) not null default 0,
  days_paid         numeric(5, 2) not null default 0,
  hours_worked      numeric(7, 2) not null default 0,
  overtime_minutes  integer not null default 0,
  base_paise        bigint not null default 0,
  overtime_paise    bigint not null default 0,
  deductions_paise  bigint not null default 0,
  net_paise         bigint not null default 0,
  notes             text,
  created_at        timestamptz not null default now(),
  unique (run_id, staff_id),
  constraint payroll_line_amounts_non_negative check (
    days_present >= 0 and days_paid >= 0 and hours_worked >= 0 and overtime_minutes >= 0
    and base_paise >= 0 and overtime_paise >= 0 and deductions_paise >= 0
  )
);

create index payroll_lines_run_idx on public.payroll_lines (run_id);
create index payroll_lines_staff_idx on public.payroll_lines (staff_id);

-- ─────────────────────────────── Vendors ───────────────────────────────────

create table public.vendors (
  id          uuid primary key default gen_random_uuid(),
  outlet_id   uuid not null references public.outlets(id) on delete cascade,
  name        text not null,
  phone       text,
  gstin       text,
  category    text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (outlet_id, name),
  constraint vendors_gstin_format check (
    gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  )
);

create index vendors_outlet_idx on public.vendors (outlet_id);

create table public.vendor_expenses (
  id            uuid primary key default gen_random_uuid(),
  outlet_id     uuid not null references public.outlets(id) on delete restrict,
  vendor_id     uuid references public.vendors(id) on delete set null,
  vendor_name   text not null,
  category      text not null,
  amount_paise  bigint not null,
  gst_paise     bigint not null default 0,
  invoice_ref   text,
  spent_on      date not null default current_date,
  paid_via      public.expense_paid_via not null default 'upi',
  receipt_key   text,
  notes         text,
  created_by    uuid references public.staff(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint expense_amount_positive check (amount_paise > 0),
  constraint expense_gst_valid check (gst_paise >= 0 and gst_paise <= amount_paise)
);

create index vendor_expenses_outlet_idx on public.vendor_expenses (outlet_id, spent_on desc);
create index vendor_expenses_vendor_idx on public.vendor_expenses (vendor_id) where vendor_id is not null;
create index vendor_expenses_category_idx on public.vendor_expenses (outlet_id, category);

-- ─────────────────────────── Distance helper ───────────────────────────────

create or replace function app.haversine_m(
  p_lat1 double precision,
  p_lng1 double precision,
  p_lat2 double precision,
  p_lng2 double precision
)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select 6371000 * 2 * asin(sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2))
      * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  ));
$$;

-- ─────────────────────────── Attendance commands ───────────────────────────

create or replace function public.clock_in(
  p_outlet uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m integer,
  p_source public.attendance_source default 'mobile',
  p_device_id text default null
)
returns public.attendance_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff;
  v_geofence public.outlet_geofences;
  v_distance integer;
  v_existing public.attendance_sessions;
  v_session public.attendance_sessions;
begin
  select * into v_staff from public.staff s
  where s.user_id = auth.uid() and s.is_active;

  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_staff.outlet_id is distinct from p_outlet then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  select * into v_geofence from public.outlet_geofences g
  where g.outlet_id = p_outlet and g.is_active;

  if not found then
    raise exception 'geofence_not_configured' using errcode = '22023';
  end if;

  if p_accuracy_m is not null and p_accuracy_m > v_geofence.max_accuracy_m then
    raise exception 'gps_accuracy_too_low:%>%', p_accuracy_m, v_geofence.max_accuracy_m
      using errcode = '22023';
  end if;

  v_distance := round(app.haversine_m(
    p_lat, p_lng, v_geofence.latitude, v_geofence.longitude
  ))::integer;

  if v_distance > v_geofence.radius_m + v_geofence.drift_tolerance_m then
    raise exception 'outside_geofence:%>%', v_distance, v_geofence.radius_m
      using errcode = '22023';
  end if;

  select * into v_existing from public.attendance_sessions a
  where a.staff_id = v_staff.id and a.clock_out_at is null;

  if found then
    return v_existing;
  end if;

  insert into public.attendance_sessions (
    outlet_id, staff_id, clock_in_lat, clock_in_lng, distance_m, accuracy_m, status, source, device_id
  ) values (
    p_outlet, v_staff.id, p_lat, p_lng, v_distance, p_accuracy_m, 'open', p_source, nullif(p_device_id, '')
  )
  returning * into v_session;

  insert into public.attendance_events (
    session_id, outlet_id, staff_id, event_type, latitude, longitude, accuracy_m, distance_m, source
  ) values (
    v_session.id, p_outlet, v_staff.id, 'clock_in', p_lat, p_lng, p_accuracy_m, v_distance, p_source
  );

  return v_session;
end;
$$;

create or replace function public.my_open_attendance()
returns public.attendance_sessions
language sql
stable
security definer
set search_path = ''
as $$
  select *
  from public.attendance_sessions a
  where a.staff_id = app.current_staff_id()
    and a.clock_out_at is null
  order by a.clock_in_at desc
  limit 1;
$$;

create or replace function public.clock_out(  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy_m integer default null,
  p_source public.attendance_source default 'mobile'
)
returns public.attendance_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff public.staff;
  v_session public.attendance_sessions;
  v_geofence public.outlet_geofences;
  v_distance integer;
begin
  select * into v_staff from public.staff s
  where s.user_id = auth.uid() and s.is_active;

  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_session from public.attendance_sessions a
  where a.staff_id = v_staff.id and a.clock_out_at is null
  for update;

  if not found then
    raise exception 'no_open_attendance_session' using errcode = '22023';
  end if;

  if p_lat is not null and p_lng is not null then
    select * into v_geofence from public.outlet_geofences g
    where g.outlet_id = v_session.outlet_id and g.is_active;

    if found then
      if p_accuracy_m is not null and p_accuracy_m > v_geofence.max_accuracy_m then
        raise exception 'gps_accuracy_too_low:%>%', p_accuracy_m, v_geofence.max_accuracy_m
          using errcode = '22023';
      end if;

      v_distance := round(app.haversine_m(
        p_lat, p_lng, v_geofence.latitude, v_geofence.longitude
      ))::integer;

      if v_distance > v_geofence.radius_m + v_geofence.drift_tolerance_m then
        raise exception 'outside_geofence:%>%', v_distance, v_geofence.radius_m
          using errcode = '22023';
      end if;
    end if;
  end if;

  update public.attendance_sessions
  set clock_out_at = now(),
      clock_out_lat = coalesce(p_lat, clock_out_lat),
      clock_out_lng = coalesce(p_lng, clock_out_lng),
      distance_m = coalesce(v_distance, distance_m),
      accuracy_m = coalesce(p_accuracy_m, accuracy_m),
      status = 'closed',
      updated_at = now()
  where id = v_session.id
  returning * into v_session;

  insert into public.attendance_events (
    session_id, outlet_id, staff_id, event_type, latitude, longitude, accuracy_m, distance_m, source
  ) values (
    v_session.id, v_session.outlet_id, v_session.staff_id, 'clock_out',
    p_lat, p_lng, p_accuracy_m, v_distance, p_source
  );

  return v_session;
end;
$$;

create or replace function public.flag_attendance_session(
  p_session uuid,
  p_reason text
)
returns public.attendance_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('staff.manage') then
    raise exception 'forbidden: staff.manage' using errcode = '42501';
  end if;

  select * into v_session from public.attendance_sessions a
  where a.id = p_session for update;

  if not found then
    raise exception 'attendance_session_not_found' using errcode = '22023';
  end if;

  if v_session.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  update public.attendance_sessions
  set status = 'flagged', notes = trim(p_reason), updated_at = now()
  where id = p_session
  returning * into v_session;

  insert into public.attendance_events (
    session_id, outlet_id, staff_id, event_type, source, payload
  ) values (
    v_session.id, v_session.outlet_id, v_session.staff_id, 'flagged', 'manual',
    jsonb_build_object('reason', trim(p_reason), 'by', app.current_staff_id())
  );

  return v_session;
end;
$$;

-- ─────────────────────────── Payroll commands ──────────────────────────────

create or replace function public.create_payroll_run(
  p_outlet uuid,
  p_period_start date,
  p_period_end date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_outlet public.outlets;
  v_profile record;
  v_days numeric;
  v_hours numeric;
  v_overtime_minutes integer;
  v_overtime_paise bigint;
  v_base bigint;
  v_net bigint;
  v_total bigint := 0;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('payroll.manage') then
    raise exception 'forbidden: payroll.manage' using errcode = '42501';
  end if;

  if p_outlet is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  if p_period_end < p_period_start then
    raise exception 'invalid_payroll_period' using errcode = '22023';
  end if;

  select * into v_outlet from public.outlets o where o.id = p_outlet;

  if exists (
    select 1 from public.payroll_runs r
    where r.outlet_id = p_outlet
      and r.period_start = p_period_start
      and r.period_end = p_period_end
  ) then
    raise exception 'payroll_run_exists' using errcode = '23505';
  end if;

  insert into public.payroll_runs (outlet_id, period_start, period_end, created_by)
  values (p_outlet, p_period_start, p_period_end, app.current_staff_id())
  returning id into v_run_id;

  for v_profile in
    select s.id as staff_id, p.pay_type, p.base_paise, p.overtime_per_hour_paise, p.daily_hours
    from public.staff s
    join public.staff_pay_profiles p
      on p.staff_id = s.id
     and p.is_active
     and p.effective_from <= p_period_end
     and (p.effective_to is null or p.effective_to >= p_period_start)
    where s.outlet_id = p_outlet and s.is_active
    order by s.display_name
  loop
    select
      count(distinct (a.clock_in_at at time zone v_outlet.timezone)::date)::numeric,
      coalesce(sum(extract(epoch from (a.clock_out_at - a.clock_in_at)) / 3600), 0)
    into v_days, v_hours
    from public.attendance_sessions a
    where a.staff_id = v_profile.staff_id
      and a.outlet_id = p_outlet
      and a.status = 'closed'
      and a.clock_out_at is not null
      and (a.clock_in_at at time zone v_outlet.timezone)::date
          between p_period_start and p_period_end;

    v_hours := round(v_hours, 2);

    if v_profile.overtime_per_hour_paise is null then
      v_overtime_minutes := 0;
      v_overtime_paise := 0;
    else
      v_overtime_minutes := greatest(
        0,
        round((v_hours - (v_profile.daily_hours * v_days)) * 60)::integer
      );
      v_overtime_paise := round(
        v_profile.overtime_per_hour_paise::numeric * v_overtime_minutes / 60
      )::bigint;
    end if;

    v_base := case v_profile.pay_type
      when 'daily' then round(v_profile.base_paise::numeric * v_days)::bigint
      when 'hourly' then round(v_profile.base_paise::numeric * v_hours)::bigint
      else v_profile.base_paise
    end;

    v_net := v_base + v_overtime_paise;
    v_total := v_total + v_net;

    insert into public.payroll_lines (
      run_id, staff_id, days_present, days_paid, hours_worked, overtime_minutes,
      base_paise, overtime_paise, deductions_paise, net_paise
    ) values (
      v_run_id, v_profile.staff_id, v_days, v_days, v_hours, v_overtime_minutes,
      v_base, v_overtime_paise, 0, v_net
    );
  end loop;

  update public.payroll_runs
  set total_paise = v_total, updated_at = now()
  where id = v_run_id;

  return v_run_id;
end;
$$;

create or replace function public.finalize_payroll_run(p_run uuid)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('payroll.manage') then
    raise exception 'forbidden: payroll.manage' using errcode = '42501';
  end if;

  select * into v_run from public.payroll_runs r where r.id = p_run for update;
  if not found then
    raise exception 'payroll_run_not_found' using errcode = '22023';
  end if;

  if v_run.outlet_id is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  if v_run.status = 'finalized' then
    return v_run;
  end if;

  update public.payroll_runs
  set status = 'finalized',
      finalized_at = now(),
      finalized_by = app.current_staff_id(),
      updated_at = now()
  where id = p_run
  returning * into v_run;

  return v_run;
end;
$$;

-- ─────────────────────────── Expense commands ──────────────────────────────

create or replace function public.add_vendor_expense(
  p_outlet uuid,
  p_vendor_name text,
  p_category text,
  p_amount_paise bigint,
  p_gst_paise bigint default 0,
  p_vendor_id uuid default null,
  p_invoice_ref text default null,
  p_spent_on date default current_date,
  p_paid_via public.expense_paid_via default 'upi',
  p_receipt_key text default null,
  p_notes text default null
)
returns public.vendor_expenses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expense public.vendor_expenses;
  v_vendor_name text;
begin
  if auth.uid() is null or not app.is_active_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not app.has_permission('expenses.manage') then
    raise exception 'forbidden: expenses.manage' using errcode = '42501';
  end if;

  if p_outlet is distinct from app.current_outlet_id() then
    raise exception 'wrong_outlet' using errcode = '42501';
  end if;

  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  v_vendor_name := trim(p_vendor_name);

  if p_vendor_id is not null then
    select v.name into v_vendor_name
    from public.vendors v
    where v.id = p_vendor_id and v.outlet_id = p_outlet;

    if not found then
      raise exception 'vendor_not_found' using errcode = '22023';
    end if;
  end if;

  if coalesce(v_vendor_name, '') = '' then
    raise exception 'vendor_name_required' using errcode = '22023';
  end if;

  insert into public.vendor_expenses (
    outlet_id, vendor_id, vendor_name, category, amount_paise, gst_paise,
    invoice_ref, spent_on, paid_via, receipt_key, notes, created_by
  ) values (
    p_outlet, p_vendor_id, v_vendor_name, trim(p_category), p_amount_paise,
    greatest(coalesce(p_gst_paise, 0), 0), nullif(p_invoice_ref, ''), p_spent_on,
    p_paid_via, nullif(p_receipt_key, ''), nullif(p_notes, ''), app.current_staff_id()
  )
  returning * into v_expense;

  return v_expense;
end;
$$;

-- ───────────────────────── Payroll immutability ────────────────────────────

create or replace function app.prevent_finalized_payroll_run_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalized' then
      raise exception 'finalized payroll runs are immutable' using errcode = '23514';
    end if;
    return old;
  end if;

  if old.status = 'finalized' then
    raise exception 'finalized payroll runs are immutable' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function app.prevent_finalized_payroll_line_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_status public.payroll_run_status;
begin
  v_run_id := case when tg_op = 'DELETE' then old.run_id else new.run_id end;

  select r.status into v_status from public.payroll_runs r where r.id = v_run_id;

  if v_status = 'finalized' then
    raise exception 'payroll lines of a finalized run are immutable' using errcode = '23514';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger payroll_runs_immutable
  before update or delete on public.payroll_runs
  for each row execute function app.prevent_finalized_payroll_run_mutation();

create trigger payroll_lines_immutable
  before update or delete on public.payroll_lines
  for each row execute function app.prevent_finalized_payroll_line_mutation();

create trigger attendance_sessions_touch before update on public.attendance_sessions
  for each row execute function app.touch_updated_at();
create trigger pay_profiles_touch before update on public.staff_pay_profiles
  for each row execute function app.touch_updated_at();
create trigger payroll_runs_touch before update on public.payroll_runs
  for each row execute function app.touch_updated_at();
create trigger geofences_touch before update on public.outlet_geofences
  for each row execute function app.touch_updated_at();

-- ───────────────────────────── RLS ─────────────────────────────────────────

alter table public.outlet_geofences enable row level security;
alter table public.staff_pay_profiles enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_events enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_lines enable row level security;
alter table public.vendors enable row level security;
alter table public.vendor_expenses enable row level security;

create policy geofences_staff_read on public.outlet_geofences
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.is_active_staff());

create policy geofences_manage on public.outlet_geofences
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('settings.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('settings.manage'));

create policy pay_profiles_self_read on public.staff_pay_profiles
  for select to authenticated
  using (staff_id = app.current_staff_id());

create policy pay_profiles_manager_read on public.staff_pay_profiles
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('payroll.read'));

create policy pay_profiles_manage on public.staff_pay_profiles
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('payroll.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('payroll.manage'));

create policy attendance_self_read on public.attendance_sessions
  for select to authenticated
  using (staff_id = app.current_staff_id());

create policy attendance_manager_read on public.attendance_sessions
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('attendance.read'));

create policy attendance_events_self_read on public.attendance_events
  for select to authenticated
  using (staff_id = app.current_staff_id());

create policy attendance_events_manager_read on public.attendance_events
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('attendance.read'));

create policy payroll_runs_read on public.payroll_runs
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('payroll.read'));

create policy payroll_lines_read on public.payroll_lines
  for select to authenticated
  using (exists (
    select 1 from public.payroll_runs r
    where r.id = payroll_lines.run_id
      and r.outlet_id = app.current_outlet_id()
      and app.has_permission('payroll.read')
  ));

create policy vendors_read on public.vendors
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('expenses.read'));

create policy vendors_manage on public.vendors
  for all to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('expenses.manage'))
  with check (outlet_id = app.current_outlet_id() and app.has_permission('expenses.manage'));

create policy vendor_expenses_read on public.vendor_expenses
  for select to authenticated
  using (outlet_id = app.current_outlet_id() and app.has_permission('expenses.read'));

-- Expenses are written only through add_vendor_expense().

-- ───────────────────────────── Grants ──────────────────────────────────────

revoke all on function public.clock_in(
  uuid, double precision, double precision, integer, public.attendance_source, text
) from public;
grant execute on function public.clock_in(
  uuid, double precision, double precision, integer, public.attendance_source, text
) to authenticated;

revoke all on function public.clock_out(
  double precision, double precision, integer, public.attendance_source
) from public;
grant execute on function public.clock_out(
  double precision, double precision, integer, public.attendance_source
) to authenticated;

revoke all on function public.my_open_attendance() from public;
grant execute on function public.my_open_attendance() to authenticated;

revoke all on function public.flag_attendance_session(uuid, text) from public;
grant execute on function public.flag_attendance_session(uuid, text) to authenticated;

revoke all on function public.create_payroll_run(uuid, date, date) from public;
grant execute on function public.create_payroll_run(uuid, date, date) to authenticated;

revoke all on function public.finalize_payroll_run(uuid) from public;
grant execute on function public.finalize_payroll_run(uuid) to authenticated;

revoke all on function public.add_vendor_expense(
  uuid, text, text, bigint, bigint, uuid, text, date, public.expense_paid_via, text, text
) from public;
grant execute on function public.add_vendor_expense(
  uuid, text, text, bigint, bigint, uuid, text, date, public.expense_paid_via, text, text
) to authenticated;

commit;
