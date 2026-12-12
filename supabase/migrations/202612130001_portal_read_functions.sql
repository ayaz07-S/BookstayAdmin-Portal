begin;

create function public.partner_read_accounts()
returns table (id uuid, email text, role text, active boolean)
language sql stable security definer set search_path = '' as $$
  select * from partners_private.accounts();
$$;

create function public.partner_read_assignments()
returns table (owner_id uuid, property_id text)
language sql stable security definer set search_path = '' as $$
  select * from partners_private.assignments();
$$;

create function public.partner_read_rooms(p_property text)
returns table (id uuid, property_id text, name text, units integer, capacity integer, nightly_rate integer, weekday_rates jsonb)
language sql stable security definer set search_path = '' as $$
  select r.key::uuid, p.id, r.value->>'name', (r.value->>'units')::integer, (r.value->>'capacity')::integer,
    (r.value->>'nightly_rate')::integer, r.value->'weekday_rates'
  from public.portal_properties p cross join lateral jsonb_each(p.room_inventory) r
  where p.id = p_property and
    (p.published or public.partner_can_manage(p.id) or current_setting('role', true) = 'service_role');
$$;

revoke all on function public.partner_read_accounts(), public.partner_read_assignments(), public.partner_read_rooms(text)
  from public, anon, authenticated, service_role;
grant execute on function public.partner_read_accounts() to authenticated, service_role;
grant execute on function public.partner_read_assignments() to authenticated;
grant execute on function public.partner_read_rooms(text) to anon, authenticated, service_role;

commit;
