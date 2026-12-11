import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PORTAL_ORIGIN } = process.env;
const [adminEmail, villaOwner, hotelOwner] = process.argv.slice(2).map(email => email.toLowerCase().trim());
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !PORTAL_ORIGIN || !adminEmail || Boolean(villaOwner) !== Boolean(hotelOwner)) {
  throw new Error("Set Supabase server credentials and PORTAL_ORIGIN. Supply an administrator email and optionally both preview owner emails.");
}
if (villaOwner && new Set([adminEmail, villaOwner, hotelOwner]).size !== 3) throw new Error("Use three distinct emails.");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function checked({ error, data }) {
  if (error) throw error;
  return data;
}

async function provision(email, role, property) {
  const existing = checked(await db.from("portal_accounts").select("id,role").eq("email", email).maybeSingle());
  if (existing && existing.role !== role) throw new Error("Account already has a different portal role.");
  let id = existing?.id;
  if (!id) {
    const { user } = checked(await db.auth.admin.inviteUserByEmail(email, {
      redirectTo: new URL("/auth/confirm", PORTAL_ORIGIN).href,
    }));
    id = user.id;
    checked(await db.from("portal_accounts").insert({ id, email, role }));
  }
  if (property) checked(await db.from("portal_property_assignments").upsert(
    { owner_id: id, property_id: property }, { ignoreDuplicates: true },
  ));
}

await provision(adminEmail, "admin");
if (villaOwner) {
  await provision(villaOwner, "owner", "soulstone-villa");
  await provision(hotelOwner, "owner", "preview-hotel");
}
console.log("Portal accounts provisioned.");
