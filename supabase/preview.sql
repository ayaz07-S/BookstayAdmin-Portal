-- Apply only to the Supabase project shared by the two preview deployments.
begin;
insert into public.portal_properties (id,kind,name,location,description,published)
values ('preview-hotel','hotel','Karjat River House','Karjat, Maharashtra','Test hotel for the Bookstay partner preview.',true)
on conflict (id) do nothing;
update public.portal_properties set room_inventory = jsonb_build_object(
  gen_random_uuid(), jsonb_build_object('name','Garden double','units',3,'capacity',2,'nightly_rate',4200,'weekday_rates','{}'::jsonb),
  gen_random_uuid(), jsonb_build_object('name','Family suite','units',2,'capacity',4,'nightly_rate',6200,'weekday_rates','{}'::jsonb)
) where id = 'preview-hotel' and room_inventory = '{}'::jsonb;
update public.portal_properties set published = true, online_reservations = true where id in ('soulstone-villa','preview-hotel');
commit;
