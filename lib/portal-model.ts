export type Property = { id: string; kind: string; name: string; location: string; description: string; sleeping: string; amenities: string[]; house_rules: string[]; check_in: string; check_out: string; photos: string[]; published: boolean };
export const propertyFields = "id,kind,name,location,description,amenities,sleeping,house_rules,check_in,check_out,photos,published";
export type Room = { id: string; name: string; units: number; capacity: number; nightly_rate: number };
export type CalendarNight = { night: string; rate: number; booked: number; available: number };
export type Owner = { id: string; email: string; active: boolean };
export type Assignment = { owner_id: string; property_id: string };
export type Booking = { id: string; property_id: string; guest_name: string; guest_phone: string; check_in: string; check_out: string; source: string; status: string; rooms: Record<string, number>; stay_total: number; meal_total: number };
export const bookingStatuses = { pending: "Pending", confirmed: "Confirmed", arrived: "Arrived", departed: "Departed", cancelled: "Cancelled" };
export const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
export const shortDate = (value: string) => new Intl.DateTimeFormat("en-IN", {
  timeZone: "UTC", day: "numeric", month: "short",
}).format(new Date(value + "T00:00:00Z"));
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function addDays(value: string, days: number) {
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
