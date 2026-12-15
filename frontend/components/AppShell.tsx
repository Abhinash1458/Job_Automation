"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { signIn } from "@/lib/next";
import Nav from "./Nav";

const BARE = new Set(["/login", "/register"]);

// Side menu plus page. The dashboard opens for anyone; every other page inside
// can rely on there being a signed-in user.
export default function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, loading } = useAuth();
  const router = useRouter();
  const bare = BARE.has(path);
  const open = bare || path === "/dashboard";

  useEffect(() => {
    if (!open && !loading && !user) router.replace(signIn(window.location.pathname + window.location.search + window.location.hash));
  }, [open, loading, user, router]);

  if (bare) return <>{children}</>;
  if (!user && !open) return <p className="p-8 text-muted">Loading…</p>;
  return (
    <div className="lg:grid lg:grid-cols-[208px_minmax(0,1fr)]">
      <Nav />
      <div className="min-w-0 pb-16 lg:pb-0">{children}</div>
    </div>
  );
}
