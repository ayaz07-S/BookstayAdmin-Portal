import Link from "next/link";

type Night = { night: string; booked: number; available: number };
type Movement = { id: string; property_id: string; guest_name: string; check_in: string; check_out: string };
export type Dashboard = { bookings: number; cancelled: number; arrivals: Movement[]; departures: Movement[]; nights: Night[] };

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z"));
export function DashboardView({ report, names }: { report: Dashboard; names: Map<string, string> }) {
  const booked = report.nights.reduce((sum, night) => sum + night.booked, 0);
  const available = report.nights.reduce((sum, night) => sum + night.available, 0);
  const max = Math.max(1, ...report.nights.map(n => n.booked + n.available));
  const lists = [{ label: "Upcoming arrivals", rows: report.arrivals, date: "check_in" }, { label: "Upcoming departures", rows: report.departures, date: "check_out" }] as const;
  return <div className="dashboard">
    <div className="dashboard-main">
      <div className="metrics">{[["Reservations", report.bookings], ["Cancellations", report.cancelled], ["Booked unit nights", booked], ["Available unit nights", available]].map(([label, value]) =>
        <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <section className="panel occupancy">
        <div className="section-title"><h2>Nightly occupancy</h2>
          <div className="legend"><span><i />Booked</span><span><i />Available</span></div>
        </div>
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
      <div className="panel compact">
        <div className="section-title"><h2>{list.label}</h2><Link href="/reservations">View all</Link></div>
        {list.rows.length ? list.rows.slice(0, 3).map(r => <div className="movement-row" key={r.id}><div><b>{r.guest_name}</b><small>{names.get(r.property_id)}</small></div><time dateTime={r[list.date]}>{dateLabel(r[list.date])}</time></div>)
          : <p className="empty">None in this date range.</p>}
      </div>
    </section>)}</aside>
  </div>;
}
