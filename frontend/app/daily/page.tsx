"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, Daily, DailyConfig, parseTime } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { extension } from "@/lib/extension";
import { changed, nextRun, sameZone } from "@/lib/format";
import ApplySettingsForm from "@/components/ApplySettingsForm";
import JobSites from "@/components/JobSites";
import { Page, Section } from "@/components/Page";

const CITIES = ["Bangalore", "Hyderabad"];
const COMPANY = [["product", "Product companies and GCCs"], ["gcc", "GCCs only"], ["startup", "Startups"], ["service", "IT services"], ["any", "All companies"]];
const JOB = [["any", "Any type"], ["full_time", "Full-time"], ["contract", "Contract"], ["remote", "Remote"]];

const toForm = (d: Daily): DailyConfig => ({
  enabled: d.enabled, run_at: d.run_at, timezone: d.timezone, roles: d.roles,
  cities: d.cities, company_type: d.company_type, job_type: d.job_type,
});

export default function DailyPage() {
  const { user } = useAuth();
  const [d, setD] = useState<Daily | null>(null);
  const [f, setF] = useState<DailyConfig | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.daily().then((r) => {
      // First visit: suggest this computer's own time zone.
      const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
      setD(r); setF({ ...toForm(r), timezone: r.enabled || !here || sameZone(here, r.timezone) ? r.timezone : here });
    }).catch((e) => setError(e.message));
  }, []);

  // Arriving from "Turn on the daily run": the section exists only once loaded.
  const loaded = !!d;
  useEffect(() => {
    if (loaded && window.location.hash === "#time") document.getElementById("time")?.scrollIntoView();
  }, [loaded]);

  const status = d?.last_run?.status;
  const running = status === "running" || status === "pending";
  const poll = useCallback(() => { api.daily().then(setD).catch(() => {}); }, []);
  useEffect(() => {
    // Quick while running; otherwise often enough to notice the morning run.
    const t = setInterval(poll, running ? 3000 : 60000);
    return () => clearInterval(t);
  }, [running, poll]);

  function set<K extends keyof DailyConfig>(k: K, v: DailyConfig[K]) { setMsg(""); setF((p) => (p ? { ...p, [k]: v } : p)); }

  async function act(what: string, fn: () => Promise<void>) {
    setBusy(what); setError(""); setMsg("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  if (!d || !f) return <p className="p-8 text-muted lg:px-12">{error || "Loading…"}</p>;

  const dirty = JSON.stringify(f) !== JSON.stringify(toForm(d));
  const run = d.last_run;

  return (
    <Page title="Daily run" sub={d.next_run ? `Next run ${nextRun(d.next_run, d.timezone)}.` : "Switched off. Turn it on below to get new jobs every morning."}>
      {!d.has_cv && (
        <p className="mt-5 rounded-lg bg-side p-4">Upload your CV in <Link href="/cv" className="link">My CV</Link> first. Jobs are matched against it.</p>
      )}

      <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-tint p-5" aria-live="polite">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-lg font-bold">
            {running ? "Running now" : !run ? "No runs yet" : run.status === "error" ? "The last run failed" : `${run.new_jobs} new job${run.new_jobs === 1 ? "" : "s"}`}
          </h2>
          <p>
            {running ? (d.hosted ? "Reading company career pages. This takes about a minute."
                : "Reading company career pages and your connected sites. Browser windows will open and close by themselves; leave them be.")
              : run ? `${parseTime(run.started_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}. ${run.status === "error" ? run.error : `${run.total} matching job${run.total === 1 ? "" : "s"} in all.`}`
              : "Press Run now to try it."}
          </p>
          {!d.allowed && <p className="mt-1">Daily runs are part of Pro. <Link href="/pricing" className="link">Switch to Pro</Link> to use Run now.</p>}
          {d.allowed && d.has_cv && dirty && !running && <p className="mt-1">Press Save below first, then Run now.</p>}
        </div>
        <div className="flex gap-2">
          <button disabled={!!busy || running || dirty || !d.has_cv || !d.allowed} title={dirty ? "Save your changes first" : undefined}
            onClick={() => act("run", async () => {
              setD(await api.runDaily());
              if (d.hosted && user) await extension.read(user.id);
            })} className="btn btn-primary">
            {running ? "Running…" : "Run now"}
          </button>
          {run?.status === "done" && <Link href="/jobs" className="btn bg-panel hover:bg-hover">See jobs</Link>}
        </div>
      </section>
      {error && <p role="alert" className="alert mt-4">{error}</p>}

      <Section title="Job sites" hint="Log in with your own accounts. You type your password on the site itself, and this app never sees it.">
        <JobSites refresh={`${run?.id}-${run?.status}`} />
      </Section>

      <Section id="time" title="Time and search" hint={d.hosted
        ? "Your browser has to be open at that time to read the job sites. If it was closed, they are read as soon as you open it."
        : "The app has to be running at that time. If your PC was off, the run starts as soon as the app does."}>
        <form aria-label="Time and search" className="space-y-5" onSubmit={(e) => {
          e.preventDefault();
          act("save", async () => { const r = await api.saveDaily(f); setD(r); setF(toForm(r)); setMsg("Saved."); changed();
            if (r.hosted && user) extension.refresh(user.id).catch(() => {}); });
        }}>
          {!d.allowed && <p className="text-muted">Daily runs are part of Pro. <Link href="/pricing" className="link">See plans</Link></p>}
          <label className="flex w-fit cursor-pointer items-center gap-2 font-medium">
            <input type="checkbox" checked={f.enabled} disabled={!d.allowed} onChange={(e) => set("enabled", e.target.checked)} />
            Run every day
          </label>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="d-time">Time</label>
              <input id="d-time" type="time" required value={f.run_at} onChange={(e) => set("run_at", e.target.value)} className="input" />
              <p className="mt-1 text-sm text-muted">{f.timezone.replace(/_/g, " ")} time</p>
            </div>
            <fieldset>
              <legend className="label">Cities</legend>
              <div className="flex gap-5 pt-2">
                {CITIES.map((c) => (
                  <label key={c} className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={f.cities.includes(c)}
                      onChange={(e) => set("cities", CITIES.filter((x) => (x === c ? e.target.checked : f.cities.includes(x))))} />
                    {c}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="d-roles">Roles, separated by commas</label>
              <input id="d-roles" value={f.roles} maxLength={500} onChange={(e) => set("roles", e.target.value)}
                placeholder={d.roles_from_cv.join(", ") || "AI Engineer, ML Engineer"} className="input" />
              <p className="mt-1 text-sm text-muted">Leave empty to use the roles from your CV. Job sites are searched for the first four.</p>
            </div>
            <div>
              <label className="label" htmlFor="d-co">Companies</label>
              <select id="d-co" value={f.company_type} onChange={(e) => set("company_type", e.target.value)} className="input">
                {COMPANY.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="d-job">Job type</label>
              <select id="d-job" value={f.job_type} onChange={(e) => set("job_type", e.target.value)} className="input">
                {JOB.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="flex items-center gap-3" aria-live="polite">
            <button disabled={!!busy || !f.cities.length} className="btn btn-primary">{busy === "save" ? "Saving…" : "Save"}</button>
            {!f.cities.length && <span className="text-danger">Pick at least one city.</span>}
            {msg && <span className="text-brand">{msg}</span>}
          </div>
        </form>
      </Section>

      <Section title="After each run"><ApplySettingsForm section="auto" /></Section>
    </Page>
  );
}
