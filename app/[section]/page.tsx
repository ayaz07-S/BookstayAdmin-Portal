import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { partner } from "../../lib/supabase";
import { authAction, mutate } from "../actions";

type Property = { id: string; kind: string; name: string; location: string; description: string; sleeping: string; amenities: string[]; house_rules: string[]; check_in: string; check_out: string; photos: string[]; published: boolean };
type Room = { id: string; name: string; units: number; capacity: number; nightly_rate: number };
type Owner = { id: string; email: string; active: boolean };
type Assignment = { owner_id: string; property_id: string };
type Booking = { id: string; property_id: string; guest_name: string; guest_phone: string; check_in: string; check_out: string; source: string; status: string; rooms: Record<string, number>; stay_total: number; meal_total: number };
type Night = { night: string; booked: number; available: number };
type Movement = Pick<Booking, "id" | "property_id" | "guest_name" | "check_in" | "check_out">;
type Dashboard = { bookings: number; cancelled: number; arrivals: Movement[]; departures: Movement[]; nights: Night[] };

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z"));
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function addDays(value: string, days: number) {
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function Form({ task, property, children, className = "fields" }: { task: string; property?: string; className?: string; children: ReactNode }) {
  return <form action={mutate} className={className}><input type="hidden" name="task" value={task} />
    {property && <input type="hidden" name="property" value={property} />}{children}</form>;
}

function PropertySelect({ properties, current, all }: { properties: Property[]; current?: string; all?: boolean }) {
  return <select name="property" defaultValue={current ?? ""} required={!all}>
    <option value="">{all ? "All properties" : "Choose a property"}</option>
    {properties.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
  </select>;
}

function DashboardView({ report, names }: { report: Dashboard; names: Map<string, string> }) {
  const booked = report.nights.reduce((sum, night) => sum + night.booked, 0);
  const available = report.nights.reduce((sum, night) => sum + night.available, 0);
  const max = Math.max(1, ...report.nights.map(n => n.booked + n.available));
  const lists = [{ label: "Upcoming arrivals", rows: report.arrivals, date: "check_in" }, { label: "Upcoming departures", rows: report.departures, date: "check_out" }] as const;
  return <div className="dashboard">
    <div className="dashboard-main">
      <div className="metrics">{[["Reservations", report.bookings], ["Cancellations", report.cancelled], ["Booked unit nights", booked], ["Available unit nights", available]].map(([label, value]) =>
        <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <section className="panel">
        <h2>Nightly occupancy</h2>
        <div className="legend"><span><i />Booked</span><span><i />Available</span></div>
        <div className="chart" aria-label="Booked and available units by night">
          {report.nights.map((night, index) => <div key={night.night} className="chart-column">
            <div className="bar-slot" title={dateLabel(night.night) + " · " + night.booked + " booked · " + night.available + " available"}>
              <div style={{ height: (night.booked + night.available) / max * 100 + "%" }}>
                <i style={{ height: (night.booked / Math.max(1, night.booked + night.available)) * 100 + "%" }} />
              </div>
            </div>
            <small>{(index % Math.max(1, Math.ceil(report.nights.length / 5)) === 0) ? dateLabel(night.night) : ""}</small>
          </div>)}
          {!report.nights.length && <p className="empty">No inventory in this date range.</p>}
        </div>
        {report.nights.length > 0 && <details><summary>View nightly figures</summary><table><thead><tr><th>Night</th><th>Booked</th><th>Available</th></tr></thead><tbody>
          {report.nights.map(n => <tr key={n.night}><td>{dateLabel(n.night)}</td><td>{n.booked}</td><td>{n.available}</td></tr>)}</tbody></table></details>}
      </section>
    </div>
    <aside className="movement">{lists.map(list => <section key={list.label}>
      <h2>{list.label}</h2><div className="panel compact">
        {list.rows.length ? list.rows.map(r => <div className="movement-row" key={r.id}><div><b>{r.guest_name}</b><small>{names.get(r.property_id)}</small></div><time>{dateLabel(r[list.date])}</time></div>)
          : <p className="empty">None in this date range.</p>}
        <Link className="secondary" href="/reservations">View reservations</Link>
      </div>
    </section>)}</aside>
  </div>;
}

function RoomForm({ property, room }: { property: Property; room?: Room }) {
  return <Form task="room" property={property.id} className="filters">
    <input type="hidden" name="room" value={room?.id ?? ""} />
    <label>Room type<input name="name" required defaultValue={room?.name ?? (property.kind === "villa" ? "Whole villa" : "")} /></label>
    <label>Units<input type="number" name="units" min="1" max={property.kind === "villa" ? 1 : 1000} required defaultValue={room?.units ?? 1} /></label>
    <label>Guests per unit<input type="number" name="capacity" min="1" max="1000" required defaultValue={room?.capacity ?? 2} /></label>
    <label>Nightly rate (₹)<input type="number" name="rate" min="0" required defaultValue={room?.nightly_rate} /></label>
    <button>{room ? "Save room type" : "Add room type"}</button>
  </Form>;
}

function Listings({ properties, property, rooms, admin }: { properties: Property[]; property?: Property; rooms: Room[]; admin: boolean }) {
  return <>
    <form className="filters"><label>Property<PropertySelect properties={properties} current={property?.id} /></label><button>Open listing</button></form>
    {admin && <details className="panel"><summary>New listing</summary><Form task="create" className="filters">
      <label>Name<input name="name" required /></label><label>Listing slug<input name="property" pattern="[a-z0-9]+(-[a-z0-9]+)*" required /></label>
      <label>Type<select name="kind"><option value="villa">Villa</option><option value="hotel">Hotel</option></select></label><button className="primary">Create draft</button>
    </Form></details>}
    {property && <>
      <section className="panel">
        <div className="heading"><h2>{property.name}</h2><span className="status">{property.published ? "Published" : "Draft"}</span>
          {admin && <Form task="publish" property={property.id} className="inline"><button name="published" value={String(!property.published)}>{property.published ? "Unpublish" : "Approve and publish"}</button></Form>}
        </div>
        <Form task="edit" property={property.id} className="fields columns">
          <label>Name<input name="name" defaultValue={property.name} required /></label><label>Location<input name="location" defaultValue={property.location} /></label>
          <label className="wide">Description<textarea name="description" defaultValue={property.description} /></label>
          <label>Sleeping arrangements<textarea name="sleeping" defaultValue={property.sleeping} /></label>
          <label>Amenities, one per line<textarea name="amenities" defaultValue={property.amenities.join("\n")} /></label>
          <label>Check-in<input name="check_in" type="time" defaultValue={property.check_in.slice(0,5)} required /></label>
          <label>Check-out<input name="check_out" type="time" defaultValue={property.check_out.slice(0,5)} required /></label>
          <label>House rules, one per line<textarea name="rules" defaultValue={property.house_rules.join("\n")} /></label>
          <label>Photo order, one path per line<textarea name="photos" defaultValue={property.photos.join("\n")} /></label>
          <button className="primary">Save listing</button>
        </Form>
        <Form task="upload" property={property.id} className="filters"><label>Add photo (up to 4 MB)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/avif" required /></label><button>Upload photo</button></Form>
      </section>
      <section className="panel"><h2>Room types and default rates</h2>
        {rooms.map(room => <RoomForm key={room.id} property={property} room={room} />)}
        {(property.kind === "hotel" || !rooms.length) && <RoomForm property={property} />}
      </section>
      {rooms.length > 0 && <section className="panel"><h2>Date overrides</h2>
        <Form task="night" property={property.id} className="filters">
          <label>Room type<select name="room">{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>First night<input name="start" type="date" required /></label><label>Last night<input name="end" type="date" required /></label>
          <label>Change<select name="mode"><option value="rate">Set nightly rate</option><option value="default">Clear rate override</option><option value="block">Block nights</option><option value="open">Reopen nights</option></select></label>
          <label>New rate (₹)<input name="rate" type="number" min="0" /></label><button>Apply to nights</button>
        </Form></section>}
    </>}
    {!property && !properties.length && <p className="panel empty">No properties assigned.</p>}
  </>;
}

function Reservations({ properties, property, rooms, bookings, admin, names, page }: { properties: Property[]; property?: Property; rooms: Room[]; bookings: Booking[]; admin: boolean; names: Map<string, string>; page: number }) {
  const reservationDate = today();
  return <>
    <form className="filters"><label>Property<PropertySelect properties={properties} current={property?.id} all /></label><button>View reservations</button></form>
    {property && rooms.length > 0 && <details className="panel" id="new"><summary>New phone or walk-in booking</summary>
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
    {!property && properties.length > 0 && <p className="muted">Select a property to enter a phone or walk-in booking.</p>}
    <div className="panel table-frame"><table><thead><tr>{["Guest", "Property", "Stay", "Units", "Total", "Source", "Status", "Actions"].map(text => <th key={text}>{text}</th>)}</tr></thead>
      <tbody>{bookings.slice(0, 40).map(b => {
        const manageOnline = admin || b.source !== "online";
        const states = b.status === "pending" && admin ? ["confirmed", "cancelled"]
          : b.status === "confirmed" ? ["arrived", ...(manageOnline ? ["cancelled"] : [])]
          : b.status === "arrived" ? ["departed"] : [];
        const labels: Record<string,string> = { confirmed: "Confirm", cancelled: "Cancel", arrived: "Mark arrived", departed: "Mark departed" };
        return <tr key={b.id}><td><b>{b.guest_name}</b><small>{b.guest_phone}</small></td><td>{names.get(b.property_id)}</td>
          <td>{b.check_in} to {b.check_out}</td><td>{Object.values(b.rooms).reduce((a, n) => a + Number(n), 0)}</td>
          <td>{money(Number(b.stay_total) + Number(b.meal_total))}</td><td>{b.source}</td><td><span className={"status " + b.status}>{b.status}</span></td>
          <td>{states.length > 0 && <Form task="status" className="inline"><input name="reservation" type="hidden" value={b.id} />
            {states.map(s => <button key={s} name="status" value={s}>{labels[s]}</button>)}</Form>}</td></tr>;
      })}</tbody></table>{!bookings.length && <p className="empty">No reservations for this selection.</p>}</div>
    {(page > 1 || bookings.length > 40) && <div className="inline">
      {[page > 1 ? page - 1 : 0, bookings.length > 40 ? page + 1 : 0].filter(Boolean).map(n =>
        <Link key={n} className="secondary" href={"/reservations?" + new URLSearchParams({ page: String(n), property: property?.id ?? "" })}>{n < page ? "Previous" : "Next"}</Link>)}
    </div>}
  </>;
}

function Owners({ owners, properties, assignments }: { owners: Owner[]; properties: Property[]; assignments: Assignment[] }) {
  return <>
    <section className="panel"><h2>Invite an owner</h2><Form task="invite" className="filters">
      <label>Email<input name="email" type="email" required /></label><button className="primary">Send invitation</button>
    </Form></section>
    {owners.map(o => <section key={o.id} className="panel">
      <div className="heading"><h2>{o.email}</h2><span className="status">{o.active ? "Active" : "Inactive"}</span>
      <Form task="active" className="inline"><input type="hidden" name="owner" value={o.id} /><button name="active" value={String(!o.active)}>{o.active ? "Deactivate" : "Reactivate"}</button></Form></div>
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

const sections = { dashboard: "Overview", listings: "Listings & inventory", reservations: "Reservations", owners: "Owners" };
const normalize = (value: unknown) => typeof value === "string" ? value : "";
function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function result<T>(response: { data: unknown; error: { message: string } | null }): T {
  if (response.error) throw new Error(response.error.message);
  return response.data as T;
}

export default async function Section({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Record<string, unknown>> }) {
  const { section: slug } = await params;
  if (!Object.hasOwn(sections, slug)) notFound();
  const section = slug as keyof typeof sections;
  const { db, account, admin } = await partner();
  if (section === "owners" && !admin) notFound();
  const query = await searchParams;
  const assignments = !admin || section === "owners"
    ? result<Assignment[]>(await db.from("partner_assignments").select("*")) : [];
  const queryProperties = db.from("partner_properties").select("*").order("name");
  const properties = admin ? result<Property[]>(await queryProperties)
    : assignments.length ? result<Property[]>(await queryProperties.in("id", assignments.map(a => a.property_id))) : [];
  const ids = properties.map(p => p.id);
  const names = new Map(properties.map(p => [p.id, p.name]));
  if (normalize(query.property) && !ids.includes(normalize(query.property))) notFound();
  const property = properties.find(p => p.id === normalize(query.property)) ?? (section === "listings" ? properties[0] : undefined);
  const owners = admin && ["dashboard", "owners"].includes(section)
    ? result<Owner[]>(await db.from("partner_accounts").select("id,email,active").eq("role", "owner").order("email")) : [];
  const owner = owners.find(o => o.id === normalize(query.owner))?.id;
  const rooms = property && ["listings","reservations"].includes(section)
    ? result<Room[]>(await db.from("partner_rooms").select("*").eq("property_id", property.id).order("name")) : [];

  const startInput = normalize(query.start);
  const endInput = normalize(query.end);
  const start = validDate(startInput) ? startInput : today();
  const end = validDate(endInput) && Date.parse(endInput) - Date.parse(start) >= 0 && Date.parse(endInput) - Date.parse(start) <= 89 * 86400000
    ? endInput : addDays(start, 13);
  const report = section === "dashboard" ? result<Dashboard>(await db.rpc("partner_dashboard", {
    p_start: start, p_end: addDays(end, 1), p_property: property?.id ?? null, p_owner: owner ?? null,
  })) : null;
  const page = Math.max(1, Math.min(100000, Math.floor(Number(normalize(query.page))) || 1));
  const bookings = section === "reservations" && ids.length ? result<Booking[]>(await db.from("partner_reservations").select("*")
    .in("property_id", property ? [property.id] : ids).order("check_in", { ascending: false }).order("id").range((page - 1) * 40, page * 40)) : [];

  return <div className="shell" data-ui>
    <header><Link className="wordmark" href="/"><span className="mark" aria-hidden="true" /> Bookstay Partners</Link>
      <div className="account"><span>{account.email}</span><span className="role">{admin ? "Administrator" : "Property owner"}</span><form action={authAction}><button name="task" value="signout">Sign out</button></form></div></header>
    <nav aria-label="Portal">{Object.entries(sections).filter(([key]) => admin || key !== "owners").map(([key, label]) =>
      <Link key={key} href={"/" + key} aria-current={key === section ? "page" : undefined}>{label}</Link>)}</nav>
    <main>
      <div className="heading"><h1>{sections[section]}</h1>{section === "dashboard" && <Link className="primary" href="/reservations">New reservation</Link>}</div>
      {typeof query.error === "string" && <p role="alert" className="notice error">{query.error}</p>}
      {typeof query.message === "string" && <p role="status" className="notice">{query.message}</p>}
      {report && <><form className="filters">
        <label>Property<PropertySelect properties={properties} current={property?.id} all /></label>
        {admin && <label>Owner<select name="owner" defaultValue={owner ?? ""}><option value="">All owners</option>{owners.map(o => <option key={o.id} value={o.id}>{o.email}</option>)}</select></label>}
        <label>From<input type="date" name="start" defaultValue={start} required /></label><label>Through<input type="date" name="end" defaultValue={end} required /></label><button>Apply filters</button>
      </form><DashboardView names={names} report={report} /></>}
      {section === "listings" && <Listings properties={properties} property={property} rooms={rooms} admin={admin} />}
      {section === "reservations" && <Reservations properties={properties} property={property} rooms={rooms} bookings={bookings} admin={admin} names={names} page={page} />}
      {section === "owners" && <Owners owners={owners} properties={properties} assignments={assignments} />}
    </main>
  </div>;
}
