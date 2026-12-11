import { createClient } from "@supabase/supabase-js";
import { createPortalAccount } from "../lib/manual-account.mjs";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BOOKSTAY_ADMIN_ID, BOOKSTAY_ADMIN_PASSWORD } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !BOOKSTAY_ADMIN_ID || !BOOKSTAY_ADMIN_PASSWORD) {
  throw new Error("Set the Supabase server credentials, BOOKSTAY_ADMIN_ID and BOOKSTAY_ADMIN_PASSWORD in your local .env.");
}
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
await createPortalAccount(db, BOOKSTAY_ADMIN_ID, BOOKSTAY_ADMIN_PASSWORD, "admin");
console.log("Administrator account created.");
