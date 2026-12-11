"use client";

import { useEffect, useRef } from "react";

export default function CompleteAuth() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const values = new URLSearchParams(window.location.hash.slice(1));
    window.history.replaceState(null, "", window.location.pathname);
    const access_token = values.get("access_token");
    const refresh_token = values.get("refresh_token");
    const type = values.get("type");
    const retry = "/login?error=This+link+is+invalid+or+expired";
    if (!access_token || !refresh_token || (type !== "invite" && type !== "recovery")) {
      window.location.replace(retry);
      return;
    }
    void fetch("/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ access_token, refresh_token }),
    }).then(response => window.location.replace(response.ok ? "/password" : retry), () => window.location.replace(retry));
  }, []);
  return <main><p role="status">Checking your sign-in link…</p></main>;
}
