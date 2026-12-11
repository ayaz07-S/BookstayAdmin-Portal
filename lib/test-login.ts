import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const cookieName = "bookstay-test-session";
const maxAge = 8 * 60 * 60;
const accounts = {
  admin: { id: "admin", password: "admin@admin", role: "admin", ownerId: null },
  soulstone: { id: "soulstone", password: "soulstone@soulstone", role: "owner", ownerId: "aditi" },
} as const;

export function testLoginEnabled() {
  return process.env.BOOKSTAY_TEST_LOGIN === "1" &&
    (process.env.BOOKSTAY_TEST_SESSION_KEY?.length ?? 0) >= 32 &&
    !process.env.SUPABASE_URL && !process.env.SUPABASE_PUBLISHABLE_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function signature(payload: string) {
  return createHmac("sha256", process.env.BOOKSTAY_TEST_SESSION_KEY!)
    .update(cookieName + ":" + payload).digest("hex");
}

export async function startTestSession(id: string, password: string) {
  if (!testLoginEnabled() || !Object.hasOwn(accounts, id)) return false;
  const account = accounts[id as keyof typeof accounts];
  if (account.password !== password) return false;
  const jar = await cookies();
  const expires = String(Math.floor(Date.now() / 1000) + maxAge);
  const payload = account.role === "admin" ? expires : account.id + ":" + expires;
  jar.set(cookieName, payload + "." + signature(payload), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge,
  });
  return true;
}

export async function testAccount() {
  if (!testLoginEnabled()) return null;
  const cookie = (await cookies()).get(cookieName)?.value ?? "";
  const match = /^((?:(soulstone):)?(\d{1,12}))\.([a-f0-9]{64})$/.exec(cookie);
  if (!match || Number(match[3]) <= Math.floor(Date.now() / 1000)) return null;
  if (!timingSafeEqual(Buffer.from(match[4], "hex"), Buffer.from(signature(match[1]), "hex"))) return null;
  const { id, role, ownerId } = match[2] ? accounts.soulstone : accounts.admin;
  return { id, role, ownerId };
}

export async function endTestSession() {
  (await cookies()).delete(cookieName);
}
