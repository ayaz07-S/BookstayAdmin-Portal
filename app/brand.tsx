import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

export function Brand({ light = false }: { light?: boolean }) {
  return <Link className="wordmark" href="/" aria-label="Bookstay Admin portal home">
    <Image src={light ? "/brand/bookstay-logo-light.png" : "/brand/bookstay-logo.png"}
      alt="" width={1111} height={757} unoptimized />
    {light && <span>Admin portal</span>}
  </Link>;
}

export function AuthFrame({ children }: { children: ReactNode }) {
  return <div className="auth-shell">
    <main className="entry">
      <Brand />
      {children}
    </main>
    <div className="auth-image" aria-hidden="true">
      <Image src="/brand/hero-villa.jpg" alt="" fill sizes="(max-width: 760px) 1px, 58vw" priority unoptimized />
    </div>
  </div>;
}
