import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const cookieName = "bookstay-test-session";
const maxAge = 8 * 60 * 60;

export function testLoginEnabled() {
  return process.env.BOOKSTAY_TEST_LOGIN === "1" &&
    (process.env.BOOKSTAY_TEST_SESSION_KEY?.length ?? 0) >= 32 &&
    !process.env.SUPABASE_URL && !process.env.SUPABASE_PUBLISHABLE_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function signature(expires: string) {
  return createHmac("sha256", process.env.BOOKSTAY_TEST_SESSION_KEY!)
    .update(cookieName + ":" + expires).digest("hex");
}

export async function startTestSession(id: string, password: string) {
  if (!testLoginEnabled() || id !== "admin" || password !== "admin@admin") return false;
  const jar = await cookies();
  const expires = String(Math.floor(Date.now() / 1000) + maxAge);
  jar.set(cookieName, expires + "." + signature(expires), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge,
  });
  return true;
}

export async function hasTestSession() {
  if (!testLoginEnabled()) return false;
  const cookie = (await cookies()).get(cookieName)?.value ?? "";
  const match = /^(\d{1,12})\.([a-f0-9]{64})$/.exec(cookie);
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return false;
  return timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(signature(match[1]), "hex"));
}

export async function endTestSession() {
  (await cookies()).delete(cookieName);
}
