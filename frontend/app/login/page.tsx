"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { nextPage } from "@/lib/next";
import Logo from "@/components/Logo";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Keep the page they were heading for when switching between the two forms.
  const [query, setQuery] = useState("");
  useEffect(() => setQuery(window.location.search), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setBusy(true);
    try { await login(email, password); router.replace(nextPage()); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-side px-4 py-10">
      <div className="w-full max-w-sm">
        <Link href="/dashboard"><Logo className="text-2xl" /></Link>
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-xl bg-panel p-7">
          <div className="pb-1">
            <h1 className="text-xl font-bold">Sign in</h1>
            <p className="mt-1 text-muted">New jobs matched to your CV, ready to apply.</p>
          </div>
          {error && <p role="alert" className="alert">{error}</p>}
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="input" />
          </div>
          <button disabled={busy} className="btn btn-primary w-full">{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="mt-5 text-muted">New here? <Link href={`/register${query}`} className="link">Create an account</Link></p>
      </div>
    </main>
  );
}
