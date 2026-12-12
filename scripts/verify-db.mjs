import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key, phone text, phone_confirmed_at timestamptz, email text, raw_app_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
create table storage.buckets (id text, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select string_to_array(name,'/');
$$;
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated;
grant select,insert,delete on storage.objects to anon, authenticated;
`);
for (const file of ["supabase/migrations/202612110001_partners.sql","supabase/migrations/202612110002_soulstone.sql",
  "supabase/migrations/202612110003_reconcile.sql","supabase/migrations/202612110004_portal_table_names.sql"]) {
  await db.exec(await readFile(file,"utf8"));
}

await db.exec("insert into public.portal_properties (id,kind,name,published) values ('preview-hotel','hotel','Preview Hotel',false)");
await db.exec("insert into public.portal_room_types (property_id,name,units,capacity,nightly_rate) values ('preview-hotel','Garden double',3,2,4200)");
await db.exec("update public.portal_properties set published = true where id = 'soulstone-villa'");
await db.exec("update partners_private.settings set online_reservations = true");
const admin = "00000000-0000-0000-0000-000000000001";
const villaOwner = "00000000-0000-0000-0000-000000000002";
const hotelOwner = "00000000-0000-0000-0000-000000000003";
const guest = "00000000-0000-0000-0000-000000000004";
await db.query("insert into auth.users (id,phone,phone_confirmed_at) values ($1,null,null),($2,null,null),($3,null,null),($4,'+919876543210',now())", [admin,villaOwner,hotelOwner,guest]);
await db.query("insert into public.portal_accounts (id,email,role) values ($1,'admin@example.com','admin'),($2,'villa@example.com','owner'),($3,'hotel@example.com','owner')",[admin,villaOwner,hotelOwner]);
await db.query("insert into public.portal_property_assignments values ($1,'soulstone-villa'),($2,'preview-hotel')",[villaOwner,hotelOwner]);
await db.exec(await readFile("supabase/migrations/202612110005_two_portal_tables.sql", "utf8"));
await db.exec(await readFile("supabase/migrations/202612130001_portal_read_functions.sql", "utf8"));
await db.exec(await readFile("supabase/migrations/202612130002_remove_portal_views.sql", "utf8"));
assert.deepEqual((await db.query("select tablename from pg_tables where schemaname in ('public','partners_private') order by tablename")).rows,
  [{tablename:"portal_properties"},{tablename:"portal_reservations"}]);
assert.equal((await db.query("select viewname from pg_views where schemaname = 'public' and viewname like 'portal_%'")).rows.length,0);
async function as(user, role="authenticated") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
  await db.exec("set role " + role);
}
const rows = async (sql,args) => (await db.query(sql,args)).rows;
await as("", "anon");
await assert.rejects(db.exec("select * from public.partner_read_accounts()"), /permission denied/);
await assert.rejects(db.exec("select * from public.partner_read_assignments()"), /permission denied/);
assert.equal((await rows("select id from public.portal_properties")).length,1);
await assert.rejects(db.exec("select owner_ids from public.portal_properties"), /permission denied/);
assert.ok((await rows("select * from public.partner_calendar('preview-hotel','2026-12-25','2026-12-26')")).length === 0);
assert.deepEqual((await rows("select rate, meal_included, booked from public.partner_calendar('soulstone-villa','2026-12-24','2027-01-02') order by night"))
  .map(n=>[n.rate,n.meal_included,n.booked]),[[15000,false,null],[25000,false,null],[25000,false,null],[18000,false,null],[15000,false,null],[15000,false,null],[15000,false,null],[70000,true,null],[18000,false,null]]);

await as(villaOwner);
assert.equal((await rows("select role from public.partner_read_accounts()"))[0].role,"owner");
assert.equal((await rows("select id from public.portal_properties")).length,1);
assert.equal((await rows("update public.portal_properties set name='No' where id='preview-hotel' returning id")).length,0);
await assert.rejects(db.exec("insert into storage.objects values ('partner-photos','preview-hotel/x.webp')"),/row-level security/);
await db.exec("insert into storage.objects values ('partner-photos','soulstone-villa/x.webp')");
await db.exec("select public.partner_append_photo('soulstone-villa','soulstone-villa/x.webp')");
await as("", "anon");
await assert.rejects(db.exec("select * from public.partner_read_accounts()"), /permission denied/);
await assert.rejects(db.exec("select * from public.partner_read_assignments()"), /permission denied/);
assert.equal((await rows("select * from storage.objects")).length,1);

await as(admin);
assert.equal((await rows("select id from public.portal_properties")).length,2);
await db.exec("select public.partner_admin_property('preview-hotel','','',true)");
await db.query("select public.partner_set_assignment($1,'preview-hotel',false)",[hotelOwner]);
assert.equal((await rows("select owner_id from public.partner_read_assignments() where property_id='preview-hotel'")).length,0);
await db.query("select public.partner_set_assignment($1,'preview-hotel',true)",[hotelOwner]);
await db.exec("select public.partner_save_room('soulstone-villa',null,'Garden suite',2,2,4500)");
assert.equal((await rows("select id from public.partner_read_rooms('soulstone-villa') where property_id='soulstone-villa'")).length,2);
const [suite] = await rows("select id from public.partner_read_rooms('soulstone-villa') where name='Garden suite'");
await db.query("select public.partner_save_nights('soulstone-villa',$1,'2026-12-25','2026-12-25',5000,null)",[suite.id]);
await db.query("select public.partner_save_nights('soulstone-villa',$1,'2026-12-25','2026-12-25',null,true)",[suite.id]);
assert.deepEqual((await rows("select rate,available from public.partner_calendar('soulstone-villa','2026-12-25','2026-12-26') where room_id=$1",[suite.id]))[0],{rate:5000,available:0});
const [hotel] = await rows("select id from public.partner_read_rooms('preview-hotel') where name='Garden double'");
const [villa] = await rows("select id from public.partner_read_rooms('soulstone-villa') where property_id='soulstone-villa' and name='Whole villa'");
const start = new Date(Date.now()+86400000*14).toISOString().slice(0,10);
const end = new Date(Date.now()+86400000*15).toISOString().slice(0,10);
const key = n => "10000000-0000-0000-0000-" + String(n).padStart(12,"0");
async function reserve({property="preview-hotel", room=hotel.id, source="walk-in", n=1, units=1, from=start, to=end, meal=false, amount=null, guests=2}={}) {
  const [data] = await rows("select * from public.partner_reserve($1,$2,$3,$4,$5,'Test Guest','+919876543210',$6,$7,$8,$9)",
    [property,key(n),source,from,to,guests,meal,JSON.stringify({[room]:units}),amount]);
  return data;
}

await as(villaOwner);
await assert.rejects(reserve(), /access required/);
await as(hotelOwner);
const walkin = await reserve({units:2});
assert.equal(walkin.id, (await reserve({units:2})).id);
await assert.rejects(reserve({units:1}), /different details/);
const before = (await rows("select public.partner_dashboard($1,$2,'preview-hotel',null) as report",[start,end]))[0].report;
assert.equal(before.bookings,1);
assert.equal(before.nights[0].booked,2);
await assert.rejects(reserve({units:2,n:2}), /unavailable/);

await as(guest);
await assert.rejects(reserve({source:"online",n:2,amount:4300}), /Rates changed/);
const online = await reserve({source:"online",n:2,amount:4200});
assert.equal(online.status,"pending");
assert.equal((await rows("select * from public.portal_reservations")).length,1);
await as(hotelOwner);
await assert.rejects(reserve({n:3}), /unavailable/);
await assert.rejects(db.query("select public.partner_reservation_status($1,'confirmed')",[online.id]), /Administrator/);
await assert.rejects(db.query("select public.partner_reservation_status($1,'cancelled')",[online.id]), /Administrator/);
await db.query("select public.partner_reservation_status($1,'cancelled')",[walkin.id]);
await db.query("select public.partner_reservation_status($1,'cancelled')",[walkin.id]);
assert.equal((await rows("select available from public.partner_calendar('preview-hotel',$1,$2) where room_id=$3",[start,end,hotel.id]))[0].available,2);
await as(villaOwner);
assert.equal((await rows("select * from public.portal_reservations")).length,0);
const multi = (await rows("select * from public.partner_reserve('soulstone-villa',$1,'phone',$2,$3,'Multi-room Guest','1234',3,false,$4,null)",
  [key(10),start,end,JSON.stringify({[villa.id]:1,[suite.id]:2})]))[0];
assert.equal(Object.keys(multi.rooms).length,2);
assert.equal(multi.nightly_rates.reduce((total, night) => total + night.quantity,0),3);
await assert.rejects(reserve({property:"soulstone-villa",room:suite.id,n:11}),/unavailable/);
await db.query("select public.partner_reservation_status($1,'cancelled')",[multi.id]);
const meal = await reserve({property:"soulstone-villa",room:villa.id,n:5,from:"2026-12-30",to:"2027-01-01",meal:true});
assert.equal(Number(meal.stay_total),85000);
assert.equal(Number(meal.meal_total),2400);
assert.equal(meal.meal_included_nights,1);
await as(admin);
assert.equal((await rows("select * from public.portal_reservations")).length,4);
await db.query("select public.partner_reservation_status($1,'confirmed')",[online.id]);
await as(hotelOwner);
await db.query("select public.partner_reservation_status($1,'arrived')",[online.id]);
await db.query("select public.partner_reservation_status($1,'departed')",[online.id]);
await as(admin);
await db.query("select public.partner_set_owner_active($1,false)",[hotelOwner]);
await as(hotelOwner);
assert.equal((await rows("select * from public.portal_reservations")).length,0);
await assert.rejects(reserve({n:9}), /access required/);
const details = { reference: "TEST-001", property: "preview-hotel", actor: admin, source: "online", status: "confirmed",
  check_in: start, check_out: end, guest_name: "Reviewed Guest", guest_phone: "+919876543210",
  guests: 2, rooms: { [hotel.id]: 2 }, stay_total: 8000, meal_total: 0 };
const backfill = payload => rows("select public.partner_import_reservation($1) as id",[JSON.stringify(payload)]);
await assert.rejects(backfill(details), /permission denied/);
await as("", "service_role");
const [firstImport] = await backfill(details);
assert.deepEqual(await backfill(details), [firstImport]);
await assert.rejects(backfill({ ...details, stay_total: 7900 }), /already imported/);
await assert.rejects(backfill({ ...details, reference: "TEST-002" }), /exceeds current inventory/);
await db.close();
console.log("Pricing, publication, role isolation, uploads, inventory, idempotency, reservation transitions and reconciliation passed.");
