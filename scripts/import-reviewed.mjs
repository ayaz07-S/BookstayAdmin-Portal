import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const [input] = process.argv.slice(2);
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !input) {
  throw new Error("Supply a reviewed bookings JSON file and set the Supabase server credentials.");
}

const rows = JSON.parse(await readFile(input, "utf8"));
if (!Array.isArray(rows) || rows.length === 0) throw new Error("Expected a non-empty array of reviewed bookings.");
const refs = rows.map(row => typeof row?.reference === "string" ? row.reference.trim() : "");
if (refs.some(ref => !ref) || new Set(refs).size !== refs.length) {
  throw new Error("Every input row must have a distinct legacy reference.");
}

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
for (const [index, row] of rows.entries()) {
  const { error } = await db.rpc("partner_import_reservation", { p_details: row });
  if (error) throw new Error("Import stopped at row " + (index + 1) + ". " + error.message);
}
console.log("Reconciled " + rows.length + " bookings.");
