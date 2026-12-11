"use server";

import { redirect } from "next/navigation";
import { configuration, database, partner, privilegedDatabase } from "../lib/supabase";
import { endTestSession, startTestSession, testLoginEnabled } from "../lib/test-login";
import { bookingStatuses, validDate } from "../lib/portal-model";

import { accountEmail, createPortalAccount, validPassword } from "../lib/manual-account.mjs";

const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const lines = (data: FormData, key: string) => field(data, key).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const integer = (data: FormData, key: string) => {
  const value = field(data, key);
  if (!/^\d+$/.test(value) || Number(value) > 2147483647) throw new Error("Enter a valid number for " + key);
  return Number(value);
};

function go(path: string, key: string, message: string): never {
  redirect(path + (path.includes("?") ? "&" : "?") + new URLSearchParams({ [key]: message }));
}

export async function authAction(data: FormData) {
  const task = field(data, "task");
  if (task === "signout") {
    await endTestSession();
    if (configuration()) await (await database()).auth.signOut();
    redirect("/login");
  }
  if (task === "signin" && testLoginEnabled()) {
    if (!await startTestSession(field(data, "accountId"), String(data.get("password") ?? ""))) {
      go("/login", "error", "Check your test account ID and password");
    }
    redirect("/dashboard");
  }
  if (!configuration()) go("/login", "error", "Supabase connection is required");
  const db = await database();
  if (task !== "signin") go("/login", "error", "Unknown sign-in action");
  const email = accountEmail(field(data, "accountId"));
  const password = String(data.get("password") ?? "");
  if (!email) go("/login", "error", "Check your account ID and password");
  const { data: auth, error } = await db.auth.signInWithPassword({ email, password });
  if (error || !auth.user) go("/login", "error", "Check your account ID and password");
  const account = await db.from("portal_accounts").select("id").eq("id", auth.user.id).eq("active", true).maybeSingle();
  if (!account.data) {
    await db.auth.signOut({ scope: "local" });
    go("/login", "error", "This account does not have portal access");
  }
  redirect("/");
}

export async function mutate(data: FormData) {
  const { db, admin } = await partner();
  const task = field(data, "task");
  const property = field(data, "property");
  const section = ["edit", "photos", "upload", "create", "publish", "room", "night"].includes(task) ? "listings"
    : ["createOwner", "resetOwnerPassword", "assignment", "active"].includes(task) ? "owners" : "reservations";
  const query = new URLSearchParams();
  if (property && (section === "listings" || section === "reservations")) query.set("property", property);
  if (task === "photos" || task === "upload") query.set("tab", "photos");
  if (task === "room") query.set("tab", "rates");
  if (task === "publish" && ["details", "photos", "rates", "availability"].includes(field(data, "listingTab"))) {
    query.set("tab", field(data, "listingTab"));
  }
  if (task === "night") {
    query.set("tab", "availability");
    query.set("room", field(data, "room"));
    if (validDate(field(data, "calendarFrom"))) query.set("from", field(data, "calendarFrom"));
    if (validDate(field(data, "start"))) query.set("night", field(data, "start"));
  }
  if (task === "status" && Object.hasOwn(bookingStatuses, field(data, "filterStatus"))) {
    query.set("status", field(data, "filterStatus"));
  }
  const path = "/" + section + (query.size ? "?" + query : "");

  try {
    if (["createOwner", "resetOwnerPassword", "assignment", "active", "create", "publish"].includes(task) && !admin) throw new Error("Administrator access required");
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const { error } = await db.rpc(name, args);
      if (error) throw new Error(error.message);
    };

    switch (task) {
      case "createOwner":
        await createPortalAccount(privilegedDatabase(), field(data, "accountId"), String(data.get("password") ?? ""), "owner");
        break;
      case "resetOwnerPassword": {
        const id = field(data, "owner");
        const password = String(data.get("password") ?? "");
        if (!validPassword(password)) throw new Error("Use at least 12 characters with a letter and a digit, and at most 72 bytes.");
        const client = privilegedDatabase();
        const owner = await client.from("portal_accounts").select("id").eq("id", id).eq("role", "owner").maybeSingle();
        if (!owner.data) throw new Error("Property owner account not found");
        const { error } = await client.auth.admin.updateUserById(id, { password });
        if (error) throw new Error(error.message);
        break;
      }
      case "assignment": {
        const owner = field(data, "owner");
        const records = db.from("portal_property_assignments");
        const result = field(data, "mode") === "remove"
          ? await records.delete().eq("owner_id", owner).eq("property_id", property)
          : await records.upsert({ owner_id: owner, property_id: property }, { ignoreDuplicates: true });
        if (result.error) throw new Error(result.error.message);
        break;
      }
      case "active":
        await rpc("partner_set_owner_active", { p_owner: field(data, "owner"), p_active: field(data, "active") === "true" });
        break;
      case "create":
      case "publish":
        await rpc("partner_admin_property", { p_id: property, p_name: field(data, "name"), p_kind: field(data, "kind"), p_published: task === "create" ? null : field(data, "published") === "true" });
        break;
      case "edit": {
        const { error } = await db.from("portal_properties").update({
          name: field(data, "name"), location: field(data, "location"), description: field(data, "description"),
          sleeping: field(data, "sleeping"), amenities: lines(data, "amenities"), house_rules: lines(data, "rules"),
          check_in: field(data, "check_in"), check_out: field(data, "check_out"),
        }).eq("id", property).select("id").single();
        if (error) throw new Error(error.message);
        break;
      }
      case "photos": {
        const original = data.getAll("originalPhoto").map(String);
        const photos = data.getAll("photoPath").map(String);
        if (new Set(photos).size !== photos.length || photos.some(path => !original.includes(path))) {
          throw new Error("Choose photos already on this listing");
        }
        const expected = "{" + original.map(path => JSON.stringify(path)).join(",") + "}";
        const { data: updated, error } = await db.from("portal_properties").update({ photos })
          .eq("id", property).filter("photos", "eq", expected).select("id").maybeSingle();
        if (error) throw new Error(error.message);
        if (!updated) throw new Error("The listing changed. Review its photos and try again.");
        break;
      }
      case "upload": {
        const file = data.get("photo");
        if (!(file instanceof File) || !file.size || file.size > 4194304) throw new Error("Choose a photo up to 4 MB");
        const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };
        const extension = extensions[file.type];
        if (!extension) throw new Error("Choose a JPEG, PNG, WebP or AVIF image");
        const path = property + "/" + crypto.randomUUID() + "." + extension;
        const bucket = db.storage.from("partner-photos");
        const { error } = await bucket.upload(path, file, { contentType: file.type });
        if (error) throw new Error(error.message);
        try {
          await rpc("partner_append_photo", { p_property: property, p_path: path });
        } catch (error) {
          await bucket.remove([path]);
          throw error;
        }
        break;
      }
      case "room":
        await rpc("partner_save_room", { p_property: property, p_room: field(data, "room") || null, p_name: field(data, "name"), p_units: integer(data, "units"), p_capacity: integer(data, "capacity"), p_rate: integer(data, "rate") });
        break;
      case "night": {
        const mode = field(data, "mode");
        if (!["block", "open", "rate", "default"].includes(mode)) throw new Error("Choose a change to apply");
        await rpc("partner_save_nights", { p_property: property, p_room: field(data, "room"), p_start: field(data, "start"), p_end: field(data, "end"),
          p_rate: mode === "rate" ? integer(data, "rate") : null, p_blocked: mode === "block" ? true : mode === "open" ? false : null });
        break;
      }
      case "reserve": {
        if (!["phone", "walk-in"].includes(field(data, "source"))) throw new Error("Select phone or walk-in");
        const rooms = Object.fromEntries([...data.entries()].filter(([key, value]) => key.startsWith("room:") && value && value !== "0").map(([key]) => [key.slice(5), integer(data, key)]));
        await rpc("partner_reserve", { p_property: property, p_request: field(data, "request"), p_source: field(data, "source"),
          p_start: field(data, "start"), p_end: field(data, "end"), p_name: field(data, "name"), p_phone: field(data, "phone"),
          p_guests: integer(data, "guests"), p_meal: data.has("meal"), p_rooms: rooms });
        break;
      }
      case "status":
        await rpc("partner_reservation_status", { p_id: field(data, "reservation"), p_status: field(data, "status") });
        break;
      default:
        throw new Error("Unknown action");
    }
  } catch (error) {
    const errorPath = task === "reserve" ? path + (query.size ? "&" : "?") + "new=1" : path;
    if (error instanceof Error) go(errorPath, "error", error.message);
    go(errorPath, "error", "The change could not be saved");
  }
  const messages: Record<string, string> = {
    edit: "Listing details saved.", photos: "Listing photos updated.", upload: "Photo uploaded.",
    room: "Rate and capacity saved.", night: "Calendar updated.", reserve: "Reservation added.", status: "Reservation status updated.",
  };
  go(path, "message", messages[task] ?? "Changes saved.");
}
