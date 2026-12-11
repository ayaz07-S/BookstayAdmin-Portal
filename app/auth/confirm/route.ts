import { redirect } from "next/navigation";
import { database, portalOrigin } from "../../../lib/supabase";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const token = params.get("token_hash");
  const type = params.get("type");
  if (token && (type === "invite" || type === "recovery")) {
    const db = await database();
    const { error } = await db.auth.verifyOtp({ token_hash: token, type });
    if (!error) redirect(portalOrigin() + "/password");
  }
  if (!token && !type) redirect(portalOrigin() + "/auth/complete");
  redirect(portalOrigin() + "/login?error=This+link+is+invalid+or+expired");
}
