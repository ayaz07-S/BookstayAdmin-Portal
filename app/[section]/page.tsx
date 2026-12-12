import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { partner } from "../../lib/supabase";
import { addDays, bookingStatuses, money, propertyFields, shortDate, today, validDate, type CalendarNight, type Property, type Room, type Owner, type Assignment, type Booking } from "../../lib/portal-model";
import { testAccount } from "../../lib/test-login";
import { testCalendar, testDashboard, testData } from "../../lib/test-data";
import { authAction } from "../actions";
import { DashboardView, type Dashboard } from "../dashboard-view";
import { accountIdPattern, accountLabel } from "../../lib/manual-account.mjs";
import { Brand } from "../brand";
import { Form, PropertySelect, PropertyStatus } from "../portal-controls";
import { Listings, listingTabs, listingUrl, type ListingTab } from "../property-workspace";
import type { Photo } from "../photo-order";

function PropertyList({ properties }: { properties: Property[] }) {
  return <section className="panel property-list">
    <div className="section-title"><h2>My properties</h2><Link href="/listings">Manage properties</Link></div>
    {properties.length ? <div className="property-grid">{properties.slice(0, 3).map(p =>
      <Link key={p.id} href={listingUrl(p.id)} className="property-link">
        {p.id === "soulstone-villa" && <Image src="/brand/soulstone-villa.webp" alt="" width={68} height={48} unoptimized />}
        <div><strong>{p.name}</strong><small>{p.location || (p.kind === "villa" ? "Villa" : "Hotel")}</small></div>
        <PropertyStatus property={p} />
      </Link>)}</div> : <p className="empty">No properties match your filters.</p>}
  </section>;
}

function Reservations({ properties, property, rooms, bookings, admin, names, page, create, status }: { properties: Property[]; property?: Property; rooms: Room[]; bookings: Booking[]; admin: boolean; names: Map<string, string>; page: number; create: boolean; status: string }) {
  const reservationDate = today();
  return <>
    <form className="filters filter-bar">
      {create && <input type="hidden" name="new" value="1" />}
      {properties.length === 1 ? <input type="hidden" name="property" value={properties[0].id} />
        : <label>Property<PropertySelect properties={properties} current={property?.id} all={!create} /></label>}
      <label>Booking status<select name="status" defaultValue={status}><option value="">All statuses</option>
        {Object.entries(bookingStatuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <button>{create && !property ? "Select property" : "Apply filters"}</button>
    </form>
    {property && rooms.length > 0 && <details className="panel" id="new" open={create || undefined}><summary>New phone or walk-in booking</summary>
      <Form task="reserve" property={property.id} className="fields columns">
        <input type="hidden" name="request" value={crypto.randomUUID()} />
        <label>Guest name<input name="name" required /></label><label>Guest phone<input name="phone" type="tel" required /></label>
        <label>Check-in<input name="start" type="date" defaultValue={reservationDate} required /></label>
        <label>Check-out<input name="end" type="date" defaultValue={addDays(reservationDate, 1)} required /></label>
        <label>Guests<input name="guests" type="number" min="1" defaultValue="1" required /></label>
        <label>Booking source<select name="source"><option value="walk-in">Walk-in</option><option value="phone">Phone</option></select></label>
        {rooms.map((r, index) => <label key={r.id}>{r.name} units<input name={"room:" + r.id} type="number" min="0" max={r.units} defaultValue={index === 0 ? 1 : 0} /></label>)}
        {property.id === "soulstone-villa" && <label className="inline"><input type="checkbox" name="meal" /> Add meals</label>}
        <button className="primary">Reserve units</button>
      </Form>
    </details>}
    {create && !property && properties.length > 0 && <p className="muted">Choose the property for this booking.</p>}
    {create && property && !rooms.length && <p className="notice">Set up <Link href={listingUrl(property.id, "rates")}>rates and capacity</Link> before adding bookings.</p>}
    <div className="panel table-frame reservations-table"><table><thead><tr>{["Guest", "Property", "Stay", "Units", "Total", "Source", "Status", "Actions"].map(text => <th key={text}>{text}</th>)}</tr></thead>
      <tbody>{bookings.slice(0, 40).map(b => {
        const manageOnline = admin || b.source !== "online";
        const states = b.status === "pending" && admin ? ["confirmed", "cancelled"]
          : b.status === "confirmed" ? ["arrived", ...(manageOnline ? ["cancelled"] : [])]
          : b.status === "arrived" ? ["departed"] : [];
        const labels: Record<string,string> = { confirmed: "Confirm", cancelled: "Cancel", arrived: "Mark arrived", departed: "Mark departed" };
        return <tr key={b.id}>
          <td className="guest-cell"><b>{b.guest_name}</b>{b.guest_phone && b.guest_phone !== "—" && <small>{b.guest_phone}</small>}</td>
          <td data-label="Property">{names.get(b.property_id)}</td>
          <td data-label="Stay"><time dateTime={b.check_in}>{shortDate(b.check_in)}</time> to <time dateTime={b.check_out}>{shortDate(b.check_out)}</time></td>
          <td data-label="Units">{Object.values(b.rooms).reduce((a, n) => a + Number(n), 0)}</td>
          <td data-label="Total">{money(Number(b.stay_total) + Number(b.meal_total))}</td>
          <td data-label="Source">{b.source}</td>
          <td className="booking-status"><span className={"status " + b.status}>{b.status}</span></td>
          <td className="booking-actions">{states.length > 0 && <Form task="status" property={property?.id} className="inline">
            <input name="reservation" type="hidden" value={b.id} /><input name="filterStatus" type="hidden" value={status} />
            {states.map(s => <button key={s} name="status" value={s}>{labels[s]}</button>)}</Form>}</td></tr>;
      })}</tbody></table>{!bookings.length && <p className="empty">No reservations for this selection.</p>}</div>
    {(page > 1 || bookings.length > 40) && <div className="inline">
      {[page > 1 ? page - 1 : 0, bookings.length > 40 ? page + 1 : 0].filter(Boolean).map(n =>
        <Link key={n} className="secondary" href={"/reservations?" + new URLSearchParams({ page: String(n), property: property?.id ?? "", status })}>{n < page ? "Previous" : "Next"}</Link>)}
    </div>}
  </>;
}

function Owners({ owners, properties, assignments }: { owners: Owner[]; properties: Property[]; assignments: Assignment[] }) {
  return <>
    <section className="panel"><h2>Create property owner account</h2><Form task="createOwner" className="filters">
      <label>Account ID<input name="accountId" pattern={accountIdPattern} required autoComplete="off" /></label><label>Password<input name="password" type="password" minLength={12} autoComplete="new-password" required /></label><button className="primary">Create account</button>
    </Form></section>
    {owners.map(o => <section key={o.id} className="panel">
      <div className="heading"><h2>{accountLabel(o.email)}</h2><span className="status">{o.active ? "Active" : "Inactive"}</span>
      <Form task="active" className="inline"><input type="hidden" name="owner" value={o.id} /><button name="active" value={String(!o.active)}>{o.active ? "Deactivate" : "Reactivate"}</button></Form></div>
      <details><summary>Set a new password</summary><Form task="resetOwnerPassword" className="filters"><input type="hidden" name="owner" value={o.id} /><label>New password<input name="password" type="password" minLength={12} autoComplete="new-password" required /></label><button>Save password</button></Form></details>
      <div className="assignments">{assignments.filter(a => a.owner_id === o.id).map(a => <Form task="assignment" property={a.property_id} key={a.property_id} className="inline">
        <span>{properties.find(p => p.id === a.property_id)?.name}</span><input type="hidden" name="owner" value={o.id} /><button name="mode" value="remove">Remove assignment</button>
      </Form>)}</div>
      {properties.length > 0 && <Form task="assignment" className="filters"><input type="hidden" name="owner" value={o.id} />
        <label>Property<PropertySelect properties={properties} /></label><button>Assign property</button>
      </Form>}
    </section>)}
    {!owners.length && <p className="panel empty">No owner accounts yet.</p>}
  </>;
}

const sections = { dashboard: "Overview", listings: "My properties", reservations: "Reservations", owners: "Owners" };
const sectionDetails = {
  dashboard: "Occupancy, upcoming arrivals and departures",
  listings: "Listing details, photos, rates and availability",
  reservations: "Guest stays and booking status",
  owners: "Property owner access and assignments",
};
const normalize = (value: unknown) => typeof value === "string" ? value : "";
function result<T>(response: { data: unknown; error: { message: string } | null }): T {
  if (response.error) throw new Error(response.error.message);
  return response.data as T;
}

export default async function Section({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Record<string, unknown>> }) {
  const { section: slug } = await params;
  if (!Object.hasOwn(sections, slug)) notFound();
  const section = slug as keyof typeof sections;
  const test = await testAccount();
  const fixture = test ? testData() : null;
  const session = test ? null : await partner();
  const db = session?.db;
  const admin = test?.role === "admin" || session?.admin === true;
  if (section === "owners" && !admin) notFound();
  const query = await searchParams;
  const assignments = fixture?.assignments.filter(a => admin || a.owner_id === test?.ownerId) ?? (!admin || section === "owners" || section === "dashboard"
    ? result<Assignment[]>(await db!.from("portal_property_assignments").select("*")) : []);
  const queryProperties = db?.from("portal_properties").select(propertyFields).order("name");
  const properties = fixture?.properties.filter(p => admin || assignments.some(a => a.property_id === p.id)) ?? (admin ? result<Property[]>(await queryProperties!)
    : assignments.length ? result<Property[]>(await queryProperties!.in("id", assignments.map(a => a.property_id))) : []);
  const ids = properties.map(p => p.id);
  const names = new Map(properties.map(p => [p.id, p.name]));
  if (normalize(query.property) && !ids.includes(normalize(query.property))) notFound();
  const property = properties.find(p => p.id === normalize(query.property)) ??
    (section === "listings" || (section === "reservations" && properties.length === 1) ? properties[0] : undefined);
  const tabQuery = normalize(query.tab);
  const tab = Object.hasOwn(listingTabs, tabQuery) ? tabQuery as ListingTab : "details";
  const owners = admin && ["dashboard", "owners"].includes(section)
    ? fixture?.owners ?? result<Owner[]>(await db!.from("portal_accounts").select("id,email,active").eq("role", "owner").order("email")) : [];
  const owner = owners.find(o => o.id === normalize(query.owner))?.id;
  const rooms = property && ["listings","reservations"].includes(section)
    ? fixture?.rooms.filter(room => room.property_id === property.id) ??
      result<Room[]>(await db!.from("portal_room_types").select("*").eq("property_id", property.id).order("name")) : [];

  const roomQuery = normalize(query.room);
  const selectedRoom = rooms.find(room => room.id === roomQuery) ?? rooms[0];
  const fromQuery = normalize(query.from);
  const calendarStart = validDate(fromQuery) ? fromQuery : today();
  const selectedNight = normalize(query.night);
  const selected = validDate(selectedNight) ? selectedNight : calendarStart;
  let calendar: CalendarNight[] = [];
  let calendarUnavailable = false;
  if (section === "listings" && tab === "availability" && property && selectedRoom) {
    if (fixture) {
      calendar = testCalendar(fixture.bookings, selectedRoom, calendarStart);
    } else {
      const response = await db!.rpc("partner_calendar", {
        p_property: property.id, p_start: calendarStart, p_end: addDays(calendarStart, 14),
      });
      calendarUnavailable = Boolean(response.error);
      calendar = ((response.data ?? []) as (CalendarNight & { room_id: string })[])
        .filter(n => n.room_id === selectedRoom.id).sort((a, b) => a.night.localeCompare(b.night));
    }
  }
  let photos: Photo[] = [];
  if (section === "listings" && tab === "photos" && property) {
    const bucketPaths = property.photos.filter(path => path.startsWith(property.id + "/"));
    const signed = db && bucketPaths.length ? await db.storage.from("partner-photos").createSignedUrls(bucketPaths, 900) : null;
    const signedUrls = new Map(signed?.data?.map(item => [item.path, item.signedUrl]));
    const localPhotos: Record<string, string> = {
      "/villas/soulstone/villa-and-pool.webp": "/brand/soulstone-villa.webp",
      "/villas/soulstone/living-room.webp": "/brand/living-room.webp",
      "/villas/soulstone/vaulted-bedroom.webp": "/brand/vaulted-bedroom.webp",
    };
    photos = property.photos.map(path => ({
      path,
      url: localPhotos[path] ?? signedUrls.get(path) ??
        (/^\/villas\/soulstone\/[a-z0-9-]+\.webp$/.test(path) ? "https://bookstay.in" + path : undefined),
    }));
  }

  const startInput = normalize(query.start);
  const endInput = normalize(query.end);
  const start = validDate(startInput) ? startInput : today();
  const end = validDate(endInput) && Date.parse(endInput) - Date.parse(start) >= 0 && Date.parse(endInput) - Date.parse(start) <= 89 * 86400000
    ? endInput : addDays(start, 13);
  const filteredProperties = properties.filter(p => (!property || p.id === property.id) &&
    (!owner || assignments.some(a => a.owner_id === owner && a.property_id === p.id)));
  const report = section !== "dashboard" ? null : fixture
    ? testDashboard(fixture.bookings, filteredProperties.map(p => p.id), start, end)
    : result<Dashboard>(await db!.rpc("partner_dashboard", {
      p_start: start, p_end: addDays(end, 1), p_property: property?.id ?? null, p_owner: owner ?? null,
    }));
  const workspaceProperty = property ?? (properties.length === 1 ? properties[0] : undefined);
  const page = Math.max(1, Math.min(100000, Math.floor(Number(normalize(query.page))) || 1));
  const rawStatus = normalize(query.status);
  const status = Object.hasOwn(bookingStatuses, rawStatus) ? rawStatus : "";
  let bookings: Booking[] = [];
  if (section === "reservations" && ids.length) {
    const bookedProperties = property ? [property.id] : ids;
    if (fixture) {
      bookings = fixture.bookings.filter(b => bookedProperties.includes(b.property_id) && (!status || b.status === status))
        .sort((a, b) => b.check_in.localeCompare(a.check_in)).slice((page - 1) * 40, page * 40 + 1);
    } else {
      const request = db!.from("portal_reservations").select("*").in("property_id", bookedProperties);
      if (status) request.eq("status", status);
      bookings = result<Booking[]>(await request.order("check_in", { ascending: false }).order("id").range((page - 1) * 40, page * 40));
    }
  }

  return <div className="shell" data-ui>
    <header><Brand light />
      <div className="account"><div className="account-name"><strong>{session ? accountLabel(session.account.email) : test?.id}</strong><span className="role">{admin ? "Administrator" : "Property owner"}</span></div><form action={authAction}><button name="task" value="signout">Sign out</button></form></div></header>
    <nav aria-label="Portal">{Object.entries(sections).filter(([key]) => admin || key !== "owners").map(([key, label]) =>
      <Link key={key} href={key === "listings" && property ? listingUrl(property.id) : key === "reservations" && property ? "/reservations?" + new URLSearchParams({ property: property.id }) : "/" + key} aria-current={key === section ? "page" : undefined}>{label}</Link>)}</nav>
    <main>
      <div className="heading page-heading"><div><h1>{sections[section]}</h1><p>{!admin && properties.length === 1 ? properties[0].name + " · " : ""}{sectionDetails[section]}</p></div>
        {(section === "dashboard" || (section === "reservations" && !query.new)) && properties.length > 0 && <Link className="primary" href={"/reservations?" + new URLSearchParams(property || properties.length === 1 ? { new: "1", property: (property ?? properties[0]).id } : { new: "1" })}>New reservation</Link>}
      </div>
      {test && <p className="notice test-notice">Test access · Sample data with read-only forms.</p>}
      {typeof query.error === "string" && <p role="alert" className="notice error">{query.error}</p>}
      {typeof query.message === "string" && <p role="status" className="notice">{query.message}</p>}
      {report && workspaceProperty && <div className="panel dashboard-shortcuts">
        <strong>{workspaceProperty.name}</strong>
        <Link href={listingUrl(workspaceProperty.id)}>Edit listing</Link>
        <Link href={listingUrl(workspaceProperty.id, "rates")}>Edit rates</Link>
        <Link href={listingUrl(workspaceProperty.id, "availability")}>Open calendar</Link>
        <Link href={"/reservations?" + new URLSearchParams({ property: workspaceProperty.id })}>View bookings</Link>
      </div>}
      {report && <><form className="filters filter-bar">
        {properties.length !== 1 && <label>Property<PropertySelect properties={properties} current={property?.id} all /></label>}
        {admin && <label>Owner<select name="owner" defaultValue={owner ?? ""}><option value="">All owners</option>{owners.map(o => <option key={o.id} value={o.id}>{accountLabel(o.email)}</option>)}</select></label>}
        <label>From<input type="date" name="start" defaultValue={start} required /></label><label>Through<input type="date" name="end" defaultValue={end} required /></label><button>Apply filters</button>
      </form><DashboardView names={names} report={report} />
      <PropertyList properties={filteredProperties} /></>}
      {section === "listings" && <Listings properties={properties} property={property} rooms={rooms} admin={admin} tab={tab} photos={photos} calendar={calendar}
        selectedRoom={selectedRoom} calendarUnavailable={calendarUnavailable} start={calendarStart} selected={selected} />}
      {section === "reservations" && <Reservations properties={properties} property={property} rooms={rooms} bookings={bookings} admin={admin} names={names} page={page} create={query.new === "1"} status={status} />}
      {section === "owners" && <Owners owners={owners} properties={properties} assignments={assignments} />}
    </main>
  </div>;
}
