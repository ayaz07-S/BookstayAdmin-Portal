import Link from "next/link";
import Image from "next/image";
import { addDays, money, shortDate, type CalendarNight, type Property, type Room } from "../lib/portal-model";
import { Form, PropertySelect, PropertyStatus } from "./portal-controls";
import { PhotoOrder, type Photo } from "./photo-order";
import { AvailabilityEditor } from "./availability-editor";

export const listingTabs = { details: "Listing details", photos: "Photos", rates: "Rates & rooms", availability: "Availability" };
export type ListingTab = keyof typeof listingTabs;
export const listingUrl = (property: string, tab: ListingTab = "details", params: Record<string, string> = {}) =>
  "/listings?" + new URLSearchParams({ property, tab, ...params });

function RoomForm({ property, room }: { property: Property; room?: Room }) {
  const villa = property.kind === "villa";
  return <Form task="room" property={property.id} className="filters">
    <input type="hidden" name="room" value={room?.id ?? ""} />
    <label>{villa ? "Unit name" : "Room type"}<input name="name" required defaultValue={room?.name ?? (villa ? "Whole villa" : "")} /></label>
    {villa ? <input type="hidden" name="units" value="1" />
      : <label>Rooms available<input type="number" name="units" min="1" max="1000" required defaultValue={room?.units ?? 1} /></label>}
    <label>{villa ? "Maximum guests" : "Guests per room"}<input type="number" name="capacity" min="1" max="1000" required defaultValue={room?.capacity ?? 2} /></label>
    <label>Default nightly rate (₹)<input type="number" name="rate" min="0" required defaultValue={room?.nightly_rate} /></label>
    <button>{room ? "Save rate and capacity" : villa ? "Set up villa" : "Add room type"}</button>
  </Form>;
}

function ListingDetails({ property }: { property: Property }) {
  return <section className="panel listing-panel"><h2>Property information</h2>
    <Form task="edit" property={property.id} className="fields columns">
      <label>Property name<input name="name" defaultValue={property.name} required /></label>
      <label>Location<input name="location" defaultValue={property.location} /></label>
      <label className="wide">Description<textarea name="description" rows={4} defaultValue={property.description} /></label>
      <label>Sleeping arrangements<textarea name="sleeping" defaultValue={property.sleeping} /></label>
      <label>Amenities <small>One per line</small><textarea name="amenities" defaultValue={property.amenities.join("\n")} /></label>
      <label>Check-in time<input name="check_in" type="time" defaultValue={property.check_in.slice(0,5)} required /></label>
      <label>Check-out time<input name="check_out" type="time" defaultValue={property.check_out.slice(0,5)} required /></label>
      <label className="wide">House rules <small>One per line</small><textarea name="rules" defaultValue={property.house_rules.join("\n")} /></label>
      <button className="primary">Save listing details</button>
    </Form>
  </section>;
}

function Calendar({ property, rooms, room, calendar, start, selected, unavailable }: {
  property: Property; rooms: Room[]; room?: Room; calendar: CalendarNight[]; start: string; selected: string; unavailable: boolean;
}) {
  if (!room) return <section className="panel listing-panel"><h2>Set up your inventory</h2>
    <p>Add {property.kind === "villa" ? "the villa rate and guest capacity" : "a room type"} to manage its availability.</p>
    <Link className="secondary" href={listingUrl(property.id, "rates")}>Open rates</Link>
  </section>;
  const url = (date: string, night?: string) => listingUrl(property.id, "availability", {
    room: room.id, from: date, ...(night ? { night } : {}),
  });
  const end = addDays(start, 13);
  return <>
    <section className="panel listing-panel">
      <div className="section-title">
        <div><h2>Availability calendar</h2><p className="muted"><time dateTime={start}>{shortDate(start)}</time> to <time dateTime={end}>{shortDate(end)}</time></p></div>
        <div className="inline"><Link className="secondary" href={url(addDays(start, -14))}>Previous 14 days</Link>
          <Link className="secondary" href={url(addDays(start, 14))}>Next 14 days</Link></div>
      </div>
      {rooms.length > 1 && <form className="filters">
        <input type="hidden" name="property" value={property.id} /><input type="hidden" name="tab" value="availability" /><input type="hidden" name="from" value={start} />
        <label>Room type<select name="room" defaultValue={room.id}>{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <button>Show room</button>
      </form>}
      {unavailable && <p className="notice error" role="alert">Couldn’t load availability. <Link href={url(start)}>Reload calendar</Link></p>}
      {!unavailable && calendar.length === 0 && <p className="empty">No availability data for these dates.</p>}
      {calendar.length > 0 && <div className="calendar-grid">
        {calendar.map(night => {
          const display = night.available > 0 ? (room.units === 1 ? "Available" : night.available + " available")
            : night.booked >= room.units ? "Booked" : "Blocked";
          return <Link key={night.night} className="calendar-night" href={url(start, night.night) + "#availability-editor"} aria-current={night.night === selected ? "date" : undefined}>
            <time dateTime={night.night}>{shortDate(night.night)}</time>
            <strong>{money(night.rate)}</strong>
            <small className={night.available ? "open-night" : "closed-night"}>{display}</small>
          </Link>;
        })}
      </div>}
    </section>
    <section className="panel listing-panel" id="availability-editor">
      <h2>Change dates or rates</h2>
      <p className="muted">Select a night above or set a date range. Both dates are included.</p>
      <Form task="night" property={property.id} className="filters">
        <input type="hidden" name="calendarFrom" value={start} />
        <AvailabilityEditor key={room.id + selected} room={room} selected={selected} current={calendar.find(n => n.night === selected)} />
      </Form>
    </section>
  </>;
}

export function Listings({ properties, property, rooms, admin, tab, photos, calendar, selectedRoom, calendarUnavailable, start, selected }: {
  properties: Property[]; property?: Property; rooms: Room[]; admin: boolean; tab: ListingTab; photos: Photo[];
  calendar: CalendarNight[]; selectedRoom?: Room; calendarUnavailable: boolean; start: string; selected: string;
}) {
  return <>
    {(properties.length > 1 || admin) && <div className="workspace-controls">
      {properties.length > 0 && <form className="filters">
        <input type="hidden" name="tab" value={tab} />
        <label>Property<PropertySelect properties={properties} current={property?.id} /></label>
        <button>Switch property</button>
      </form>}
      {admin && <details className="panel new-listing"><summary>New listing</summary><Form task="create" className="filters">
        <label>Name<input name="name" required /></label>
        <label>Listing slug<input name="property" pattern="[a-z0-9]+(-[a-z0-9]+)*" required /></label>
        <label>Type<select name="kind"><option value="villa">Villa</option><option value="hotel">Hotel</option></select></label>
        <button className="primary">Create draft</button>
      </Form></details>}
    </div>}
    {property ? <>
      <section className="panel property-context">
        {property.id === "soulstone-villa" && <Image src="/brand/soulstone-villa.webp" alt="" width={152} height={108} unoptimized />}
        <div className="property-context-name">
          <div className="inline"><h2>{property.name}</h2><PropertyStatus property={property} /></div>
          <p>{[property.kind === "villa" ? "Whole villa" : "Hotel", property.location].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="inline property-context-actions">
          <Link className="secondary" href={"/reservations?" + new URLSearchParams({ property: property.id })}>View bookings</Link>
          {admin && <Form task="publish" property={property.id} className="inline">
            <input type="hidden" name="listingTab" value={tab} />
            <button name="published" value={String(!property.published)}>{property.published ? "Unpublish" : "Approve and publish"}</button>
          </Form>}
        </div>
      </section>
      <div role="navigation" aria-label="Property settings" className="property-tabs">
        {Object.entries(listingTabs).map(([key, label]) => <Link key={key} aria-current={tab === key ? "page" : undefined}
          href={listingUrl(property.id, key as ListingTab)}>{label}</Link>)}
      </div>
      {tab === "details" && <ListingDetails property={property} />}
      {tab === "photos" && <section className="panel listing-panel"><h2>Listing photos</h2>
        <p className="muted">The cover is the first photo guests see.</p>
        <Form task="photos" property={property.id}>
          <PhotoOrder key={JSON.stringify(property.photos)} initial={photos} />
        </Form>
        <Form task="upload" property={property.id} className="filters photo-upload">
          <label>Upload an image <small>JPEG, PNG, WebP or AVIF up to 4 MB</small><input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/avif" required /></label>
          <button className="primary">Upload photo</button>
        </Form>
      </section>}
      {tab === "rates" && <section className="panel listing-panel">
        <div className="section-title"><h2>{property.kind === "villa" ? "Villa rate and capacity" : "Room types and rates"}</h2>
          <Link href={listingUrl(property.id, "availability")}>Set rates for specific dates</Link></div>
        {rooms.map(room => <RoomForm key={room.id} property={property} room={room} />)}
        {(property.kind === "hotel" || !rooms.length) && <RoomForm property={property} />}
      </section>}
      {tab === "availability" && <Calendar property={property} rooms={rooms} room={selectedRoom} calendar={calendar}
        start={start} selected={selected} unavailable={calendarUnavailable} />}
    </> : <p className="panel empty">{admin ? "Create a listing to start managing it." : "No properties assigned yet. Contact Bookstay to add your villa."}</p>}
  </>;
}
