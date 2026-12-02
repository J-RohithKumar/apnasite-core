-- ============================================================================
-- 005_cashier_billing.sql
-- A counter cashier must be able to read and issue the tax invoice for a sale
-- they just collected payment for. Before this migration `has_permission`
-- granted cashiers `payments.collect` but not `billing.read` /
-- `billing.invoice`, so `issue_invoice` failed at the counter.
-- ============================================================================

begin;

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
        'billing.read', 'billing.invoice', 'catalog.read', 'kds.read'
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

revoke all on function app.has_permission(text) from public;
grant execute on function app.has_permission(text) to anon, authenticated, service_role;

commit;
