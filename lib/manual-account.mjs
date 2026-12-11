export const accountIdPattern = "[a-z0-9][a-z0-9_-]{2,31}";
const suffix = "@portal-id.invalid";

/** @param {string} id */
export function accountEmail(id) {
  const normalized = id.trim().toLowerCase();
  return new RegExp("^" + accountIdPattern + "$").test(normalized) ? normalized + suffix : null;
}

/** @param {string} email */
export function accountLabel(email) {
  return email.endsWith(suffix) ? email.slice(0, -suffix.length) : email;
}

/** @param {string} password */
export function validPassword(password) {
  return password.length >= 12 && /[a-z]/i.test(password) && /\d/.test(password) && new TextEncoder().encode(password).length <= 72;
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient} db
 * @param {string} id
 * @param {string} password
 * @param {"admin" | "owner"} role
 */
export async function createPortalAccount(db, id, password, role) {
  const email = accountEmail(id);
  if (!email) throw new Error("Use 3–32 letters, digits, underscores or hyphens for the account ID. Start with a letter or digit.");
  if (!validPassword(password)) throw new Error("Use a password with at least 12 characters, a letter and a digit, and at most 72 bytes.");
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(error?.message ?? "Account could not be created.");
  const result = await db.from("portal_accounts").insert({ id: data.user.id, email, role });
  if (result.error) {
    const existing = await db.from("portal_accounts").select("id").eq("id", data.user.id).maybeSingle();
    if (!existing.error && existing.data) return;
    if (!existing.error) {
      const cleanup = await db.auth.admin.deleteUser(data.user.id);
      if (cleanup.error) throw new Error("The account could not be assigned a role or cleaned up. Check Supabase Auth before retrying.");
    }
    throw new Error("The account could not be assigned a portal role.");
  }
}
