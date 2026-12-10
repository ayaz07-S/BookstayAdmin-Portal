begin;
create schema if not exists partners_private;
create table partners_private.settings (
  singleton boolean primary key default true check (singleton),
  online_reservations boolean not null default false
);
insert into partners_private.settings default values;

create table public.partner_accounts (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  role text not null check (role in ('admin','owner')),
  active boolean not null default true
);
create table public.partner_properties (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind text not null check (kind in ('villa','hotel')),
  name text not null check (btrim(name) <> ''),
  location text not null default '',
  description text not null default '',
  amenities text[] not null default '{}',
  sleeping text not null default '',
  house_rules text[] not null default '{}',
  check_in time not null default '13:00',
  check_out time not null default '11:00',
  photos text[] not null default '{}',
  published boolean not null default false,
  meal_rate integer not null default 0 check (meal_rate >= 0)
);
create table public.partner_assignments (
  owner_id uuid references public.partner_accounts on delete cascade,
  property_id text references public.partner_properties on delete cascade,
  primary key (owner_id, property_id)
);
create table public.partner_rooms (
  id uuid primary key default gen_random_uuid(),
  property_id text not null references public.partner_properties,
  name text not null check (btrim(name) <> ''),
  units integer not null check (units between 1 and 1000),
  capacity integer not null check (capacity between 1 and 1000),
  nightly_rate integer not null check (nightly_rate >= 0),
  weekday_rates jsonb not null default '{}',
  unique (property_id, name)
);
create table public.partner_nights (
  room_id uuid references public.partner_rooms,
  night date,
  rate integer check (rate >= 0),
  blocked boolean not null default false,
  meal_included boolean not null default false,
  primary key (room_id, night)
);
create table public.partner_reservations (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  request_id uuid not null,
  property_id text not null references public.partner_properties,
  source text not null check (source in ('online','phone','walk-in')),
  status text not null check (status in ('pending','confirmed','arrived','departed','cancelled')),
  check_in date not null,
  check_out date not null check (check_out > check_in),
  guest_name text not null,
  guest_phone text not null,
  guests integer not null check (guests > 0),
  meal boolean not null,
  rooms jsonb not null,
  stay_total bigint not null,
  meal_total bigint not null,
  meal_included_nights integer not null,
  created_at timestamptz not null default now(),
  unique (actor, request_id)
);
create table partners_private.allocations (
  reservation_id uuid references public.partner_reservations,
  room_id uuid references public.partner_rooms,
  night date not null,
  quantity integer not null check (quantity > 0),
  rate integer not null,
  primary key (room_id, night, reservation_id)
);
create index on public.partner_reservations (property_id, check_in, check_out);
create index on partners_private.allocations (reservation_id);

create function public.partner_is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.partner_accounts where id = auth.uid() and active and role = 'admin');
$$;
create function public.partner_can_manage(p_property text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.partner_is_admin() or exists (
    select 1 from public.partner_accounts a join public.partner_assignments s on s.owner_id = a.id
    where a.id = auth.uid() and a.active and a.role = 'owner' and s.property_id = p_property
  );
$$;
alter table public.partner_accounts enable row level security;
alter table public.partner_properties enable row level security;
alter table public.partner_assignments enable row level security;
alter table public.partner_rooms enable row level security;
alter table public.partner_nights enable row level security;
alter table public.partner_reservations enable row level security;

create policy account_read on public.partner_accounts for select to authenticated using ((id = auth.uid() and active) or public.partner_is_admin());
create policy assignment_read on public.partner_assignments for select to authenticated using (public.partner_is_admin() or (owner_id = auth.uid() and public.partner_can_manage(property_id)));
create policy assignment_admin on public.partner_assignments for all to authenticated using (public.partner_is_admin()) with check (public.partner_is_admin() and exists (select 1 from public.partner_accounts a where a.id = owner_id and a.role = 'owner'));
create policy property_read on public.partner_properties for select using (published or public.partner_can_manage(id));
create policy property_edit on public.partner_properties for update to authenticated using (public.partner_can_manage(id)) with check (public.partner_can_manage(id));
create policy room_read on public.partner_rooms for select using (exists (select 1 from public.partner_properties p where p.id = property_id));
create policy night_read on public.partner_nights for select using (exists (select 1 from public.partner_rooms r where r.id = room_id));
create policy reservation_read on public.partner_reservations for select to authenticated using (public.partner_can_manage(property_id) or (source = 'online' and actor = auth.uid()));

revoke all on public.partner_accounts, public.partner_assignments, public.partner_properties, public.partner_rooms, public.partner_nights, public.partner_reservations from public, anon, authenticated;
grant select on public.partner_properties, public.partner_rooms, public.partner_nights to anon, authenticated;
grant select on public.partner_accounts, public.partner_assignments, public.partner_reservations to authenticated;
grant insert, delete on public.partner_assignments to authenticated;
grant update (name, location, description, amenities, sleeping, house_rules, check_in, check_out, photos) on public.partner_properties to authenticated;
grant all on public.partner_accounts to service_role;

create function public.partner_admin_property(p_id text, p_name text, p_kind text, p_published boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_published is null then
    insert into public.partner_properties (id, name, kind) values (p_id, p_name, p_kind);
  else
    if p_published and not exists (select 1 from public.partner_rooms where property_id = p_id) then
      raise exception 'Add a room type before publishing';
    end if;
    update public.partner_properties set published = p_published where id = p_id;
  end if;
end;
$$;

create function public.partner_append_photo(p_property text, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_can_manage(p_property) or split_part(p_path,'/',1) is distinct from p_property
    or not exists (select 1 from storage.objects o where o.bucket_id = 'partner-photos' and o.name = p_path) then
    raise exception 'Photo access required' using errcode = '42501';
  end if;
  update public.partner_properties set photos = array_append(photos,p_path)
  where id = p_property and not (p_path = any(photos));
end;
$$;

create function public.partner_save_room(p_property text, p_room uuid, p_name text, p_units integer, p_capacity integer, p_rate integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_kind text;
begin
  if not public.partner_can_manage(p_property) then raise exception 'Property access required' using errcode = '42501'; end if;
  select kind into strict v_kind from public.partner_properties where id = p_property for update;
  if v_kind = 'villa' and (p_units <> 1 or (p_room is null and exists (select 1 from public.partner_rooms where property_id = p_property))) then
    raise exception 'A villa has one bookable unit';
  end if;
  if p_room is null then
    insert into public.partner_rooms (property_id, name, units, capacity, nightly_rate) values (p_property, p_name, p_units, p_capacity, p_rate);
  else
    if exists (select 1 from partners_private.allocations where room_id = p_room and night >= (now() at time zone 'Asia/Kolkata')::date group by night having sum(quantity) > p_units) then
      raise exception 'Quantity is below existing reservations';
    end if;
    update public.partner_rooms set name = p_name, units = p_units, capacity = p_capacity, nightly_rate = p_rate where property_id = p_property and id = p_room;
    if not found then raise exception 'Unknown room type'; end if;
  end if;
end;
$$;

create function public.partner_save_nights(p_property text, p_room uuid, p_start date, p_end date, p_rate integer, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_can_manage(p_property) then raise exception 'Property access required' using errcode = '42501'; end if;
  perform 1 from public.partner_properties where id = p_property for update;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 365
    or not exists (select 1 from public.partner_rooms where id = p_room and property_id = p_property) then
    raise exception 'Invalid dates or room type';
  end if;
  insert into public.partner_nights as n (room_id, night, rate, blocked)
    select p_room, p_start + d, p_rate, coalesce(p_blocked,false) from generate_series(0, p_end - p_start) as d
  on conflict (room_id, night) do update
    set rate = case when p_blocked is null then excluded.rate else n.rate end,
        blocked = coalesce(p_blocked,n.blocked);
end;
$$;

create function public.partner_calendar(p_property text, p_start date, p_end date)
returns table (room_id uuid, night date, rate integer, booked integer, available integer, meal_included boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, p_start + d,
    coalesce(n.rate, (r.weekday_rates ->> extract(dow from (p_start + d))::integer::text)::integer, r.nightly_rate),
    case when public.partner_can_manage(p_property) then coalesce(a.used,0)::integer end,
    case when coalesce(n.blocked,false) then 0 else greatest(r.units - coalesce(a.used,0),0)::integer end,
    coalesce(n.meal_included,false)
  from public.partner_rooms r join public.partner_properties p on p.id = r.property_id
  cross join generate_series(0, case when p_end - p_start between 1 and 366 then p_end - p_start - 1 else -1 end) d
  left join public.partner_nights n on n.room_id = r.id and n.night = p_start + d
  left join lateral (select sum(x.quantity) used from partners_private.allocations x where x.room_id = r.id and x.night = p_start + d) a on true
  where p.id = p_property and (p.published or public.partner_can_manage(p.id));
$$;

create function public.partner_reserve(
  p_property text, p_request uuid, p_source text, p_start date, p_end date,
  p_name text, p_phone text, p_guests integer, p_meal boolean, p_rooms jsonb,
  p_expected_total bigint default null
) returns public.partner_reservations language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_property public.partner_properties;
  v_booking public.partner_reservations;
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
  select * into v_booking from public.partner_reservations where actor = v_actor and request_id = p_request;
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
  select * into v_property from public.partner_properties where id = p_property for update;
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
    left join public.partner_rooms r on r.id::text = q.key and r.property_id = p_property
    where r.id is null or q.value is null or q.value !~ '^[1-9][0-9]{0,2}$|^1000$'
  ) then raise exception 'Invalid room selection'; end if;
  select sum(r.capacity::bigint * q.value::integer) into v_capacity
    from jsonb_each_text(p_rooms) q join public.partner_rooms r on r.id::text = q.key;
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
  insert into public.partner_reservations (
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

create function public.partner_reservation_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare b public.partner_reservations;
begin
  select * into b from public.partner_reservations where id = p_id;
  if not found or not public.partner_can_manage(b.property_id) then raise exception 'Reservation access required' using errcode = '42501'; end if;
  perform 1 from public.partner_properties where id = b.property_id for update;
  select * into strict b from public.partner_reservations where id = p_id for update;
  if not public.partner_can_manage(b.property_id) or (b.source = 'online' and p_status in ('confirmed','cancelled') and not public.partner_is_admin()) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if b.status = p_status then return; end if;
  if not coalesce(
    (b.status = 'pending' and p_status in ('confirmed','cancelled'))
    or (b.status = 'confirmed' and p_status in ('arrived','cancelled'))
    or (b.status = 'arrived' and p_status = 'departed'), false
  ) then raise exception 'Invalid reservation status change'; end if;
  update public.partner_reservations set status = p_status where id = p_id;
  if p_status = 'cancelled' then delete from partners_private.allocations where reservation_id = p_id; end if;
end;
$$;

create function public.partner_dashboard(p_start date, p_end date, p_property text, p_owner uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with properties as (
    select id from public.partner_properties p
    where public.partner_can_manage(id) and (p_property is null or id = p_property)
      and (p_owner is null or (public.partner_is_admin() and exists (
        select 1 from public.partner_assignments a where a.owner_id = p_owner and a.property_id = p.id
      )))
  ), bookings as (
    select r.* from public.partner_reservations r join properties p on p.id = r.property_id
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

create function public.partner_set_owner_active(p_owner uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.partner_is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update public.partner_accounts set active = p_active where id = p_owner and role = 'owner';
end;
$$;

revoke execute on function public.partner_is_admin(), public.partner_can_manage(text),
  public.partner_admin_property(text,text,text,boolean), public.partner_save_room(text,uuid,text,integer,integer,integer),
  public.partner_save_nights(text,uuid,date,date,integer,boolean), public.partner_calendar(text,date,date),
  public.partner_reserve(text,uuid,text,date,date,text,text,integer,boolean,jsonb,bigint),
  public.partner_reservation_status(uuid,text), public.partner_dashboard(date,date,text,uuid),
  public.partner_set_owner_active(uuid,boolean) from public, anon, authenticated;
grant execute on function public.partner_is_admin(), public.partner_can_manage(text), public.partner_calendar(text,date,date) to anon, authenticated;
grant execute on function public.partner_admin_property(text,text,text,boolean), public.partner_save_room(text,uuid,text,integer,integer,integer),
  public.partner_save_nights(text,uuid,date,date,integer,boolean), public.partner_reserve(text,uuid,text,date,date,text,text,integer,boolean,jsonb,bigint),
  public.partner_reservation_status(uuid,text), public.partner_dashboard(date,date,text,uuid), public.partner_set_owner_active(uuid,boolean) to authenticated;
revoke execute on function public.partner_append_photo(text,text) from public, anon, authenticated;
grant execute on function public.partner_append_photo(text,text) to authenticated;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('partner-photos','partner-photos',false,4194304,array['image/jpeg','image/png','image/webp','image/avif']);

create policy partner_photo_read on storage.objects for select using (
  bucket_id = 'partner-photos' and exists (
    select 1 from public.partner_properties p where p.id = (storage.foldername(objects.name))[1]
      and (public.partner_can_manage(p.id) or (p.published and objects.name = any(p.photos)))
  )
);
create policy partner_photo_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'partner-photos' and public.partner_can_manage((storage.foldername(name))[1])
);
create policy partner_photo_delete on storage.objects for delete to authenticated using (
  bucket_id = 'partner-photos' and public.partner_can_manage((storage.foldername(name))[1])
);
commit;
