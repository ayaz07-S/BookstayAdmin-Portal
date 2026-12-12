import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export function configuration() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export async function database() {
  const config = configuration();
  if (!config) throw new Error("Supabase is not configured");
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values) => {
        try {
          for (const { name, value, options } of values) jar.set(name, value, options);
        } catch {
          // Middleware refreshes cookies on requests that render server components.
        }
      },
    },
  });
}

export function privilegedDatabase() {
  const config = configuration();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key) throw new Error("Owner onboarding is not configured");
  return createClient(config.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function partner() {
  if (!configuration()) redirect("/login");
  const db = await database();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login");
  const { data: account } = await db.rpc("partner_read_accounts").eq("id", user.id).eq("active", true)
    .maybeSingle<{ id: string; email: string; role: string; active: boolean }>();
  if (!account) redirect("/login?error=Your+account+does+not+have+portal+access");
  return { db, account, admin: account.role === "admin" };
}

export function portalOrigin() {
  const origin = process.env.PORTAL_ORIGIN;
  if (!origin) throw new Error("Portal origin is not configured");
  return new URL(origin).origin;
}
