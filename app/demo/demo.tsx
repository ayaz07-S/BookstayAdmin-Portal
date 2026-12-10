"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { DashboardView, type Dashboard } from "../dashboard-view";

const properties = [
  { id: "soulstone", name: "Soulstone Villa", location: "Karjat, Maharashtra", type: "Whole villa", units: 1, rate: 15000, owner: "Aditi Shah", published: true },
  { id: "river-house", name: "Karjat River House", location: "Karjat, Maharashtra", type: "Garden double", units: 3, rate: 4200, owner: "Rohan Desai", published: true },
];
const tabs = { overview: "Overview", listings: "Listings & inventory", reservations: "Reservations", owners: "Owners" };
const dates = Array.from({ length: 14 }, (_, index) => "2026-12-" + (11 + index));
const amount = (rate: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(rate);

type Status = "confirmed" | "pending" | "arrived" | "departed" | "cancelled";
type Booking = { id: string; property_id: string; guest_name: string; check_in: string; check_out: string; units: number; source: string; status: Status };
const bookings: Booking[] = [
  { id: "BS-1041", property_id: "soulstone", guest_name: "Isha Mehta", check_in: dates[0], check_out: dates[2], units: 1, source: "Online", status: "arrived" },
  { id: "BS-1042", property_id: "river-house", guest_name: "Dev Kulkarni", check_in: dates[1], check_out: dates[3], units: 2, source: "Online", status: "confirmed" },
  { id: "BS-1043", property_id: "soulstone", guest_name: "Naina Rao", check_in: dates[3], check_out: dates[6], units: 1, source: "Phone", status: "confirmed" },
  { id: "BS-1044", property_id: "river-house", guest_name: "Arjun Nair", check_in: dates[4], check_out: dates[8], units: 1, source: "Walk-in", status: "confirmed" },
  { id: "BS-1045", property_id: "river-house", guest_name: "Mira Patel", check_in: dates[6], check_out: dates[9], units: 1, source: "Online", status: "pending" },
  { id: "BS-1046", property_id: "soulstone", guest_name: "Tanvi Kapoor", check_in: dates[7], check_out: dates[10], units: 1, source: "Online", status: "confirmed" },
  { id: "BS-1047", property_id: "river-house", guest_name: "Neil D'Souza", check_in: dates[8], check_out: dates[11], units: 2, source: "Phone", status: "confirmed" },
  { id: "BS-1048", property_id: "river-house", guest_name: "Rhea Shah", check_in: dates[9], check_out: dates[12], units: 1, source: "Online", status: "cancelled" },
  { id: "BS-1049", property_id: "soulstone", guest_name: "Kavya Joshi", check_in: dates[11], check_out: dates[13], units: 1, source: "Phone", status: "confirmed" },
  { id: "BS-1050", property_id: "river-house", guest_name: "Aditya Menon", check_in: dates[12], check_out: "2026-12-25", units: 2, source: "Online", status: "confirmed" },
];
const transitions: Partial<Record<Status, { label: string; next: Status }[]>> = {
  pending: [{ label: "Confirm", next: "confirmed" }, { label: "Cancel", next: "cancelled" }],
  confirmed: [{ label: "Mark arrived", next: "arrived" }, { label: "Cancel", next: "cancelled" }],
  arrived: [{ label: "Mark departed", next: "departed" }],
};

export default function Demo() {
  const query = useSearchParams();
  const [role, setRole] = useState("admin");
  const [property, setProperty] = useState("");
  const [owner, setOwner] = useState("");
  const [range, setRange] = useState("14");
  const [listings, setListings] = useState(properties);
  const [rows, setRows] = useState(bookings);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const view = query.get("view") ?? "overview";
  const admin = role === "admin";
  const available = listings.filter(p => admin || p.id === role);
  const selected = available.filter(p => (!property || p.id === property) && (!owner || p.id === owner));
  const scoped = rows.filter(r => selected.some(p => p.id === r.property_id));
  const names = new Map(listings.map(p => [p.id, p.name]));
  const nights = dates.slice(0, Number(range));
  const windowRows = scoped.filter(r => r.check_in <= nights[nights.length - 1] && r.check_out > nights[0]);
  const active = windowRows.filter(r => r.status !== "cancelled");
  const reserved = (id: string, night: string) => rows.filter(r => r.property_id === id && r.status !== "cancelled" && r.check_in <= night && r.check_out > night).reduce((total, r) => total + r.units, 0);
  const report: Dashboard = {
    bookings: active.length,
    cancelled: windowRows.length - active.length,
    arrivals: active.filter(r => r.status === "confirmed").sort((a,b) => a.check_in.localeCompare(b.check_in)).slice(0,4),
    departures: active.filter(r => r.check_out <= nights[nights.length-1] && ["confirmed","arrived"].includes(r.status)).sort((a,b) => a.check_out.localeCompare(b.check_out)).slice(0,4),
    nights: nights.map(night => selected.reduce((result,p) => {
      const booked = reserved(p.id, night);
      return { night, booked: result.booked + booked, available: result.available + (blocked.includes(p.id + night) ? 0 : p.units - booked) };
    }, { night, booked: 0, available: 0 })),
  };

  return <div className="shell demo" data-ui>
    <header>
      <Link className="wordmark" href="/demo"><span className="mark" aria-hidden="true" /> Bookstay Partners</Link>
      <div className="demo-account">
        <span className="status">Demo data</span>
        <label>View as<select value={role} onChange={e => { setRole(e.target.value); setOwner(""); setProperty(""); setNotice(""); }}>
          <option value="admin">Administrator</option>
          {listings.map(p => <option key={p.id} value={p.id}>{p.owner} · Owner</option>)}
        </select></label>
      </div>
    </header>
    <nav aria-label="Demo portal">{Object.entries(tabs).filter(([key]) => admin || key !== "owners").map(([key, label]) =>
      <Link key={key} href={key === "overview" ? "/demo" : "/demo?view=" + key} aria-current={key === view ? "page" : undefined}>{label}</Link>)}</nav>
    <main>
      <div className="heading">
        <div><h1>{tabs[view as keyof typeof tabs] ?? "Overview"}</h1>
          <p className="muted demo-caption">{view === "overview" ? "Reservations and occupancy across your properties" : "Bookstay Partners demo"}</p>
        </div>
        {view === "overview" && <Link className="primary demo-action" href="/demo?view=reservations#new-reservation">New reservation</Link>}
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {view === "overview" && <>
        <div className="filters demo-filters">
          <label>Property<select value={property} onChange={e => setProperty(e.target.value)}><option value="">All properties</option>{available.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {admin && <label>Owner<select value={owner} onChange={e => setOwner(e.target.value)}><option value="">All owners</option>{available.map(p => <option key={p.id} value={p.id}>{p.owner}</option>)}</select></label>}
          <label>Date range<select value={range} onChange={e => setRange(e.target.value)}><option value="14">11–24 Dec 2026</option><option value="7">11–17 Dec 2026</option></select></label>
        </div>
        <DashboardView report={report} names={names} reservationsHref="/demo?view=reservations" />
        <section className="panel"><h2>Properties</h2><div className="demo-properties">
          {selected.map(p => <Link key={p.id} className="demo-property" href="/demo?view=listings">
            <span className="mark" aria-hidden="true" /><span><b>{p.name}</b><small>{p.location} · {p.type}</small></span><span className="status">{p.published ? "Published" : "Draft"}</span>
          </Link>)}
          {!selected.length && <p className="empty">No properties match these filters.</p>}
        </div></section>
      </>}
      {view === "listings" && available.map(p => <section className="panel" key={p.id}>
        <div className="heading"><h2>{p.name}</h2><span className="status">{p.published ? "Published" : "Draft"}</span>
          {admin && <button onClick={() => setListings(listings.map(item => item.id === p.id ? { ...item, published: !p.published } : item))}>{p.published ? "Unpublish" : "Approve and publish"}</button>}
        </div>
        <p className="muted">{p.location} · {p.type} · {p.units} {p.units === 1 ? "unit" : "units"}</p>
        <form className="filters" onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setListings(listings.map(item => item.id === p.id ? { ...item, rate: Number(data.get("rate")) } : item));
          setNotice("Demo rate updated.");
        }}>
          <label>Default nightly rate (₹)<input type="number" min="0" name="rate" required defaultValue={p.rate} /></label><button>Save rate</button>
        </form>
        <form className="filters" onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const key = p.id + data.get("night");
          setBlocked(current => data.get("change") === "open" ? current.filter(item => item !== key) : [...new Set([...current,key])]);
          setNotice("Demo availability updated.");
        }}>
          <label>Night<input name="night" type="date" required defaultValue={dates[0]} /></label>
          <label>Availability<select name="change"><option value="block">Block night</option><option value="open">Reopen night</option></select></label><button>Apply</button>
        </form>
      </section>)}
      {view === "reservations" && <>
        <section className="panel" id="new-reservation"><h2>New phone or walk-in reservation</h2>
          <form className="filters" onSubmit={e => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            const id = String(data.get("property"));
            const start = String(data.get("start"));
            const end = String(data.get("end"));
            const units = Number(data.get("units"));
            const listing = available.find(p => p.id === id);
            if (!listing || end <= start || start < dates[0] || end > "2026-12-25" || dates.some(night => night >= start && night < end && (blocked.includes(id + night) || reserved(id, night) + units > listing.units))) {
              setNotice("Choose available dates and units between 11 and 25 December.");
              return;
            }
            setRows(current => [...current, { id: "BS-" + (1041 + current.length), property_id: id, guest_name: String(data.get("guest")).trim(), check_in: start, check_out: end, units, source: String(data.get("source")), status: "confirmed" }]);
            setNotice("Demo reservation created.");
            form.reset();
          }}>
            <label>Guest name<input name="guest" required /></label>
            <label>Property<select name="property">{available.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Check-in<input name="start" type="date" defaultValue={dates[0]} required /></label>
            <label>Check-out<input name="end" type="date" defaultValue={dates[1]} required /></label>
            <label>Units<input name="units" type="number" min="1" max="3" defaultValue="1" required /></label>
            <label>Source<select name="source"><option>Walk-in</option><option>Phone</option></select></label>
            <button className="primary">Reserve</button>
          </form>
        </section>
        <section className="panel table-frame"><h2>Reservations</h2><table>
          <thead><tr>{["Guest", "Property", "Stay", "Units", "Source", "Status", "Actions"].map(label => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{rows.filter(r => available.some(p => p.id === r.property_id)).map(r => <tr key={r.id}>
            <td><b>{r.guest_name}</b><small>{r.id}</small></td><td>{names.get(r.property_id)}</td>
            <td>{r.check_in.slice(-2)}–{r.check_out.slice(-2)} Dec</td><td>{r.units}</td><td>{r.source}</td><td><span className={"status " + r.status}>{r.status}</span></td>
            <td><div className="inline">{transitions[r.status]?.filter(action => admin || r.source !== "Online" || action.next === "arrived" || action.next === "departed").map(action =>
              <button key={action.next} onClick={() => setRows(rows.map(row => row.id === r.id ? { ...row, status: action.next } : row))}>{action.label}</button>)}</div></td>
          </tr>)}</tbody>
        </table></section>
      </>}
      {view === "owners" && (admin ? <section className="panel"><h2>Property owners</h2>
        {listings.map(p => <div key={p.id} className="movement-row"><div><b>{p.owner}</b><small>{p.name}</small></div><span>{amount(p.rate)} per night</span></div>)}
      </section> : <p className="panel">Owner management is available in the administrator view.</p>)}
    </main>
  </div>;
}
