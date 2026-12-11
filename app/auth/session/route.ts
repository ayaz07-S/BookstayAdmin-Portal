import { configuration, database, portalOrigin } from "../../../lib/supabase";

export async function POST(request: Request) {
  if (!configuration() || request.headers.get("origin") !== portalOrigin()) {
    return new Response(null, { status: 403 });
  }
  const tokens = await request.json().catch(() => null);
  if (typeof tokens?.access_token !== "string" || typeof tokens?.refresh_token !== "string") {
    return new Response(null, { status: 400 });
  }
  const db = await database();
  const { data, error } = await db.auth.setSession({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
  });
  const account = !error && data.user
    ? await db.from("portal_accounts").select("id").eq("id", data.user.id).eq("active", true).maybeSingle()
    : null;
  if (!account?.data) {
    await db.auth.signOut({ scope: "local" });
    return new Response(null, { status: 403 });
  }
  return new Response(null, { status: 204 });
}
