import Link from "next/link";
import { authAction } from "../actions";
import { configuration } from "../../lib/supabase";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { error, message, recover } = await searchParams;
  return <main className="entry">
    <div className="wordmark"><span className="mark" aria-hidden="true" /> Bookstay Partners</div>
    <h1>{recover ? "Reset password" : "Sign in"}</h1>
    {!configuration() && <p role="status">Connect Supabase to enable partner sign-in.</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    <form action={authAction} className="fields">
      <input type="hidden" name="task" value={recover ? "recover" : "signin"} />
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      {!recover && <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>}
      <button className="primary" disabled={!configuration()}>{recover ? "Send reset link" : "Sign in"}</button>
    </form>
    <p><Link href={recover ? "/login" : "/login?recover=1"}>{recover ? "Back to sign-in" : "Forgot password?"}</Link></p>
    {!configuration() && <p><Link className="secondary" href="/demo">Explore the portal demo</Link></p>}
  </main>;
}
