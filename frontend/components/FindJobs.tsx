"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, MatchRun } from "@/lib/api";
import { CvProfile } from "./CvBar";

const COMPANY: [string, string][] = [["gcc", "GCCs"], ["product", "Product companies"], ["startup", "Startups"], ["service", "IT services"], ["any", "All companies"]];
const JOB: [string, string][] = [["any", "Any type"], ["full_time", "Full-time"], ["contract", "Contract"], ["remote", "Remote"]];

// Brings new jobs in: a fresh search, or one link of the user's own. Progress
// stays visible after the form is closed.
export default function FindJobs({ open, profile, onStarted, onDone, onAdded }: {
  open: boolean;
  profile: CvProfile;
  onStarted: () => void;
  onDone: () => void;
  onAdded: (id: number) => void;
}) {
  const [run, setRun] = useState<MatchRun | null>(null);
  const [role, setRole] = useState("");
  const [location, setLocation] = useState("Bangalore");
  const [companyType, setCompanyType] = useState("gcc");
  const [jobType, setJobType] = useState("any");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState("");
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  const stop = () => { if (poll.current) clearInterval(poll.current); poll.current = null; };

  const watch = useCallback((id: number) => {
    stop();
    poll.current = setInterval(async () => {
      let r: MatchRun;
      try { r = await api.getRun(id); } catch { return; } // a missed poll is retried
      setRun(r);
      if (r.status === "done") {
        stop();
        setFinished(r.total ? `The search found ${r.total} jobs.` : "No jobs matched. Try a broader role or all companies.");
        done.current();
      } else if (r.status === "error") { stop(); setError(r.error || "The search failed."); }
    }, 2000);
  }, []);

  useEffect(() => {
    api.latestRun().then((r: MatchRun | null) => {
      if (r && (r.status === "running" || r.status === "pending")) { setRun(r); watch(r.id); }
    }).catch(() => {});
    return stop;
  }, [watch]);

  useEffect(() => {
    const headline = profile?.data?.headline;
    if (headline) setRole((prev) => prev || headline.split(/[|,]/)[0].trim());
  }, [profile]);

  const running = run?.status === "running" || run?.status === "pending";

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setFinished("");
    const keywords = role.split(",").map((k) => k.trim()).filter(Boolean);
    try {
      const r: MatchRun = await api.startRun({
        company_type: companyType, job_type: jobType,
        keywords: keywords.length ? keywords : undefined, location: location.trim() || undefined,
      });
      setRun(r); watch(r.id); onStarted();
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <>
      <div aria-live="polite" className="text-sm">
        {running && <p className="mt-2 text-muted">Searching company career pages. This can take a minute or two.</p>}
        {!running && finished && <p className="mt-2 text-muted">{finished}</p>}
        {error && (
          <p className="alert mt-3">
            {error}{/limit reached|Upgrade/i.test(error) && <> <Link href="/pricing" className="font-semibold underline">See plans</Link></>}
          </p>
        )}
      </div>
      {open && (adding ? (
        <AddLink onAdded={(id) => { setAdding(false); onAdded(id); }} onCancel={() => setAdding(false)} />
      ) : (
        <form onSubmit={search} className="mt-4 space-y-3 pb-2">
          <div>
            <label className="label" htmlFor="fj-role">Roles, separated by commas</label>
            <input id="fj-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="AI Engineer, ML Engineer" className="input" />
          </div>
          <div>
            <label className="label" htmlFor="fj-loc">City</label>
            <input id="fj-loc" value={location} onChange={(e) => setLocation(e.target.value)} className="input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="fj-co">Companies</label>
              <select id="fj-co" value={companyType} onChange={(e) => setCompanyType(e.target.value)} className="input">
                {COMPANY.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="fj-type">Job type</label>
              <select id="fj-type" value={jobType} onChange={(e) => setJobType(e.target.value)} className="input">
                {JOB.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <button disabled={!profile || running} className="btn btn-primary">{running ? "Searching…" : "Search"}</button>
            <button type="button" onClick={() => setAdding(true)} className="link">Add a job link instead</button>
          </div>
          {!profile && <p className="text-sm text-muted">Upload your CV first, so jobs can be scored against it.</p>}
        </form>
      ))}
    </>
  );
}

function AddLink({ onAdded, onCancel }: { onAdded: (id: number) => void; onCancel: () => void }) {
  const [d, setD] = useState({ url: "", title: "", company: "", location: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bind = (k: keyof typeof d) => ({
    id: `al-${k}`, value: d[k], className: "input",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD((p) => ({ ...p, [k]: e.target.value })),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try { onAdded((await api.addLink(d)).id); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 pb-2">
      <div><label className="label" htmlFor="al-url">Job link</label><input {...bind("url")} type="url" required placeholder="https://" /></div>
      <div><label className="label" htmlFor="al-title">Job title</label><input {...bind("title")} required minLength={2} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label" htmlFor="al-company">Company</label><input {...bind("company")} required /></div>
        <div><label className="label" htmlFor="al-location">City (optional)</label><input {...bind("location")} /></div>
      </div>
      <div>
        <label className="label" htmlFor="al-description">Job description (optional)</label>
        <textarea {...bind("description")} rows={4} />
        <p className="mt-1 text-sm text-muted">Paste it for a better score and cover letter.</p>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn btn-primary">{busy ? "Adding…" : "Add job"}</button>
        <button type="button" onClick={onCancel} className="btn btn-text">Back to search</button>
      </div>
    </form>
  );
}
