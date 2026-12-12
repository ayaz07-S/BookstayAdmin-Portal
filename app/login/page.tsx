import { authAction } from "../actions";
import { configuration } from "../../lib/supabase";
import { AuthFrame } from "../brand";
import { testLoginEnabled } from "../../lib/test-login";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { error, message } = await searchParams;
  const test = testLoginEnabled();
  const ready = test || Boolean(configuration());
  return <AuthFrame>
    <div className="entry-heading">
      <p>Bookstay Admin portal</p>
      <h1>Sign in</h1>
    </div>
    {!ready && <p className="notice" role="status">Property owner sign-in will be available once account setup is complete.</p>}
    {test && <p className="notice" role="status">Test access · Sample reservations and inventory</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    <form action={authAction} className="fields">
      <input type="hidden" name="task" value="signin" />
      <label>{test ? "Account ID" : "Email or account ID"}<input name="accountId" type="text" required autoComplete="username" /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="primary" disabled={!ready}>Sign in</button>
    </form>
  </AuthFrame>;
}
