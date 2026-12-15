"use client";
import { useState } from "react";
import Link from "next/link";
import { api, Application } from "@/lib/api";
import { changed, needsYou } from "@/lib/format";

// What can be done with one application. The final Submit press is always the
// user's own, on the company's form.
export default function ApplicationActions({ app, canOpen, onChanged, onOpened, inPane = false }: {
  app: Application;
  canOpen: boolean;
  onChanged: () => Promise<void> | void;
  onOpened: () => void;
  inPane?: boolean; // the CV and letter are already on screen below
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function act(fn: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await fn(); await onChanged(); changed(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const ready = needsYou(app.state);
  return (
    <div>
      <div className={`flex flex-wrap items-center gap-2 ${inPane ? "" : "md:justify-end"}`}>
        {ready && (
          <>
            {canOpen ? (
              <button disabled={busy} className="btn btn-primary btn-sm"
                onClick={() => act(async () => { await api.openApplication(app.id); onOpened(); })}>
                Open &amp; fill form
              </button>
            ) : (
              <a href={app.url} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">Open posting ↗</a>
            )}
            {app.cv === "draft" && (inPane
              ? <button className="btn btn-quiet btn-sm" onClick={() => document.getElementById("cv")?.scrollIntoView()}>Review CV</button>
              : <Link href={`/jobs?job=${app.match_id}#cv`} className="btn btn-quiet btn-sm">Review CV</Link>)}
            <button disabled={busy} className="btn btn-quiet btn-sm" onClick={() => act(() => api.setApplication(app.id, "submitted"))}>
              I submitted it
            </button>
          </>
        )}
        {(app.state === "failed" || app.state === "skipped") && (
          <button disabled={busy} className="btn btn-quiet btn-sm" onClick={() => act(() => api.apply([app.match_id]))}>
            {app.state === "failed" ? "Try again" : "Restore"}
          </button>
        )}
        {app.state !== "submitted" && app.state !== "skipped" && (
          <button disabled={busy} className="btn btn-text btn-sm" onClick={() => act(() => api.setApplication(app.id, "skipped"))}>Skip</button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
