"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api, Connections, Daily } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CHANGED, needsYou, nextRun, SITE } from "@/lib/format";
import Logo from "./Logo";

const LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/jobs", label: "Jobs" },
  { href: "/applications", label: "Applications" },
  { href: "/daily", label: "Daily run" },
  { href: "/cv", label: "My CV" },
  { href: "/settings", label: "Settings" },
];

function sitesLine(c: Connections | null) {
  const names = (state: string) => (c?.items || []).filter((i) => i.state === state).map((i) => SITE[i.portal]).join(", ");
  if (names("login")) return `Log in again: ${names("login")}`;
  return names("connected") ? `Connected: ${names("connected")}` : "No job sites connected";
}

export default function Nav() {
  const path = usePathname();
  const { user, logout } = useAuth();
  const [waiting, setWaiting] = useState(0);
  const [daily, setDaily] = useState<Daily | null>(null);
  const [sites, setSites] = useState<Connections | null>(null);

  const load = useCallback(() => {
    if (!user) { setWaiting(0); setDaily(null); setSites(null); return; }
    api.applications().then((a) => setWaiting(a.items.filter((i) => needsYou(i.state)).length)).catch(() => {});
    api.daily().then(setDaily).catch(() => {});
    api.connections().then(setSites).catch(() => {});
  }, [user]);
  useEffect(() => { load(); }, [load, path]);
  useEffect(() => {
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);

  const links = LINKS.map((l) => ({ ...l, on: path.startsWith(l.href), n: l.href === "/applications" ? waiting : 0 }));

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh flex-col bg-side px-3 py-5 lg:flex">
        <Link href="/dashboard" className="px-2.5 pb-5"><Logo /></Link>
        <nav aria-label="Main">
          {links.map((l) => (
            <Link key={l.href} href={l.href} aria-current={l.on ? "page" : undefined}
              className={`mb-0.5 flex justify-between rounded-[7px] px-2.5 py-2 font-medium ${l.on ? "bg-panel shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-text"}`}>
              {l.label}
              {l.n > 0 && <span className="tag tag-warn !px-1.5 !py-0 tabular-nums" aria-label={`${l.n} waiting for you`}>{l.n}</span>}
            </Link>
          ))}
        </nav>
        {daily && (
          <Link href="/daily" className="mt-6 block px-2.5 text-[13px] leading-snug text-muted hover:text-text">
            <span className="block font-semibold text-text">{daily.next_run ? `Next run ${nextRun(daily.next_run, daily.timezone)}` : "Daily run is off"}</span>
            {sitesLine(sites)}
          </Link>
        )}
        <div className="mt-auto px-2.5 text-[13px]">
          {user ? (
            <>
              <p className="truncate text-muted" title={user.email}>{user.full_name || user.email}</p>
              <button onClick={logout} className="font-medium hover:underline">Log out</button>
            </>
          ) : <Link href="/login" className="link text-[15px]">Sign in</Link>}
        </div>
      </aside>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 flex justify-between border-t px-2 bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden">
        {links.map((l) => (
          <Link key={l.href} href={l.href} aria-current={l.on ? "page" : undefined}
            className={`px-1 py-3.5 text-center text-[11px] font-medium ${l.on ? "text-brand shadow-[inset_0_2px_0_var(--brand)]" : "text-muted"}`}>
            {l.label}{l.n > 0 && ` (${l.n})`}
          </Link>
        ))}
      </nav>
    </>
  );
}
