"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, Connections, Daily, Job } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { age, cityOf, isActive, isWorking, needsYou, nextRun } from "@/lib/format";
import { useApplications } from "@/lib/useApplications";
import { ApplicationRow } from "@/components/ApplicationsPanel";
import { Page } from "@/components/Page";

const TOP = 4;

// The first page anyone sees. It opens without an account; signing in is asked
// for only when a visitor uses something.
export default function DashboardPage() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-muted">Loading…</p>;
  return user ? <Mine name={user.full_name} /> : <Visitor />;
}

function Visitor() {
  return (
    <Page title="Find jobs that fit your CV" sub="Get matched jobs every morning, with each application prepared for you to submit.">
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/register" className="btn btn-primary">Create an account</Link>
        <Link href="/login" className="btn btn-quiet">Sign in</Link>
      </div>
      <Counts fresh={0} saved={0} waiting={0} applied={0} />
      <Steps cv={false} jobs={false} sites={false} daily={false} />
      <Block title="Top matches"><p className="text-muted">Your best matches will show here, with a score for each.</p></Block>
      <Block title="Applications"><p className="text-muted">Applications you prepare will wait here until you submit them.</p></Block>
    </Page>
  );
}

function Mine({ name }: { name: string }) {
  const apps = useApplications();
  const [hasCv, setHasCv] = useState<boolean | null>(null);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [daily, setDaily] = useState<Daily | null>(null);
  const [sites, setSites] = useState<Connections | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => api.jobs().then(setJobs).catch((e) => setError(e.message)), []);
  const states = (apps.items || []).map((a) => `${a.id}${a.state}`).join();
  useEffect(() => { load(); }, [load, states]);
  useEffect(() => {
    api.getProfile().then((p) => setHasCv(!!p)).catch(() => {});
    api.daily().then(setDaily).catch(() => {});
    api.connections().then(setSites).catch(() => {});
  }, []);

  const all = jobs || [];
  const fresh = all.filter((j) => j.status === "new" && !isActive(j.application_state));
  const top = all.filter((j) => (j.status === "new" || j.status === "approved") && !isActive(j.application_state)).slice(0, TOP);
  const open = (apps.items || []).filter((a) => needsYou(a.state) || isWorking(a.state));
  const waiting = open.filter((a) => needsYou(a.state)).length;
  const connected = !!sites?.items.some((s) => s.state !== "none" && s.state !== "connecting");
  const ready = hasCv !== null && jobs && daily && sites;
  const setUp = hasCv && all.length > 0 && connected && daily?.enabled;

  // First thing for a newcomer; below the jobs once there are some.
  const steps = ready && !setUp && <Steps cv={!!hasCv} jobs={all.length > 0} sites={connected} daily={daily.enabled} />;

  async function prepareTop() {
    setBusy(true); setError("");
    try { await api.apply(top.map((j) => j.id)); await apps.reload(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Page title={waiting ? `${waiting} application${waiting > 1 ? "s" : ""} ready for you to submit` : `Hello${name ? `, ${name.split(" ")[0]}` : ""}`}
      sub={daily && (daily.next_run ? <>Next run {nextRun(daily.next_run, daily.timezone)}. <Link href="/daily" className="link">Change</Link></> : "Here's your job search today.")}>
      {(error || apps.error) && <p role="alert" className="alert mt-5">{error || apps.error}</p>}
      <Counts fresh={fresh.length} saved={all.filter((j) => j.status === "approved").length} waiting={waiting}
        applied={all.filter((j) => j.status === "applied").length} />
      {all.length === 0 && steps}

      {open.length > 0 && (
        <Block title="Applications" action={<Link href="/applications" className="link">See all</Link>}>
          <ul className="border-t">
            {open.slice(0, 5).map((a) => <ApplicationRow key={a.id} a={a} canOpen={apps.canOpen} onChanged={apps.reload} onOpened={apps.onOpened} />)}
          </ul>
        </Block>
      )}

      <Block title="Top matches" action={top.length > 0 && (
        <span className="flex items-center gap-4">
          <Link href="/jobs" className="link">See all</Link>
          {top.length > 1 && <button onClick={prepareTop} disabled={busy} className="btn btn-quiet btn-sm">{busy ? "Starting…" : `Prepare all ${top.length}`}</button>}
        </span>
      )}>
        {top.length > 0 ? (
          <ul className="border-t">
            {top.map((j) => (
              <li key={j.id}>
                <Link href={`/jobs?job=${j.id}`} className="grid grid-cols-[1fr_auto] gap-x-4 border-b py-3 hover:bg-hover">
                  <span className="font-semibold">{j.title}</span>
                  <span className={`font-bold tabular-nums ${j.score >= 70 ? "text-brand" : "text-muted"}`}>{j.score}%</span>
                  <span className="col-span-2 text-sm text-muted">
                    {[j.company, cityOf(j.location), age(j.days_old), j.status === "approved" && "Saved"].filter(Boolean).join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : jobs && <p className="text-muted">{all.length ? "You've dealt with every job found so far." : "Your best matches will show here, with a score for each."}</p>}
      </Block>
      {all.length > 0 && steps}
    </Page>
  );
}

function Counts({ fresh, saved, waiting, applied }: { fresh: number; saved: number; waiting: number; applied: number }) {
  const items = [
    ["New jobs", fresh, "/jobs"], ["Saved", saved, "/jobs?view=saved"], ["Need you", waiting, "/applications"], ["Applied", applied, "/jobs?view=applied"],
  ] as const;
  return (
    <ul className="mt-7 grid grid-cols-2 border-y sm:grid-cols-4 sm:divide-x">
      {items.map(([label, n, href]) => (
        <li key={label}>
          <Link href={href} className="block px-4 py-4 hover:bg-hover">
            <span className="block text-2xl font-bold leading-tight tabular-nums">{n}</span>
            <span className="text-muted">{label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// In the order they depend on each other: jobs need a CV, runs need both.
function Steps({ cv, jobs, sites, daily }: { cv: boolean; jobs: boolean; sites: boolean; daily: boolean }) {
  const steps = [
    { done: cv, title: "Upload your CV", why: "Every job is scored against it.", go: "Upload CV", href: "/cv" },
    { done: jobs, title: "Find your first jobs", why: "Choose a role and city, then search.", go: "Find jobs", href: "/jobs?find=1" },
    { done: sites, title: "Connect your job sites", why: "Naukri, LinkedIn, Indeed, Foundit, Instahyre or Talent500, with your own accounts.", go: "Connect", href: "/daily" },
    { done: daily, title: "Turn on the daily run", why: "New jobs every morning at 8:00, or a time you pick.", go: "Turn on", href: "/daily#time" },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <Block title="Get set up">
      <ol className="border-t">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-4 border-b py-3.5">
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${s.done ? "bg-brand text-white" : "bg-side"}`}>
              {s.done ? <><span aria-hidden>✓</span><span className="sr-only">Done</span></> : i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{s.title}</span>
              <span className="block text-sm text-muted">{s.why}</span>
            </span>
            {!s.done && <Link href={s.href} className={`btn btn-sm ${i === next ? "btn-primary" : "btn-quiet"}`}>{s.go}</Link>}
          </li>
        ))}
      </ol>
    </Block>
  );
}

function Block({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-9">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
