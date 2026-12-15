"use client";
import { useEffect, useState } from "react";
import { api, AdaptedCv } from "@/lib/api";

// Review a CV adapted to one job: every change shown next to the original,
// each one can be edited or switched off, and nothing is used until approved.
export default function CvPanel({ matchId }: { matchId: number }) {
  const [cv, setCv] = useState<AdaptedCv | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState("");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getCv(matchId).then(setCv).catch((e) => setError(e.message)).finally(() => setLoaded(true));
  }, [matchId]);

  // Arriving from "Review CV": the browser can't jump here until this exists.
  useEffect(() => {
    if (loaded && window.location.hash === "#cv") document.getElementById("cv")?.scrollIntoView();
  }, [loaded]);

  async function run(what: string, fn: () => Promise<void>) {
    setBusy(what); setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const create = () => run("create", async () => { setCv(await api.createCv(matchId)); setDirty(false); });
  const save = (approved: boolean) => run("save", async () => {
    if (!cv) return;
    setCv(await api.saveCv(matchId, {
      approved, reorder_on: cv.reorder_on, changes: cv.changes.map(({ id, on, after }) => ({ id, on, after })),
    }));
    setDirty(false);
  });

  // Edits need a fresh look, so touching an approved CV makes it a draft again.
  function edit(patch: Partial<AdaptedCv>) {
    setCv((p) => (p ? { ...p, ...patch } : p)); setDirty(true);
  }
  function change(id: string, patch: { on?: boolean; after?: string }) {
    if (cv) edit({ changes: cv.changes.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  }

  const approved = !!cv?.approved && !dirty;

  return (
    <section id="cv" className="mt-9 max-w-[65ch] scroll-mt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">CV for this job</h3>
        {cv && <span className={`tag ${approved ? "tag-ok" : "tag-warn"}`}>{approved ? "Approved" : "Needs your approval"}</span>}
      </div>
      {error && <p role="alert" className="alert mb-3">{error}</p>}

      {!cv && loaded && (
        <>
          <p className="mb-3 text-muted">
            Bring the parts of your CV that matter for this job to the front. Employers, titles, dates and
            education stay exactly as they are, and you approve every change.
          </p>
          <button onClick={create} disabled={!!busy} className="btn btn-quiet btn-sm">
            {busy === "create" ? "Adapting your CV…" : "Adapt my CV"}
          </button>
        </>
      )}

      {cv && (
        <div className="space-y-6">
          {cv.lost.length > 0 && (
            <div className="alert">
              <p className="font-medium">These lines from your CV didn&apos;t carry over. Add them in the Word file before sending it.</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">{cv.lost.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
          )}

          {cv.changes.length === 0 ? (
            <p className="text-sm text-muted">Your wording already suits this job, so nothing was rewritten.</p>
          ) : (
            <ul className="divide-y border-y">
              {cv.changes.map((c) => (
                <li key={c.id} className="py-4">
                  <label className="flex cursor-pointer items-center gap-2 font-semibold">
                    <input type="checkbox" checked={c.on} onChange={(e) => change(c.id, { on: e.target.checked })} />
                    {c.where}
                  </label>
                  <p className="mt-2 text-sm text-muted"><span className="font-medium">Yours:</span> {c.before}</p>
                  <textarea aria-label={`New wording for ${c.where}`} value={c.after} disabled={!c.on} maxLength={2000}
                    onChange={(e) => change(c.id, { after: e.target.value })}
                    rows={Math.max(2, Math.ceil(c.after.length / 70))} className="input mt-2 [field-sizing:content] disabled:opacity-50" />
                </li>
              ))}
            </ul>
          )}

          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" checked={cv.reorder_on} onChange={(e) => edit({ reorder_on: e.target.checked })}
              className="mt-1" />
            <span>
              <span className="font-medium">Put the most relevant skills and bullets first</span>
              {cv.skills_first.length > 0 && <span className="block text-muted">Skills, in order: {cv.skills_first.join(", ")}</span>}
            </span>
          </label>

          {cv.gaps.length > 0 && (
            <div>
              <p className="mb-1.5 font-semibold">The job asks for these, and your CV doesn&apos;t show them</p>
              <div className="flex flex-wrap gap-1.5">{cv.gaps.map((g) => <span key={g} className="tag tag-line">{g}</span>)}</div>
              <p className="mt-2 text-sm text-muted">If you do have one of them, add it to your CV and upload it again.</p>
            </div>
          )}

          {cv.rejected.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">
                {cv.rejected.length} suggestion{cv.rejected.length > 1 ? "s" : ""} left out for going beyond your CV
              </summary>
              <ul className="mt-2 space-y-2">
                {cv.rejected.map((r, i) => <li key={i} className="text-muted">{r.text} <span className="text-danger">({r.why})</span></li>)}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!approved && (
              <button onClick={() => save(true)} disabled={!!busy || cv.changes.some((c) => c.on && !c.after.trim())} className="btn btn-primary btn-sm">
                {busy === "save" ? "Saving…" : "Approve and use this CV"}
              </button>
            )}
            <button onClick={() => run("file", () => api.downloadCv(matchId))} disabled={!!busy || dirty}
              title={dirty ? "Approve your edits first" : undefined} className="btn btn-quiet btn-sm">
              Download Word file
            </button>
            {approved && <button onClick={() => save(false)} disabled={!!busy} className="btn btn-quiet btn-sm">Use my original instead</button>}
            <button onClick={create} disabled={!!busy} className="btn btn-quiet btn-sm">
              {busy === "create" ? "Adapting your CV…" : "Start over"}
            </button>
          </div>
          <p className="text-sm text-muted">
            {approved ? "Open & fill form will attach this version." : "Until you approve it, your original CV is used."}
          </p>
        </div>
      )}
    </section>
  );
}
