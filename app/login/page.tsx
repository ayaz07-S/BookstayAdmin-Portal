import Link from "next/link";
import { authAction } from "../actions";
import { configuration } from "../../lib/supabase";
import { AuthFrame } from "../brand";
import { testLoginEnabled } from "../../lib/test-login";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { error, message, recover: recoverRequested } = await searchParams;
  const test = testLoginEnabled();
  const recover = !test && recoverRequested;
  const ready = test || Boolean(configuration());
  return <AuthFrame>
    <div className="entry-heading">
      <p>Bookstay Admin portal</p>
      <h1>{recover ? "Reset password" : "Sign in"}</h1>
    </div>
    {!ready && <p className="notice" role="status">Property owner sign-in will be available once account setup is complete.</p>}
    {test && <p className="notice" role="status">Test access · Sample reservations and inventory</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    <form action={authAction} className="fields">
      <input type="hidden" name="task" value={recover ? "recover" : "signin"} />
      <label>{test ? "Account ID" : "Email"}<input name="email" type={test ? "text" : "email"} required autoComplete="username" /></label>
      {!recover && <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>}
      <button className="primary" disabled={!ready}>{recover ? "Send reset link" : "Sign in"}</button>
    </form>
    {!test && <p><Link href={recover ? "/login" : "/login?recover=1"}>{recover ? "Back to sign-in" : "Forgot password?"}</Link></p>}
  </AuthFrame>;
}
