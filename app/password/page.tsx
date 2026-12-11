import { redirect } from "next/navigation";
import { authAction } from "../actions";
import { configuration, database } from "../../lib/supabase";
import { AuthFrame } from "../brand";

export const dynamic = "force-dynamic";

export default async function Password({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (!configuration()) redirect("/login");
  const db = await database();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await searchParams;
  return <AuthFrame><div className="entry-heading"><p>Bookstay Admin portal</p><h1>Set your password</h1></div>
    {error && <p className="notice error" role="alert">{error}</p>}
    <form action={authAction} className="fields"><input type="hidden" name="task" value="password" />
      <label>New password<input type="password" name="password" required minLength={12} autoComplete="new-password" /></label>
      <small>Use at least 12 characters.</small><button className="primary">Save password</button>
    </form>
  </AuthFrame>;
}
