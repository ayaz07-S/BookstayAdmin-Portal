begin;
-- Store property configuration and booking snapshots on their respective records.
alter table public.portal_properties
  add column owner_ids uuid[] not null default '{}',
  add column room_inventory jsonb not null default '{}',
  add column night_overrides jsonb not null default '{}',
  add column online_reservations boolean not null default false;

alter table public.portal_reservations
  add column import_reference text unique,
  add column import_fingerprint text,
  add column nightly_rates jsonb not null default '[]';

update auth.users u set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object('bookstay_portal', jsonb_build_object('role', a.role, 'active', a.active))
from public.portal_accounts a where a.id = u.id;

update public.portal_properties p set
  owner_ids = coalesce((select array_agg(a.owner_id order by a.owner_id) from public.portal_property_assignments a where a.property_id = p.id), '{}'),
  room_inventory = coalesce((select jsonb_object_agg(r.id, to_jsonb(r) - 'property_id') from public.portal_room_types r where r.property_id = p.id), '{}'),
  night_overrides = coalesce((
    select jsonb_object_agg(room_id, nights) from (
      select r.id room_id, jsonb_object_agg(n.night, to_jsonb(n) - 'room_id' - 'night') nights
      from public.portal_room_types r join public.portal_night_overrides n on n.room_id = r.id
      where r.property_id = p.id group by r.id
    ) existing
  ), '{}'),
  online_reservations = coalesce((select online_reservations from partners_private.settings where singleton), false);

update public.portal_reservations r set
  import_reference = (select i.reference from partners_private.imports i where i.reservation_id = r.id),
  import_fingerprint = (select encode(sha256(convert_to(i.details::text,'UTF8')),'hex') from partners_private.imports i where i.reservation_id = r.id),
  nightly_rates = coalesce((select jsonb_agg(to_jsonb(a) - 'reservation_id' order by a.night, a.room_id)
    from partners_private.allocations a where a.reservation_id = r.id), '[]');

create or replace function public.partner_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u where u.id = auth.uid()
      and u.raw_app_meta_data #>> '{bookstay_portal,role}' = 'admin'
      and u.raw_app_meta_data #>> '{bookstay_portal,active}' = 'true'
  );
$$;

create or replace function public.partner_can_manage(p_property text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.partner_is_admin() or exists (
    select 1 from auth.users u join public.portal_properties p on u.id = any(p.owner_ids)
    where u.id = auth.uid() and p.id = p_property
      and u.raw_app_meta_data #>> '{bookstay_portal,role}' = 'owner'
      and u.raw_app_meta_data #>> '{bookstay_portal,active}' = 'true'
  );
$$;

-- These read models keep the public API stable without exposing private property columns.
create function partners_private.accounts()
returns table (id uuid, email text, role text, active boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text, u.raw_app_meta_data #>> '{bookstay_portal,role}',
    coalesce(u.raw_app_meta_data #>> '{bookstay_portal,active}' = 'true', false)
  from auth.users u
  where u.raw_app_meta_data #>> '{bookstay_portal,role}' in ('admin', 'owner')
    and (current_setting('role', true) = 'service_role' or public.partner_is_admin() or
      (u.id = auth.uid() and u.raw_app_meta_data #>> '{bookstay_portal,active}' = 'true'));
$$;

create function partners_private.assignments()
returns table (owner_id uuid, property_id text)
language sql stable security definer set search_path = '' as $$
  select a.owner_id, p.id from public.portal_properties p cross join lateral unnest(p.owner_ids) a(owner_id)
  where public.partner_is_admin() or (a.owner_id = auth.uid() and public.partner_can_manage(p.id));
$$;

create function partners_private.rooms()
returns table (id uuid, property_id text, name text, units integer, capacity integer, nightly_rate integer, weekday_rates jsonb)
language sql stable security definer set search_path = '' as $$
  select r.key::uuid, p.id, r.value->>'name', (r.value->>'units')::integer, (r.value->>'capacity')::integer,
    (r.value->>'nightly_rate')::integer, r.value->'weekday_rates'
  from public.portal_properties p cross join lateral jsonb_each(p.room_inventory) r
  where p.published or public.partner_can_manage(p.id) or current_setting('role', true) = 'service_role';
$$;

revoke all on function partners_private.accounts(), partners_private.assignments(), partners_private.rooms() from public;
grant execute on function partners_private.accounts() to authenticated, service_role;
grant execute on function partners_private.assignments() to authenticated;
grant execute on function partners_private.rooms() to anon, authenticated, service_role;

create function public.partner_set_assignment(p_owner uuid, p_property text, p_assigned boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_assigned and not exists (select 1 from auth.users where id = p_owner and raw_app_meta_data #>> '{bookstay_portal,role}' = 'owner') then
    raise exception 'Unknown property owner';
  end if;
  update public.portal_properties set owner_ids = case
    when p_assigned and not (p_owner = any(owner_ids)) then array_append(owner_ids,p_owner)
    when p_assigned then owner_ids
    else array_remove(owner_ids,p_owner) end
  where id = p_property;
  if not found then raise exception 'Unknown property'; end if;
end;
$$;
revoke all on function public.partner_set_assignment(uuid,text,boolean) from public;
grant execute on function public.partner_set_assignment(uuid,text,boolean) to authenticated;

create or replace function public.partner_set_owner_active(p_owner uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update auth.users set raw_app_meta_data = jsonb_set(raw_app_meta_data,'{bookstay_portal,active}',to_jsonb(p_active))
  where id = p_owner and raw_app_meta_data #>> '{bookstay_portal,role}' = 'owner';
  if not found then raise exception 'Unknown property owner'; end if;
end;
$$;

create or replace function public.partner_save_room(p_property text, p_room uuid, p_name text, p_units integer, p_capacity integer, p_rate integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.portal_properties;
  room_id text := coalesce(p_room,gen_random_uuid())::text;
  existing jsonb;
begin
  if not public.partner_can_manage(p_property) then raise exception 'Property access required' using errcode = '42501'; end if;
  select * into strict p from public.portal_properties where id = p_property for update;
  if nullif(btrim(p_name),'') is null or p_units is null or p_units not between 1 and 1000 or
     p_capacity is null or p_capacity not between 1 and 1000 or p_rate is null or p_rate < 0 then
    raise exception 'Invalid room type details';
  end if;
  existing := p.room_inventory->room_id;
  if p_room is not null and existing is null then raise exception 'Unknown room type'; end if;
  if exists (select 1 from jsonb_each(p.room_inventory) r where r.key <> room_id and r.value->>'name' = btrim(p_name)) then
    raise exception 'A room type already uses this name';
  end if;
  if exists (
    select 1 from public.portal_reservations b cross join lateral generate_series(
      greatest(b.check_in, (now() at time zone 'Asia/Kolkata')::date) - b.check_in, b.check_out - b.check_in - 1
    ) d
    where b.property_id = p_property and b.status <> 'cancelled' and b.rooms ? room_id
    group by b.check_in + d having sum((b.rooms->>room_id)::integer) > p_units
  ) then raise exception 'Quantity is below existing reservations'; end if;
  update public.portal_properties set room_inventory = jsonb_set(room_inventory,array[room_id],
    coalesce(existing,'{}'::jsonb) || jsonb_build_object('id',room_id,'name',btrim(p_name),'units',p_units,
      'capacity',p_capacity,'nightly_rate',p_rate,'weekday_rates',coalesce(existing->'weekday_rates','{}'::jsonb)))
  where id = p_property;
end;
$$;

create or replace function public.partner_save_nights(p_property text, p_room uuid, p_start date, p_end date, p_rate integer, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.portal_properties;
  prior jsonb;
  revised jsonb;
begin
  if not public.partner_can_manage(p_property) then raise exception 'Property access required' using errcode = '42501'; end if;
  select * into strict p from public.portal_properties where id = p_property for update;
  if p_start is null or p_end is null or p_end - p_start not between 0 and 365 or p_rate < 0
    or p_room is null or not (p.room_inventory ? p_room::text) then raise exception 'Invalid dates or room type'; end if;
  prior := coalesce(p.night_overrides->p_room::text,'{}'::jsonb);
  select jsonb_object_agg(p_start+d,
    coalesce(prior->((p_start+d)::text),'{}'::jsonb) ||
    case when p_blocked is null then jsonb_build_object('rate',p_rate)
      else jsonb_build_object('blocked',p_blocked) end)
  into revised from generate_series(0,p_end-p_start) d;
  update public.portal_properties set night_overrides = jsonb_set(night_overrides,array[p_room::text],prior || revised)
  where id = p_property;
end;
$$;

create or replace function public.partner_calendar(p_property text, p_start date, p_end date)
returns table (room_id uuid, night date, rate integer, booked integer, available integer, meal_included boolean)
language sql stable security definer set search_path = '' as $$
  select r.key::uuid, p_start+d,
    coalesce((n.details->>'rate')::integer,
      (r.value->'weekday_rates'->>extract(dow from (p_start+d))::integer::text)::integer,
      (r.value->>'nightly_rate')::integer),
    case when public.partner_can_manage(p.id) then a.used::integer end,
    case when n.details->>'blocked' = 'true' then 0
      else greatest((r.value->>'units')::integer - a.used, 0)::integer end,
    coalesce(n.details->>'meal_included' = 'true',false)
  from public.portal_properties p cross join lateral jsonb_each(p.room_inventory) r
  cross join generate_series(0, case when p_end-p_start between 1 and 366 then p_end-p_start-1 else -1 end) d
  cross join lateral (select p.night_overrides->r.key->((p_start+d)::text) details) n
  cross join lateral (
    select coalesce(sum((b.rooms->>r.key)::integer),0) used from public.portal_reservations b
    where b.property_id = p.id and b.status <> 'cancelled'
      and b.check_in <= p_start+d and b.check_out > p_start+d and b.rooms ? r.key
  ) a
  where p.id = p_property and (p.published or public.partner_can_manage(p.id));
$$;

create or replace function public.partner_admin_property(p_id text, p_name text, p_kind text, p_published boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_published is null then
    insert into public.portal_properties (id, name, kind) values (p_id, p_name, p_kind);
  else
    if p_published and not exists (select 1 from public.portal_properties where id = p_id and room_inventory <> '{}'::jsonb) then
      raise exception 'Add a room type before publishing';
    end if;
    update public.portal_properties set published = p_published where id = p_id;
  end if;
end;
$$;

create or replace function public.partner_reserve(
  p_property text, p_request uuid, p_source text, p_start date, p_end date,
  p_name text, p_phone text, p_guests integer, p_meal boolean, p_rooms jsonb,
  p_expected_total bigint default null
) returns public.portal_reservations language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_property public.portal_properties;
  v_booking public.portal_reservations;
  v_stay bigint;
  v_meals bigint;
  v_included integer;
  v_capacity bigint;
  v_available boolean;
  v_phone text;
  v_rates jsonb;
begin
  if v_actor is null or p_source is null or p_source not in ('online','phone','walk-in') then
    raise exception 'Booking access required' using errcode = '42501';
  end if;
  if p_source = 'online' then
    select phone into v_phone from auth.users where id = v_actor and phone_confirmed_at is not null;
    if v_phone is null or regexp_replace(v_phone,'[^0-9]','','g') <> regexp_replace(coalesce(p_phone,''),'[^0-9]','','g') then
      raise exception 'Verify the booking mobile number first' using errcode = '42501';
    end if;
  elsif not public.partner_can_manage(p_property) then
    raise exception 'Property access required' using errcode = '42501';
  end if;
  if p_request is null then raise exception 'Booking request ID required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || p_request::text, 0));
  select * into v_booking from public.portal_reservations where actor = v_actor and request_id = p_request;
  if found then
    if (v_booking.property_id,v_booking.source,v_booking.check_in,v_booking.check_out,v_booking.guest_name,v_booking.guest_phone,v_booking.guests,v_booking.meal,v_booking.rooms)
      is distinct from (p_property,p_source,p_start,p_end,btrim(p_name),btrim(p_phone),p_guests,p_meal,p_rooms) then
      raise exception 'Booking request ID was already used for different details';
    end if;
    return v_booking;
  end if;
  select * into v_property from public.portal_properties where id = p_property for update;
  if not found or (p_source = 'online' and not v_property.published) then raise exception 'Property unavailable'; end if;
  if p_source = 'online' and not v_property.online_reservations then raise exception 'Online reservations are unavailable'; end if;
  if p_source <> 'online' and not public.partner_can_manage(p_property) then
    raise exception 'Property access required' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end - p_start not between 1 and 366
    or (p_source = 'online' and p_start < (now() at time zone 'Asia/Kolkata')::date)
    or coalesce(p_guests,0) < 1 or p_meal is null
    or nullif(btrim(p_name),'') is null or nullif(btrim(p_phone),'') is null
    or jsonb_typeof(p_rooms) is distinct from 'object' or p_rooms = '{}'::jsonb then
    raise exception 'Invalid booking details';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_rooms) q
    where not (v_property.room_inventory ? q.key) or q.value is null or q.value !~ '^[1-9][0-9]{0,2}$|^1000$'
  ) then raise exception 'Invalid room selection'; end if;
  select sum((v_property.room_inventory->q.key->>'capacity')::bigint * q.value::integer) into v_capacity
    from jsonb_each_text(p_rooms) q;
  if p_guests > v_capacity then raise exception 'Guest count exceeds room capacity'; end if;

  select sum(c.rate::bigint * q.value::integer), bool_and(c.available >= q.value::integer),
    jsonb_agg(jsonb_build_object('room_id',c.room_id,'night',c.night,'quantity',q.value::integer,'rate',c.rate) order by c.night,c.room_id)
    into v_stay, v_available, v_rates
    from public.partner_calendar(p_property,p_start,p_end) c join jsonb_each_text(p_rooms) q on c.room_id::text = q.key;
  if v_available is distinct from true then raise exception 'Selected rooms are unavailable'; end if;

  select count(*) into v_included from (
    select c.night from public.partner_calendar(p_property,p_start,p_end) c
    where p_rooms ? c.room_id::text group by c.night having bool_and(c.meal_included)
  ) included;
  v_meals := case when p_meal and v_included < p_end - p_start then p_guests::bigint * v_property.meal_rate else 0 end;
  if p_source = 'online' and p_expected_total is distinct from v_stay + v_meals then
    raise exception 'Rates changed. Review the current price before booking';
  end if;
  insert into public.portal_reservations (
    actor,request_id,property_id,source,status,check_in,check_out,guest_name,guest_phone,guests,meal,rooms,stay_total,meal_total,meal_included_nights,nightly_rates
  ) values (
    v_actor,p_request,p_property,p_source,case when p_source = 'online' then 'pending' else 'confirmed' end,
    p_start,p_end,btrim(p_name),btrim(p_phone),p_guests,p_meal,p_rooms,v_stay,v_meals,v_included,v_rates
  ) returning * into v_booking;
  return v_booking;
end;
$$;

create or replace function public.partner_reservation_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare b public.portal_reservations;
begin
  select * into b from public.portal_reservations where id = p_id;
  if not found or not public.partner_can_manage(b.property_id) then raise exception 'Reservation access required' using errcode = '42501'; end if;
  perform 1 from public.portal_properties where id = b.property_id for update;
  select * into strict b from public.portal_reservations where id = p_id for update;
  if not public.partner_can_manage(b.property_id) or (b.source = 'online' and p_status in ('confirmed','cancelled') and not public.partner_is_admin()) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if b.status = p_status then return; end if;
  if not coalesce(
    (b.status = 'pending' and p_status in ('confirmed','cancelled'))
    or (b.status = 'confirmed' and p_status in ('arrived','cancelled'))
    or (b.status = 'arrived' and p_status = 'departed'), false
  ) then raise exception 'Invalid reservation status change'; end if;
  update public.portal_reservations set status = p_status where id = p_id;
end;
$$;

create or replace function public.partner_dashboard(p_start date, p_end date, p_property text, p_owner uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with properties as (
    select id from public.portal_properties p
    where public.partner_can_manage(id) and (p_property is null or id = p_property)
      and (p_owner is null or (public.partner_is_admin() and p_owner = any(p.owner_ids)))
  ), bookings as (
    select r.* from public.portal_reservations r join properties p on p.id = r.property_id
    where r.check_in < p_end and r.check_out >= p_start
  ), nights as (
    select c.night, sum(c.booked) as booked, sum(c.available) as available
    from properties p cross join lateral public.partner_calendar(p.id,p_start,p_end) c group by c.night
  )
  select jsonb_build_object(
    'bookings', (select count(*) from bookings where status <> 'cancelled' and check_out > p_start),
    'cancelled', (select count(*) from bookings where status = 'cancelled' and check_out > p_start),
    'arrivals', coalesce((select jsonb_agg(to_jsonb(a) order by check_in) from (
      select id, guest_name, property_id, check_in from bookings where status = 'confirmed' and check_in >= p_start order by check_in limit 8
    ) a),'[]'::jsonb),
    'departures', coalesce((select jsonb_agg(to_jsonb(d) order by check_out) from (
      select id, guest_name, property_id, check_out from bookings where status in ('confirmed','arrived') and check_out < p_end order by check_out limit 8
    ) d),'[]'::jsonb),
    'nights', coalesce((select jsonb_agg(to_jsonb(n) order by night) from nights n),'[]'::jsonb)
  );
$$;

create or replace function public.partner_import_reservation(p_details jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_reference text := btrim(p_details->>'reference');
  v_property text := p_details->>'property';
  v_actor uuid := (p_details->>'actor')::uuid;
  v_source text := p_details->>'source';
  v_status text := p_details->>'status';
  v_start date := (p_details->>'check_in')::date;
  v_end date := (p_details->>'check_out')::date;
  v_guests integer := (p_details->>'guests')::integer;
  v_rooms jsonb := p_details->'rooms';
  v_included integer := coalesce((p_details->>'meal_included_nights')::integer,0);
  v_stay bigint := (p_details->>'stay_total')::bigint;
  v_meals bigint := (p_details->>'meal_total')::bigint;
  v_import public.portal_reservations;
  v_fingerprint text := encode(sha256(convert_to(p_details::text,'UTF8')),'hex');
  p public.portal_properties;
  v_id uuid;
begin
  if nullif(v_reference,'') is null or char_length(v_reference) > 150 then
    raise exception 'A unique legacy booking reference is required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('partner-import:' || v_reference,0));
  select * into v_import from public.portal_reservations where import_reference = v_reference;
  if found then
    if v_import.import_fingerprint is distinct from v_fingerprint then raise exception 'Legacy reference already imported with different details'; end if;
    return v_import.id;
  end if;
  select * into p from public.portal_properties where id = v_property for update;
  if not found then raise exception 'Unknown property'; end if;
  if v_start is null or v_end is null or v_end - v_start not between 1 and 366
    or coalesce(v_guests,0) < 1 or v_included not between 0 and v_end - v_start
    or coalesce(v_stay,-1) < 0 or coalesce(v_meals,-1) < 0
    or nullif(btrim(p_details->>'guest_name'),'') is null or nullif(btrim(p_details->>'guest_phone'),'') is null
    or jsonb_typeof(v_rooms) is distinct from 'object' or v_rooms = '{}'::jsonb then
    raise exception 'Incomplete legacy reservation details';
  end if;
  if v_actor is null or not exists (select 1 from auth.users where id = v_actor) then
    raise exception 'Use the verified guest Auth ID or the importing administrator Auth ID';
  end if;
  if exists (
    select 1 from jsonb_each_text(v_rooms) q
    where not (p.room_inventory ? q.key) or q.value is null or q.value !~ '^[1-9][0-9]{0,2}$|^1000$'
  ) then raise exception 'Invalid legacy room selection'; end if;
  if v_status <> 'cancelled' and exists (
    select 1 from jsonb_each_text(v_rooms) q cross join generate_series(0,v_end-v_start-1) d
    where v_start+d >= (now() at time zone 'Asia/Kolkata')::date
      and q.value::integer + coalesce((select sum((b.rooms->>q.key)::integer)
        from public.portal_reservations b where b.property_id = v_property and b.status <> 'cancelled'
        and b.check_in <= v_start+d and b.check_out > v_start+d),0) > (p.room_inventory->q.key->>'units')::integer
  ) then raise exception 'Legacy reservation exceeds current inventory. Verify the booking before retrying.'; end if;

  insert into public.portal_reservations (
    actor,request_id,property_id,source,status,check_in,check_out,guest_name,guest_phone,guests,meal,rooms,stay_total,meal_total,meal_included_nights,import_reference,import_fingerprint
  ) values (
    v_actor,gen_random_uuid(),v_property,v_source,v_status,v_start,v_end,btrim(p_details->>'guest_name'),
    btrim(p_details->>'guest_phone'),v_guests,coalesce((p_details->>'meal')::boolean,false),v_rooms,v_stay,v_meals,v_included,v_reference,v_fingerprint
  ) returning id into v_id;
  return v_id;
end;
$$;

drop table partners_private.imports, partners_private.allocations, partners_private.settings,
  public.portal_night_overrides, public.portal_room_types, public.portal_property_assignments, public.portal_accounts;

create view public.portal_accounts as select * from partners_private.accounts();
create view public.portal_property_assignments as select * from partners_private.assignments();
create view public.portal_room_types as select * from partners_private.rooms();

revoke all on public.portal_accounts, public.portal_property_assignments, public.portal_room_types from public, anon, authenticated;
grant select on public.portal_accounts to authenticated, service_role;
grant select on public.portal_property_assignments to authenticated;
grant select on public.portal_room_types to anon, authenticated, service_role;

-- Public clients can read listing fields, while owner IDs and internal inventory stay behind RPCs.
revoke select on public.portal_properties from anon, authenticated;
grant select (id,kind,name,location,description,amenities,sleeping,house_rules,check_in,check_out,photos,published,meal_rate)
  on public.portal_properties to anon, authenticated;
commit;
