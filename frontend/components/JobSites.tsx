"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Connections, parseTime } from "@/lib/api";
import { changed, SITE } from "@/lib/format";

const STATE: Record<string, { label: string; tone: string }> = {
  none: { label: "Not connected", tone: "" },
  connecting: { label: "Waiting for you to log in", tone: "tag-warn" },
  connected: { label: "Connected", tone: "tag-ok" },
  login: { label: "Login needed", tone: "tag-warn" },
  blocked: { label: "Paused by the site", tone: "tag-warn" },
  error: { label: "Couldn't be read", tone: "tag-warn" },
};

// Each user logs in on the real site in a browser window; the app keeps only
// the session. `refresh` changes when a daily run ends, so counts stay current.
export default function JobSites({ refresh }: { refresh: string }) {
  const [data, setData] = useState<Connections | null>(null);
  const [busy, setBusy] = useState("");
  const [finishing, setFinishing] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => api.connections().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, refresh]);

  const waiting = data?.items.some((c) => c.state === "connecting");
  useEffect(() => {
    if (!waiting) { setFinishing(""); return; }
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const states = data?.items.map((c) => c.state).join();
  useEffect(() => { if (states) changed(); }, [states]);

  async function act(portal: string, fn: () => Promise<Connections | void>) {
    setBusy(portal); setError("");
    try { const r = await fn(); if (r) setData(r); }
    catch (e) { setError((e as Error).message); setFinishing(""); }
    finally { setBusy(""); }
  }

  return (
    <div>
      {error && <p role="alert" className="alert mb-3">{error}</p>}
      {data && !data.available && (
        <p className="mb-3 text-muted">Job sites can only be connected when the app runs on your own PC. Daily runs still read company career pages.</p>
      )}

      <ul className="divide-y">
        {data?.items.map((c) => {
          const s = STATE[c.state];
          const off = !data.available || busy === c.portal;
          return (
            <li key={c.portal} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0">
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{SITE[c.portal]}</span>
                  <span className={`tag ${s.tone}`}>{s.label}</span>
                </div>
                {c.state === "connecting" ? (
                  <p className="mt-1 text-sm text-muted">
                    {finishing === c.portal ? "Checking your login…" : "Log in using the window that opened, then come back and press I've logged in."}
                  </p>
                ) : c.note && (
                  <p className="mt-1 text-sm text-muted">
                    {c.note}{c.checked_at && ` Checked ${parseTime(c.checked_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {c.state === "connecting" ? (
                  <button disabled={off || finishing === c.portal} className="btn btn-primary btn-sm"
                    onClick={() => { setFinishing(c.portal); act(c.portal, () => api.finishConnect(c.portal)); }}>
                    I&apos;ve logged in
                  </button>
                ) : (
                  <>
                    {c.state !== "none" && c.state !== "login" && (
                      <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
                        <input type="checkbox" checked={c.enabled} disabled={off}
                          onChange={(e) => { const on = e.target.checked; act(c.portal, () => api.includeSite(c.portal, on)); }} />
                        Use in daily run
                      </label>
                    )}
                    {c.state !== "connected" && (
                      <button disabled={off} className={`btn btn-sm ${c.state === "none" || c.state === "login" ? "btn-primary" : "btn-quiet"}`}
                        onClick={() => act(c.portal, () => api.connectSite(c.portal))}>
                        {c.state === "none" ? "Connect" : "Connect again"}
                      </button>
                    )}
                    {c.state !== "none" && (
                      <button disabled={off} className="btn btn-text btn-sm" onClick={() => act(c.portal, () => api.disconnectSite(c.portal))}>
                        Disconnect
                      </button>
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t pt-4 text-sm text-muted">
        These sites don&apos;t allow automated reading in their terms and may limit an account that does it. Each is read slowly,
        once a day, and never used to apply or send messages. LinkedIn is the strictest.
      </p>
    </div>
  );
}
