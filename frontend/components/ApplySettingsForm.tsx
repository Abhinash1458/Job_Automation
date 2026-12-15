"use client";
import { useEffect, useState } from "react";
import { api, ApplySettings } from "@/lib/api";

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <p className="font-medium">{label}</p>
        <p className="mt-0.5 text-sm text-muted">{hint}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-brand" : "bg-[#83918a]"}`}>
        <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
      </button>
    </div>
  );
}

// `section` picks which half of the one settings record this form edits.
export default function ApplySettingsForm({ section }: { section: "auto" | "details" }) {
  const [s, setS] = useState<ApplySettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { api.applySettings().then(setS).catch((e) => setError(e.message)); }, []);

  function set<K extends keyof ApplySettings>(k: K, v: ApplySettings[K]) {
    setMsg(""); setS((p) => (p ? { ...p, [k]: v } : p));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!s) return;
    setBusy(true); setMsg(""); setError("");
    try { setS(await api.saveApplySettings(s)); setMsg("Saved."); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  if (!s) return <p className="text-muted">{error || "Loading…"}</p>;

  return (
    <form onSubmit={save} className="space-y-6">
      {section === "auto" ? (
        <>
          <Toggle label="Prepare my best matches automatically" on={s.auto_prepare} onChange={(v) => set("auto_prepare", v)}
            hint="After every search, new jobs above your bar are queued for you. You still submit each one yourself." />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="as-score">Only jobs matching at least {s.min_score}%</label>
              <input id="as-score" type="range" min={50} max={100} step={5} value={s.min_score}
                onChange={(e) => set("min_score", Number(e.target.value))} className="w-full" />
            </div>
            <div>
              <label className="label" htmlFor="as-max">At most this many a day</label>
              <input id="as-max" type="number" min={1} max={20} required value={s.max_per_day || ""}
                onChange={(e) => set("max_per_day", Number(e.target.value))} className="input" />
            </div>
          </div>
          <Toggle label="Write a cover letter for each" on={s.write_packet} onChange={(v) => set("write_packet", v)}
            hint="Includes answers to common questions, using only facts from your CV. Counts toward your daily limit." />
          <Toggle label="Adapt my CV for each" on={s.adapt_cv} onChange={(v) => set("adapt_cv", v)}
            hint="Suggests wording and order that suit the job, without adding anything new. You approve it before it's used. Included with the cover letter in your daily limit." />
        </>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="as-phone">Phone</label>
              <input id="as-phone" type="tel" value={s.phone} onChange={(e) => set("phone", e.target.value)} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="as-li">LinkedIn URL</label>
              <input id="as-li" type="url" value={s.linkedin_url} onChange={(e) => set("linkedin_url", e.target.value)} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="as-pf">Portfolio URL</label>
              <input id="as-pf" type="url" value={s.portfolio_url} onChange={(e) => set("portfolio_url", e.target.value)} className="input" />
            </div>
          </div>
        </>
      )}
      <div className="flex items-center gap-3" aria-live="polite">
        <button disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Save"}</button>
        {msg && <span className="text-brand">{msg}</span>}
        {error && <span className="text-danger">{error}</span>}
      </div>
    </form>
  );
}
