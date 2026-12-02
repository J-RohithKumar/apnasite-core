-- ============================================================================
-- seed.sql — local/demo data. Never run against production.
-- Creates one outlet, a small menu, and a geofence.
--
-- Staff cannot be seeded here because `staff.user_id` references auth.users.
-- Create the user in Supabase Auth first, then link it:
--
--   insert into public.staff (user_id, outlet_id, role, display_name)
--   select '<auth-user-uuid>', o.id, 'owner', 'Owner'
--   from public.outlets o where o.slug = 'demo-outlet';
-- ============================================================================

begin;

insert into public.outlets (
  slug, legal_name, display_name, gstin, state_code, address, phone, email,
  timezone, invoice_prefix, credit_note_prefix, fiscal_year_start_month,
  round_off_enabled
) values (
  'demo-outlet',
  'Demo Foods Private Limited',
  'Demo Kitchen',
  null,
  '29',
  '{"line1": "12 Church Street", "city": "Bengaluru", "state": "Karnataka", "pincode": "560001"}'::jsonb,
  '+918000000000',
  'hello@example.com',
  'Asia/Kolkata',
  'INV',
  'CN',
  4,
  true
)
on conflict (slug) do nothing;

insert into public.outlet_geofences (outlet_id, latitude, longitude, radius_m)
select o.id, 12.9716, 77.5946, 150
from public.outlets o
where o.slug = 'demo-outlet'
on conflict (outlet_id) do nothing;

insert into public.categories (outlet_id, name, slug, sort_order)
select o.id, v.name, v.slug, v.sort_order
from public.outlets o
cross join (values
  ('Starters', 'starters', 10),
  ('Mains', 'mains', 20),
  ('Beverages', 'beverages', 30)
) as v(name, slug, sort_order)
where o.slug = 'demo-outlet'
on conflict (outlet_id, slug) do nothing;

insert into public.catalog_items (
  outlet_id, category_id, kind, name, slug, description, hsn_sac_code,
  tax_rate_id, price_includes_tax, base_price_paise, is_published, is_active, sort_order
)
select
  o.id, c.id, 'service', v.name, v.slug, v.description, '996331',
  t.id, true, v.price_paise, true, true, v.sort_order
from public.outlets o
join public.categories c on c.outlet_id = o.id
join public.tax_rates t on t.code = 'GST_5'
cross join (values
  ('starters', 'Paneer Tikka', 'paneer-tikka', 'Charred cottage cheese with mint chutney', 24900, 10),
  ('starters', 'Chicken 65', 'chicken-65', 'Crisp fried chicken, curry leaf and chilli', 29900, 20),
  ('mains', 'Dal Makhani', 'dal-makhani', 'Slow-cooked black lentils with butter', 27900, 10),
  ('mains', 'Veg Biryani', 'veg-biryani', 'Fragrant basmati rice with seasonal vegetables', 31900, 20),
  ('beverages', 'Masala Chai', 'masala-chai', 'Assam tea with ginger and cardamom', 4900, 10),
  ('beverages', 'Fresh Lime Soda', 'fresh-lime-soda', 'Sweet, salted or mixed', 9900, 20)
) as v(category_slug, name, slug, description, price_paise, sort_order)
where o.slug = 'demo-outlet' and c.slug = v.category_slug
on conflict (outlet_id, slug) do nothing;

insert into public.modifier_groups (outlet_id, name, min_select, max_select, is_required, sort_order)
select o.id, 'Spice level', 1, 1, true, 10
from public.outlets o
where o.slug = 'demo-outlet'
on conflict do nothing;

insert into public.modifiers (group_id, name, price_delta_paise, sort_order)
select g.id, v.name, 0, v.sort_order
from public.modifier_groups g
cross join (values ('Mild', 10), ('Medium', 20), ('Hot', 30)) as v(name, sort_order)
where g.name = 'Spice level'
  and not exists (
    select 1 from public.modifiers m where m.group_id = g.id and m.name = v.name
  );

insert into public.catalog_item_modifier_groups (item_id, group_id, sort_order)
select i.id, g.id, 10
from public.catalog_items i
join public.outlets o on o.id = i.outlet_id
join public.modifier_groups g on g.outlet_id = o.id and g.name = 'Spice level'
where o.slug = 'demo-outlet' and i.slug = 'chicken-65'
on conflict do nothing;

insert into public.catalog_variants (item_id, name, sku, price_paise, is_default, sort_order)
select i.id, v.name, v.sku, v.price_paise, v.is_default, v.sort_order
from public.catalog_items i
join public.outlets o on o.id = i.outlet_id
cross join (values
  ('Regular', 'BYR-REG', 31900::bigint, true, 10),
  ('Large', 'BYR-LRG', 42900::bigint, false, 20)
) as v(name, sku, price_paise, is_default, sort_order)
where o.slug = 'demo-outlet' and i.slug = 'veg-biryani'
on conflict (item_id, name) do nothing;

insert into public.vendors (outlet_id, name, phone, category)
select o.id, v.name, v.phone, v.category
from public.outlets o
cross join (values
  ('Fresh Farms', '+918000000001', 'produce'),
  ('Gas & Fuel Co', '+918000000002', 'utilities')
) as v(name, phone, category)
where o.slug = 'demo-outlet'
on conflict (outlet_id, name) do nothing;

commit;
