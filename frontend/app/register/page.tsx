"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { nextPage } from "@/lib/next";
import Logo from "@/components/Logo";

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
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
    try { await register(email, password, name); router.replace(nextPage()); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-side px-4 py-10">
      <div className="w-full max-w-sm">
        <Link href="/dashboard"><Logo className="text-2xl" /></Link>
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-xl bg-panel p-7">
          <div className="pb-1">
            <h1 className="text-xl font-bold">Create your account</h1>
            <p className="mt-1 text-muted">Next you upload your CV and find jobs that fit it.</p>
          </div>
          {error && <p role="alert" className="alert">{error}</p>}
          <div>
            <label className="label" htmlFor="name">Full name</label>
            <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required className="input" />
            <p className="mt-1 text-sm text-muted">At least 8 characters</p>
          </div>
          <button disabled={busy} className="btn btn-primary w-full">{busy ? "Creating…" : "Create account"}</button>
        </form>
        <p className="mt-5 text-muted">Already have an account? <Link href={`/login${query}`} className="link">Sign in</Link></p>
      </div>
    </main>
  );
}
