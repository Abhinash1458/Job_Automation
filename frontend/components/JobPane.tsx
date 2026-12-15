"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Application, MatchDetail } from "@/lib/api";
import { age, foundOn, isActive, isWorking, KIND, PLACE, STATE_LABEL, STATE_TONE } from "@/lib/format";
import ApplicationActions from "./ApplicationActions";
import CvPanel from "./CvPanel";

const H = "mb-2 text-base font-semibold";

// Everything about one job: how it fits, the posting, and the application.
export default function JobPane({ id, app, canOpen, onAppsChanged, onOpened, onStatus, onPrepare, onBack }: {
  id: number;
  app?: Application;
  canOpen: boolean;
  onAppsChanged: () => Promise<void>;
  onOpened: () => void;
  onStatus: (id: number, status: string) => Promise<void>;
  onPrepare: (id: number) => Promise<void>;
  onBack: () => void;
}) {
  const [m, setM] = useState<MatchDetail | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => api.getMatch(id).then(setM).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load, app?.state, app?.has_packet]);

  async function act(what: string, fn: () => Promise<unknown>) {
    setBusy(what); setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }
  const move = (status: string) => act("status", async () => { await onStatus(id, status); await load(); });

  const back = <button onClick={onBack} className="link mb-5 lg:hidden">← All jobs</button>;
  if (!m) return <div>{back}<p className={error ? "alert" : "text-muted"}>{error || "Loading…"}</p></div>;

  const started = isActive(app?.state);
  const facts = [
    m.company, m.location, PLACE[m.workplace], m.years_required !== null ? `${m.years_required}+ years` : "",
    KIND[m.company_kind], age(m.days_old), foundOn(m.source),
  ].filter(Boolean);
  const named = m.skills_both.length + m.skills_job.length > 0;

  const about = (
    <section className="mt-9" key="about">
      <h3 className={H}>About the job</h3>
      <About text={m.description === m.title ? "" : m.description} url={m.url} key={m.id} />
    </section>
  );
  const papers = (
    <div key="papers">
      <CvPanel key={`${m.id}-${isWorking(app?.state)}`} matchId={m.id} />
      <Letter m={m} busy={busy === "letter"} waiting={isWorking(app?.state)}
        onWrite={() => act("letter", async () => setM(await api.tailorMatch(id)))} />
    </div>
  );

  return (
    <article>
      {back}
      <h2 className="text-[26px] font-bold leading-[1.15] lg:text-[30px]">{m.title}</h2>
      <p className="mt-2 text-muted">{facts.join(" · ")}</p>

      <div className="mt-5">
        {app && started ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className={`tag ${STATE_TONE[app.state] || ""}`}>{STATE_LABEL[app.state]}</span>
              {isWorking(app.state) && <span className="text-sm text-muted">Writing your cover letter and adapting your CV.</span>}
              {app.note && <span className="text-sm text-muted">{app.note}</span>}
            </div>
            <ApplicationActions app={app} canOpen={canOpen} onOpened={onOpened} onChanged={onAppsChanged} inPane />
            {app.state === "submitted" && (
              <button disabled={!!busy} onClick={() => move("approved")} className="btn btn-quiet btn-sm">I haven&apos;t submitted it</button>
            )}
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {m.status === "applied" ? (
              <>
                <span className="tag tag-ok">Applied</span>
                <button disabled={!!busy} onClick={() => move("approved")} className="btn btn-text btn-sm">Move back to saved</button>
              </>
            ) : m.status === "rejected" ? (
              <>
                <span className="tag">Passed</span>
                <button disabled={!!busy} onClick={() => move("new")} className="btn btn-text btn-sm">Undo pass</button>
              </>
            ) : (
              <>
                <button disabled={!!busy} onClick={() => act("prepare", () => onPrepare(id))} className="btn btn-primary mr-1">
                  {busy === "prepare" ? "Starting…" : "Prepare application"}
                </button>
                <button disabled={!!busy} aria-pressed={m.status === "approved"} onClick={() => move(m.status === "approved" ? "new" : "approved")} className="btn btn-text">
                  {m.status === "approved" ? "Saved ✓" : "Save"}
                </button>
                <button disabled={!!busy} onClick={() => move("rejected")} className="btn btn-text">Pass</button>
                <button disabled={!!busy} onClick={() => move("applied")} className="btn btn-text">I already applied</button>
              </>
            )}
          </div>
        )}
        {app?.state === "failed" && <p className="mt-3 text-sm text-danger">Preparing this failed. {app.note}</p>}
        {error && <p role="alert" className="alert mt-4">{error}</p>}
      </div>

      <section aria-label="Match" className="mt-7 grid gap-x-7 gap-y-4 border-t pt-7 sm:grid-cols-[auto_1fr]">
        <p className="text-[56px] font-bold leading-[.95] tracking-[-.05em] text-brand tabular-nums">
          {m.score}%<span className="sr-only"> match</span>
        </p>
        <div className="space-y-3.5">
          {m.skills_both.length > 0 && <Skills title="On your CV" list={m.skills_both} tone="tag-ok" />}
          {m.skills_job.length > 0 && <Skills title="In the posting, not found on your CV" list={m.skills_job} tone="tag-line" />}
          {!named && <p className="text-muted">The saved text doesn&apos;t name specific skills. Check the full posting before you apply.</p>}
          {m.breakdown.length > 0 && (
            <details className="text-sm">
              <summary className="link w-fit cursor-pointer">How the score was worked out</summary>
              <table className="mt-2 w-full max-w-xl">
                <thead className="sr-only"><tr><th>Factor</th><th>Detail</th><th>Score</th><th>Share of total</th></tr></thead>
                <tbody>
                  {m.breakdown.map((f) => (
                    <tr key={f.factor} className="border-b align-top">
                      <th scope="row" className="py-2 pr-4 text-left font-medium">{f.factor}</th>
                      <td className="py-2 pr-4 text-muted">{f.detail}</td>
                      <td className="py-2 pr-4 text-right font-semibold tabular-nums">{f.score}</td>
                      <td className="whitespace-nowrap py-2 text-right text-muted tabular-nums">{Math.round(f.weight * 100)}% of total</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </div>
      </section>

      {started || m.cover_letter ? [papers, about] : [about, papers]}
    </article>
  );
}

function Skills({ title, list, tone }: { title: string; list: string[]; tone: string }) {
  return (
    <div>
      <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>
      <ul className="flex flex-wrap gap-1.5">{list.map((s) => <li key={s} className={`tag ${tone}`}>{s}</li>)}</ul>
    </div>
  );
}

function About({ text, url }: { text: string; url: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > 900;
  return (
    <>
      {text ? (
        <p className={`max-w-[65ch] whitespace-pre-line ${long && !all ? "line-clamp-[12]" : ""}`}>{text}</p>
      ) : (
        <p className="text-muted">No description was saved for this job.</p>
      )}
      <p className="mt-3 flex gap-5">
        {long && <button onClick={() => setAll((a) => !a)} aria-expanded={all} className="link">{all ? "Show less" : "Show more"}</button>}
        <a href={url} target="_blank" rel="noreferrer" className="link">Full posting ↗</a>
      </p>
    </>
  );
}

function Letter({ m, busy, waiting, onWrite }: { m: MatchDetail; busy: boolean; waiting: boolean; onWrite: () => void }) {
  return (
    <section id="letter" className="mt-9 scroll-mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className={H}>Cover letter and answers</h3>
        {m.cover_letter && <button onClick={onWrite} disabled={busy || waiting} className="btn btn-text btn-sm">{busy ? "Writing…" : "Write again"}</button>}
      </div>
      {!m.cover_letter ? (
        <>
          <p className="mb-3 max-w-[65ch] text-muted">Written for this job using only facts from your CV.</p>
          <button onClick={onWrite} disabled={busy || waiting} className="btn btn-quiet btn-sm">
            {busy || waiting ? "Writing…" : "Write cover letter"}
          </button>
        </>
      ) : (
        <div className="max-w-[65ch] space-y-6">
          {m.pitch && <p className="font-medium">{m.pitch}</p>}
          <p className="whitespace-pre-line rounded-lg bg-side p-5">{m.cover_letter}</p>
          {m.answers.length > 0 && (
            <dl className="space-y-4">
              {m.answers.map((qa, i) => (
                <div key={i}>
                  <dt className="font-semibold">{qa.question}</dt>
                  <dd className="mt-0.5 text-muted">{qa.answer || "Yours to answer on the form. Your CV doesn't say."}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
