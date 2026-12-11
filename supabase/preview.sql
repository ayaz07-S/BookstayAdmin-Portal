-- Apply only to the Supabase project shared by the two preview deployments.
begin;
insert into public.portal_properties (id,kind,name,location,description,published)
values ('preview-hotel','hotel','Karjat River House','Karjat, Maharashtra','Test hotel for the Bookstay partner preview.',true)
on conflict (id) do nothing;
insert into public.portal_room_types (property_id,name,units,capacity,nightly_rate)
values ('preview-hotel','Garden double',3,2,4200), ('preview-hotel','Family suite',2,4,6200)
on conflict (property_id,name) do nothing;
update public.portal_properties set published = true where id = 'soulstone-villa';
update partners_private.settings set online_reservations = true where singleton;
commit;
