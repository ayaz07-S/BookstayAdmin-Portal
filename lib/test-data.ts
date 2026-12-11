import { addDays, today, type Assignment, type Booking, type Owner, type Property, type Room } from "./portal-model";

const base = {
  kind: "villa", location: "Karjat, Maharashtra", published: true, check_in: "13:00", check_out: "11:00",
  house_rules: ["Quiet hours after 10:00 PM"], amenities: [], photos: [],
};

const properties: Property[] = [
  { ...base, id: "soulstone-villa", name: "Soulstone Villa", description: "A private pool villa in Karjat for getaways with family and friends.",
    sleeping: "Three air-conditioned bedrooms", amenities: ["Private swimming pool", "Garden and terrace", "Fully equipped kitchen"],
    photos: ["villa-and-pool", "living-room", "vaulted-bedroom"].map(name => "/villas/soulstone/" + name + ".webp") },
  { ...base, id: "karjat-river-house", kind: "hotel", name: "Karjat River House", description: "Garden rooms and family suites in Karjat.",
    sleeping: "Double rooms and family suites", amenities: ["Garden", "Parking"] },
  { ...base, id: "karjat-garden-villa", name: "Karjat Garden Villa", description: "A three-bedroom villa in Karjat.", sleeping: "Three double bedrooms", published: false },
];
const rooms: (Room & { property_id: string })[] = [
  { property_id: "soulstone-villa", id: "whole-villa", name: "Whole villa", units: 1, capacity: 10, nightly_rate: 15000 },
  { property_id: "karjat-river-house", id: "garden-double", name: "Garden double", units: 3, capacity: 2, nightly_rate: 4200 },
  { property_id: "karjat-river-house", id: "family-suite", name: "Family suite", units: 2, capacity: 4, nightly_rate: 6200 },
];
const owners: Owner[] = [
  { id: "aditi", email: "aditi@example.com", active: true },
  { id: "rohan", email: "rohan@example.com", active: true },
];
const assignments: Assignment[] = [
  { owner_id: "aditi", property_id: "soulstone-villa" },
  { owner_id: "rohan", property_id: "karjat-river-house" },
];

function testReservations(): Booking[] {
  const anchor = today();
  const entries = [
    ["Neha Rao", 0, 2, 0, 1, "online", "arrived"],
    ["Aarav Mehta", 1, 4, 1, 2, "online", "confirmed"],
    ["Mira Nair", 2, 4, 0, 1, "phone", "confirmed"],
    ["Dev Shah", 2, 5, 2, 1, "online", "confirmed"],
    ["Tara Desai", 3, 6, 1, 1, "online", "pending"],
    ["Isha Kulkarni", 5, 8, 0, 1, "phone", "confirmed"],
    ["Anika Sen", 6, 9, 2, 2, "online", "confirmed"],
    ["Vihaan Patil", 7, 8, 1, 1, "walk-in", "cancelled"],
    ["Neil D’Souza", 8, 11, 1, 2, "online", "confirmed"],
    ["Kavya Joshi", 10, 14, 0, 1, "online", "confirmed"],
  ] as const;
  return entries.map(([name, start, end, roomIndex, units, source, status], index) => {
    const room = rooms[roomIndex];
    return {
      id: "BS-" + (1041 + index), property_id: room.property_id, guest_name: name, guest_phone: "—",
      check_in: addDays(anchor, start), check_out: addDays(anchor, end), source, status,
      rooms: { [room.id]: units }, stay_total: room.nightly_rate * units * (end - start), meal_total: 0,
    };
  });
}

export function testData() {
  return { properties, rooms, owners, assignments, bookings: testReservations() };
}

export function testCalendar(bookings: Booking[], room: Room, start: string) {
  return Array.from({ length: 14 }, (_, offset) => {
    const night = addDays(start, offset);
    const booked = bookings.filter(b => b.status !== "cancelled" && b.check_in <= night && night < b.check_out)
      .reduce((sum, b) => sum + (b.rooms[room.id] ?? 0), 0);
    return { night, rate: room.nightly_rate, booked, available: room.units - booked };
  });
}

export function testDashboard(bookings: Booking[], propertyIds: string[], start: string, end: string) {
  const inventory = rooms.filter(room => propertyIds.includes(room.property_id));
  const scoped = bookings.filter(booking => propertyIds.includes(booking.property_id));
  const active = scoped.filter(booking => booking.status !== "cancelled");
  const overlap = scoped.filter(booking => booking.check_in <= end && booking.check_out > start);
  const nights = [];
  for (let night = start; night <= end; night = addDays(night, 1)) {
    const booked = active.filter(b => b.check_in <= night && b.check_out > night)
      .reduce((total, b) => total + Object.values(b.rooms).reduce((sum, units) => sum + units, 0), 0);
    if (inventory.length) nights.push({ night, booked, available: inventory.reduce((sum, room) => sum + room.units, 0) - booked });
  }
  return {
    bookings: overlap.filter(b => b.status !== "cancelled").length,
    cancelled: overlap.filter(b => b.status === "cancelled").length,
    arrivals: active.filter(b => b.status === "confirmed" && b.check_in >= start && b.check_in <= end)
      .sort((a, b) => a.check_in.localeCompare(b.check_in)).slice(0, 5),
    departures: active.filter(b => ["confirmed", "arrived"].includes(b.status) && b.check_out >= start && b.check_out <= end)
      .sort((a, b) => a.check_out.localeCompare(b.check_out)).slice(0, 5),
    nights,
  };
}
