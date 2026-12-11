begin;

alter table public.partner_accounts rename to portal_accounts;
alter table public.partner_assignments rename to portal_property_assignments;
alter table public.partner_properties rename to portal_properties;
alter table public.partner_rooms rename to portal_room_types;
alter table public.partner_nights rename to portal_night_overrides;
alter table public.partner_reservations rename to portal_reservations;

create or replace function public.partner_is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.portal_accounts where id = auth.uid() and active and role = 'admin');
$$;

create or replace function public.partner_can_manage(p_property text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.partner_is_admin() or exists (
    select 1 from public.portal_accounts a join public.portal_property_assignments s on s.owner_id = a.id
    where a.id = auth.uid() and a.active and a.role = 'owner' and s.property_id = p_property
  );
$$;

create or replace function public.partner_admin_property(p_id text, p_name text, p_kind text, p_published boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_published is null then
    insert into public.portal_properties (id, name, kind) values (p_id, p_name, p_kind);
  else
    if p_published and not exists (select 1 from public.portal_room_types where property_id = p_id) then
      raise exception 'Add a room type before publishing';
    end if;
    update public.portal_properties set published = p_published where id = p_id;
  end if;
end;
$$;

create or replace function public.partner_append_photo(p_property text, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_can_manage(p_property) or split_part(p_path,'/',1) is distinct from p_property
    or not exists (select 1 from storage.objects o where o.bucket_id = 'partner-photos' and o.name = p_path) then
    raise exception 'Photo access required' using errcode = '42501';
  end if;
  update public.portal_properties set photos = array_append(photos,p_path)
  where id = p_property and not (p_path = any(photos));
end;
$$;

create or replace function public.partner_save_room(p_property text, p_room uuid, p_name text, p_units integer, p_capacity integer, p_rate integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_kind text;
begin
  if not public.partner_can_manage(p_property) then raise exception 'Property access required' using errcode = '42501'; end if;
  select kind into strict v_kind from public.portal_properties where id = p_property for update;
  if v_kind = 'villa' and (p_units <> 1 or (p_room is null and exists (select 1 from public.portal_room_types where property_id = p_property))) then
    raise exception 'A villa has one bookable unit';
  end if;
  if p_room is null then
    insert into public.portal_room_types (property_id, name, units, capacity, nightly_rate) values (p_property, p_name, p_units, p_capacity, p_rate);
  else
    if exists (select 1 from partners_private.allocations where room_id = p_room and night >= (now() at time zone 'Asia/Kolkata')::date group by night having sum(quantity) > p_units) then
      raise exception 'Quantity is below existing reservations';
    end if;
    update public.portal_room_types set name = p_name, units = p_units, capacity = p_capacity, nightly_rate = p_rate where property_id = p_property and id = p_room;
    if not found then raise exception 'Unknown room type'; end if;
  end if;
end;
$$;

create or replace function public.partner_save_nights(p_property text, p_room uuid, p_start date, p_end date, p_rate integer, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_can_manage(p_property) then raise exception 'Property access required' using errcode = '42501'; end if;
  perform 1 from public.portal_properties where id = p_property for update;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 365
    or not exists (select 1 from public.portal_room_types where id = p_room and property_id = p_property) then
    raise exception 'Invalid dates or room type';
  end if;
  insert into public.portal_night_overrides as n (room_id, night, rate, blocked)
    select p_room, p_start + d, p_rate, coalesce(p_blocked,false) from generate_series(0, p_end - p_start) as d
  on conflict (room_id, night) do update
    set rate = case when p_blocked is null then excluded.rate else n.rate end,
        blocked = coalesce(p_blocked,n.blocked);
end;
$$;

create or replace function public.partner_calendar(p_property text, p_start date, p_end date)
returns table (room_id uuid, night date, rate integer, booked integer, available integer, meal_included boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, p_start + d,
    coalesce(n.rate, (r.weekday_rates ->> extract(dow from (p_start + d))::integer::text)::integer, r.nightly_rate),
    case when public.partner_can_manage(p_property) then coalesce(a.used,0)::integer end,
    case when coalesce(n.blocked,false) then 0 else greatest(r.units - coalesce(a.used,0),0)::integer end,
    coalesce(n.meal_included,false)
  from public.portal_room_types r join public.portal_properties p on p.id = r.property_id
  cross join generate_series(0, case when p_end - p_start between 1 and 366 then p_end - p_start - 1 else -1 end) d
  left join public.portal_night_overrides n on n.room_id = r.id and n.night = p_start + d
  left join lateral (select sum(x.quantity) used from partners_private.allocations x where x.room_id = r.id and x.night = p_start + d) a on true
  where p.id = p_property and (p.published or public.partner_can_manage(p.id));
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
  if p_source = 'online' and not coalesce((select online_reservations from partners_private.settings where singleton),false) then
    raise exception 'Online reservations are unavailable';
  end if;
  select * into v_property from public.portal_properties where id = p_property for update;
  if not found or (p_source = 'online' and not v_property.published) then raise exception 'Property unavailable'; end if;
  if p_start is null or p_end is null or p_end - p_start not between 1 and 366
    or (p_source = 'online' and p_start < (now() at time zone 'Asia/Kolkata')::date)
    or coalesce(p_guests,0) < 1 or p_meal is null
    or nullif(btrim(p_name),'') is null or nullif(btrim(p_phone),'') is null
    or jsonb_typeof(p_rooms) is distinct from 'object' or p_rooms = '{}'::jsonb then
    raise exception 'Invalid booking details';
  end if;
  if exists (
    select 1 from jsonb_each_text(p_rooms) q
    left join public.portal_room_types r on r.id::text = q.key and r.property_id = p_property
    where r.id is null or q.value is null or q.value !~ '^[1-9][0-9]{0,2}$|^1000$'
  ) then raise exception 'Invalid room selection'; end if;
  select sum(r.capacity::bigint * q.value::integer) into v_capacity
    from jsonb_each_text(p_rooms) q join public.portal_room_types r on r.id::text = q.key;
  if p_guests > v_capacity then raise exception 'Guest count exceeds room capacity'; end if;

  select sum(c.rate::bigint * q.value::integer), bool_and(c.available >= q.value::integer)
    into v_stay, v_available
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
    actor,request_id,property_id,source,status,check_in,check_out,guest_name,guest_phone,guests,meal,rooms,stay_total,meal_total,meal_included_nights
  ) values (
    v_actor,p_request,p_property,p_source,case when p_source = 'online' then 'pending' else 'confirmed' end,
    p_start,p_end,btrim(p_name),btrim(p_phone),p_guests,p_meal,p_rooms,v_stay,v_meals,v_included
  ) returning * into v_booking;
  insert into partners_private.allocations (reservation_id,room_id,night,quantity,rate)
    select v_booking.id,c.room_id,c.night,q.value::integer,c.rate
    from public.partner_calendar(p_property,p_start,p_end) c join jsonb_each_text(p_rooms) q on c.room_id::text = q.key;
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
  if p_status = 'cancelled' then delete from partners_private.allocations where reservation_id = p_id; end if;
end;
$$;

create or replace function public.partner_dashboard(p_start date, p_end date, p_property text, p_owner uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with properties as (
    select id from public.portal_properties p
    where public.partner_can_manage(id) and (p_property is null or id = p_property)
      and (p_owner is null or (public.partner_is_admin() and exists (
        select 1 from public.portal_property_assignments a where a.owner_id = p_owner and a.property_id = p.id
      )))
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

create or replace function public.partner_set_owner_active(p_owner uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update public.portal_accounts set active = p_active where id = p_owner and role = 'owner';
end;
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
  v_import partners_private.imports;
  v_id uuid;
begin
  if nullif(v_reference,'') is null or char_length(v_reference) > 150 then
    raise exception 'A unique legacy booking reference is required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('partner-import:' || v_reference,0));
  select * into v_import from partners_private.imports where reference = v_reference;
  if found then
    if v_import.details is distinct from p_details then raise exception 'Legacy reference already imported with different details'; end if;
    return v_import.reservation_id;
  end if;
  perform 1 from public.portal_properties where id = v_property for update;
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
    left join public.portal_room_types r on r.id::text = q.key and r.property_id = v_property
    where r.id is null or q.value is null or q.value !~ '^[1-9][0-9]{0,2}$|^1000$'
  ) then raise exception 'Invalid legacy room selection'; end if;
  if v_status <> 'cancelled' and exists (
    select 1 from jsonb_each_text(v_rooms) q
    join public.portal_room_types r on r.id::text = q.key
    cross join generate_series(0,v_end - v_start - 1) d
    where v_start + d >= (now() at time zone 'Asia/Kolkata')::date
      and q.value::integer + coalesce((select sum(a.quantity) from partners_private.allocations a
        where a.room_id = r.id and a.night = v_start + d),0) > r.units
  ) then raise exception 'Legacy reservation exceeds current inventory. Verify the booking before retrying.'; end if;

  insert into public.portal_reservations (
    actor,request_id,property_id,source,status,check_in,check_out,guest_name,guest_phone,guests,meal,rooms,stay_total,meal_total,meal_included_nights
  ) values (
    v_actor,gen_random_uuid(),v_property,v_source,v_status,v_start,v_end,btrim(p_details->>'guest_name'),
    btrim(p_details->>'guest_phone'),v_guests,coalesce((p_details->>'meal')::boolean,false),v_rooms,v_stay,v_meals,v_included
  ) returning id into v_id;
  if v_status <> 'cancelled' then
    insert into partners_private.allocations (reservation_id,room_id,night,quantity,rate)
      select v_id,r.id,v_start + d,q.value::integer,
        coalesce(n.rate,(r.weekday_rates ->> extract(dow from (v_start + d))::integer::text)::integer,r.nightly_rate)
      from jsonb_each_text(v_rooms) q
      join public.portal_room_types r on r.id::text = q.key
      cross join generate_series(0,v_end - v_start - 1) d
      left join public.portal_night_overrides n on n.room_id = r.id and n.night = v_start + d;
  end if;
  insert into partners_private.imports values (v_reference,v_id,p_details);
  return v_id;
end;
$$;

commit;
