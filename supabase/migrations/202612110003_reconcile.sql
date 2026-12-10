begin;

create table partners_private.imports (
  reference text primary key,
  reservation_id uuid not null unique references public.partner_reservations,
  details jsonb not null
);

create function public.partner_import_reservation(p_details jsonb)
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
  perform 1 from public.partner_properties where id = v_property for update;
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
    left join public.partner_rooms r on r.id::text = q.key and r.property_id = v_property
    where r.id is null or q.value is null or q.value !~ '^[1-9][0-9]{0,2}$|^1000$'
  ) then raise exception 'Invalid legacy room selection'; end if;
  if v_status <> 'cancelled' and exists (
    select 1 from jsonb_each_text(v_rooms) q
    join public.partner_rooms r on r.id::text = q.key
    cross join generate_series(0,v_end - v_start - 1) d
    where v_start + d >= (now() at time zone 'Asia/Kolkata')::date
      and q.value::integer + coalesce((select sum(a.quantity) from partners_private.allocations a
        where a.room_id = r.id and a.night = v_start + d),0) > r.units
  ) then raise exception 'Legacy reservation exceeds current inventory. Verify the booking before retrying.'; end if;

  insert into public.partner_reservations (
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
      join public.partner_rooms r on r.id::text = q.key
      cross join generate_series(0,v_end - v_start - 1) d
      left join public.partner_nights n on n.room_id = r.id and n.night = v_start + d;
  end if;
  insert into partners_private.imports values (v_reference,v_id,p_details);
  return v_id;
end;
$$;

revoke execute on function public.partner_import_reservation(jsonb) from public, anon, authenticated;
grant execute on function public.partner_import_reservation(jsonb) to service_role;
commit;
