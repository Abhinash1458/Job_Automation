"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, Job } from "@/lib/api";
import { age, changed, cityOf, isActive, STATE_LABEL } from "@/lib/format";
import { useApplications } from "@/lib/useApplications";
import CvBar, { CvProfile } from "@/components/CvBar";
import FindJobs from "@/components/FindJobs";
import JobPane from "@/components/JobPane";

const VIEWS = [["new", "New"], ["saved", "Saved"], ["applied", "Applied"], ["passed", "Passed"], ["all", "All"]] as const;
const STATUS: Record<string, string> = { saved: "approved", applied: "applied", passed: "rejected" };
const NO_FILTERS = { city: "", years: "", place: "", kind: "", score: "", age: "" };
type Filters = typeof NO_FILTERS;
const PAGE = 40;
const BATCH = 4;

const DONE: Record<string, string> = { approved: "Saved", applied: "Applied", rejected: "Passed" };

const inView = (j: Job, view: string) =>
  view === "all" || (view === "new" ? j.status === "new" && !isActive(j.application_state) : j.status === STATUS[view]);

function fits(j: Job, q: string, f: Filters) {
  const text = `${j.title} ${j.company} ${j.location}`.toLowerCase();
  if (!q.toLowerCase().split(/\s+/).every((w) => text.includes(w))) return false;
  if (f.city && cityOf(j.location) !== f.city) return false;
  // Many postings don't state these; keep unknowns rather than hide good jobs.
  if (f.years && j.years_required !== null && j.years_required > Number(f.years)) return false;
  if (f.age && j.days_old !== null && j.days_old > Number(f.age)) return false;
  if (f.place && j.workplace !== f.place) return false;
  if (f.kind && j.company_kind !== f.kind) return false;
  return !f.score || j.score >= Number(f.score);
}

export default function JobsPage() {
  return <Suspense fallback={<p className="p-8 text-muted">Loading…</p>}><Jobs /></Suspense>;
}

function Jobs() {
  const params = useSearchParams();
  const picked = Number(params.get("job")) || null;
  const [view, setView] = useState(() => (VIEWS.some(([k]) => k === params.get("view")) ? params.get("view")! : "new"));
  const [profile, setProfile] = useState<CvProfile | undefined>(undefined);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState("score");
  const [limit, setLimit] = useState(PAGE);
  const [panel, setPanel] = useState<"" | "find" | "filter">(params.get("find") ? "find" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wide, setWide] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(0);
  const apps = useApplications();

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setWide(mq.matches);
    sync(); mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const load = useCallback(() => api.jobs().then(setJobs).catch((e) => setError(e.message)), []);
  useEffect(() => { api.getProfile().then(setProfile).catch(() => setProfile(null)); }, []);
  // A finished application changes which list its job belongs to.
  const states = (apps.items || []).map((a) => `${a.id}${a.state}`).join();
  useEffect(() => { load(); }, [load, states]);

  const shown = useMemo(() => {
    const out = (jobs || []).filter((j) => inView(j, view) && fits(j, q.trim(), f));
    if (sort === "new") out.sort((a, b) => (a.days_old ?? 9999) - (b.days_old ?? 9999) || b.score - a.score);
    return out;
  }, [jobs, view, q, f, sort]);
  const cities = useMemo(() => Array.from(new Set((jobs || []).map((j) => cityOf(j.location)).filter(Boolean))).sort(), [jobs]);
  const count = (v: string) => (jobs || []).filter((j) => inView(j, v)).length;
  const active = Object.values(f).filter(Boolean).length;

  const current = picked ?? (wide ? shown[0]?.id ?? null : null);

  // Phones show the list or the job, so there opening a job is a step you can go back from.
  const select = useCallback((id: number | null) => {
    const url = id ? `/jobs?job=${id}` : "/jobs";
    if (wide) window.history.replaceState(null, "", url);
    else { if (id) scrolled.current = window.scrollY; window.history.pushState(null, "", url); }
  }, [wide]);
  useEffect(() => {
    if (picked && window.location.hash) return; // JobPane's CV section scrolls itself into view
    window.scrollTo(0, picked ? 0 : scrolled.current);
  }, [picked]);

  async function setStatus(id: number, status: string) {
    const at = shown.findIndex((j) => j.id === id);
    const next = shown[at + 1] ?? shown[at - 1];
    await api.setMatchStatus(id, status);
    // Passing moves you on; anything else keeps the job open.
    select(status === "rejected" && at >= 0 ? next?.id ?? null : id);
    await Promise.all([load(), apps.reload()]);
    changed();
  }

  async function prepare(ids: number[]) {
    await api.apply(ids);
    select(ids[0]);
    await Promise.all([apps.reload(), load()]);
  }

  async function prepareBatch() {
    setBusy(true); setError("");
    try { await prepare(shown.slice(0, BATCH).map((j) => j.id)); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  function onKeys(e: React.KeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const next = step && shown[shown.findIndex((j) => j.id === current) + step];
    if (!next || !wide) return;
    e.preventDefault();
    select(next.id);
    listRef.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
  }

  const set = (k: keyof Filters, v: string) => { setF((p) => ({ ...p, [k]: v })); setLimit(PAGE); };
  const toggle = (p: "find" | "filter") => setPanel((x) => (x === p ? "" : p));

  return (
    <main className="lg:grid lg:grid-cols-[384px_minmax(0,1fr)]">
      <div className={`lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-r ${picked ? "max-lg:hidden" : ""}`}>
        <div className="border-b bg-panel px-5 pb-3 pt-5 lg:sticky lg:top-0 lg:z-10">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold">Jobs</h1>
            <button onClick={() => toggle("find")} aria-expanded={panel === "find"} className="btn btn-quiet btn-sm">
              {panel === "find" ? "Close" : "Find new jobs"}
            </button>
          </div>
          <FindJobs open={panel === "find"} profile={profile ?? null} onStarted={() => setPanel("")}
            onDone={() => { setView("new"); load(); }}
            onAdded={(id) => { setPanel(""); setView("new"); setF(NO_FILTERS); setQ(""); load(); select(id); }} />
          {panel !== "find" && (
            <>
              <div className="mt-2 flex gap-4 overflow-x-auto" role="group" aria-label="Show">
                {VIEWS.map(([k, label]) => (
                  <button key={k} aria-pressed={view === k} className="tab" onClick={() => { setView(k); setLimit(PAGE); if (picked && wide) select(null); }}>
                    {label} <span className="tabular-nums">{jobs ? count(k) : ""}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} className="input input-sm"
                  aria-label="Search these jobs" placeholder="Title, company or city" />
                <button onClick={() => toggle("filter")} aria-expanded={panel === "filter"} className="btn btn-quiet btn-sm">
                  Filter{active ? ` (${active})` : ""}
                </button>
              </div>
              {panel === "filter" && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Pick label="City" value={f.city} onChange={(v) => set("city", v)} opts={[["", "Any city"], ...cities.map((c) => [c, c] as [string, string])]} />
                  <Pick label="Experience" value={f.years} onChange={(v) => set("years", v)} opts={[["", "Any experience"], ["2", "Up to 2 years"], ["3", "Up to 3 years"], ["5", "Up to 5 years"]]} />
                  <Pick label="Workplace" value={f.place} onChange={(v) => set("place", v)} opts={[["", "Any workplace"], ["remote", "Remote"], ["hybrid", "Hybrid"], ["onsite", "On-site"]]} />
                  <Pick label="Company" value={f.kind} onChange={(v) => set("kind", v)} opts={[["", "Any company"], ["gcc", "GCC"], ["product", "Product"], ["service", "IT services"]]} />
                  <Pick label="Match" value={f.score} onChange={(v) => set("score", v)} opts={[["", "Any match"], ["70", "70% and up"], ["80", "80% and up"], ["85", "85% and up"]]} />
                  <Pick label="Posted" value={f.age} onChange={(v) => set("age", v)} opts={[["", "Any date"], ["1", "Last day"], ["7", "Last week"], ["30", "Last month"]]} />
                  <Pick label="Sort" value={sort} onChange={setSort} opts={[["score", "Best match first"], ["new", "Newest first"]]} />
                  {active > 0 && <button onClick={() => setF(NO_FILTERS)} className="link text-left text-sm">Clear filters</button>}
                </div>
              )}
              {(error || apps.error) && <p role="alert" className="alert mt-3 text-sm">{error || apps.error}</p>}
            </>
          )}
        </div>

        {view === "new" && shown.length > 1 && (
          <div className="flex items-center justify-between border-b px-5 py-2 text-sm">
            <span className="text-muted" aria-live="polite">{shown.length} job{shown.length === 1 ? "" : "s"}</span>
            <button onClick={prepareBatch} disabled={busy} className="link">Prepare the first {Math.min(BATCH, shown.length)}</button>
          </div>
        )}
        <div ref={listRef} onKeyDown={onKeys}>
          {shown.slice(0, limit).map((j) => (
            <button key={j.id} data-id={j.id} aria-current={j.id === current ? "true" : undefined} onClick={() => select(j.id)}
              className={`grid w-full grid-cols-[1fr_auto] gap-x-3 border-b px-5 py-3 text-left focus-visible:!outline-offset-[-2px] ${j.id === current ? "bg-tint" : "hover:bg-hover"}`}>
              <span className="font-semibold leading-snug">{j.title}</span>
              <span className={`font-bold tabular-nums ${j.score >= 70 ? "text-brand" : "text-muted"}`}>{j.score}%</span>
              <span className="col-span-2 text-sm text-muted">
                {[j.company, cityOf(j.location), age(j.days_old),
                  isActive(j.application_state) ? STATE_LABEL[j.application_state!] : view === "all" && DONE[j.status]].filter(Boolean).join(" · ")}
              </span>
            </button>
          ))}
          {shown.length > limit && (
            <div className="p-4 text-center"><button onClick={() => setLimit((n) => n + PAGE)} className="btn btn-quiet btn-sm">Show more</button></div>
          )}
          {jobs && shown.length === 0 && (
            <p className="px-5 py-8 text-muted">
              {count(view) > 0 ? "No jobs fit this search." : jobs.length === 0 ? (profile ? "No jobs yet. Press Find new jobs to search." : "Your jobs will appear here.")
                : view === "new" ? "You've dealt with every job found so far." : "Nothing here yet."}
            </p>
          )}
        </div>
      </div>

      <div className={`min-w-0 max-w-[840px] px-5 py-6 lg:px-12 lg:py-9 ${picked || profile === null ? "" : "max-lg:hidden"}`}>
        {profile === null && (
          <section className="mb-10">
            <h2 className="text-[26px] font-bold leading-tight">Start with your CV</h2>
            <p className="mb-5 mt-2 max-w-[60ch] text-muted">Every job is scored against it, and your applications use only what it says.</p>
            <CvBar profile={null} onChange={setProfile} />
          </section>
        )}
        {current && (
          <JobPane key={current} id={current} app={apps.items?.find((a) => a.match_id === current)} canOpen={apps.canOpen}
            onAppsChanged={async () => { await apps.reload(); await load(); }} onOpened={apps.onOpened} onStatus={setStatus}
            onPrepare={(id) => prepare([id])} onBack={() => select(null)} />
        )}
      </div>
    </main>
  );
}

function Pick({ label, value, onChange, opts }: {
  label: string; value: string; onChange: (v: string) => void; opts: [string, string][];
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="input input-sm">
      {opts.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}
