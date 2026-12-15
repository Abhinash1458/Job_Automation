"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Connections, parseTime } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { extension, useExtension } from "@/lib/extension";
import { changed, SITE } from "@/lib/format";
import GetExtension from "./GetExtension";

const STATE: Record<string, { label: string; tone: string }> = {
  none: { label: "Not connected", tone: "" },
  connecting: { label: "Waiting for you to log in", tone: "tag-warn" },
  connected: { label: "Connected", tone: "tag-ok" },
  login: { label: "Login needed", tone: "tag-warn" },
  blocked: { label: "Paused by the site", tone: "tag-warn" },
  error: { label: "Couldn't be read", tone: "tag-warn" },
};

// Each user logs in on the real site: in a window on this PC, or through the
// browser extension when the app is hosted. `refresh` changes when a daily run ends, so counts stay current.
export default function JobSites({ refresh }: { refresh: string }) {
  const [data, setData] = useState<Connections | null>(null);
  const [busy, setBusy] = useState("");
  const [finishing, setFinishing] = useState("");
  const [error, setError] = useState("");

  const { user } = useAuth();
  const me = user?.id;
  const hosted = data?.via === "extension";
  const { extension: ext, outdated } = useExtension(hosted);
  const missing = hosted && (ext === null || outdated);

  const load = useCallback(() => api.connections().then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, refresh]);

  const waiting = data?.items.some((c) => c.state === "connecting");
  useEffect(() => {
    if (!waiting) { setFinishing(""); return; }
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [waiting, load]);

  // Keeps the extension's key and run time current.
  useEffect(() => { if (hosted && me) extension.refresh(me).catch(() => {}); }, [hosted, me]);

  // The extension moved to the next site: the last one's result is on its way.
  const reading = ext?.reading;
  useEffect(() => {
    if (!hosted) return;
    const soon = setTimeout(load, 1000), later = setTimeout(load, 6000);
    return () => { clearTimeout(soon); clearTimeout(later); };
  }, [hosted, reading, load]);

  const states = data?.items.map((c) => c.state).join();
  useEffect(() => { if (states) changed(); }, [states]);

  async function act(portal: string, fn: () => Promise<Connections | void>) {
    setBusy(portal); setError("");
    try { const r = await fn(); if (r) setData(r); }
    catch (e) { setError((e as Error).message); setFinishing(""); }
    finally { setBusy(""); }
  }

  async function connect(portal: string) {
    if (!hosted) return api.connectSite(portal);
    if (!ext || outdated || !me) {
      document.getElementById("get-extension")?.scrollIntoView({ block: "center", behavior: "smooth" });
      throw new Error("Add the browser extension first. The steps are below.");
    }
    setData(await api.connectSite(portal));
    await extension.connect(me, portal);
  }

  async function finish(portal: string) {
    setFinishing(portal);
    if (!hosted) return api.finishConnect(portal);
    const r = await extension.check(portal);
    if (!r.ok) throw new Error("The login tab is closed. Open the login page again.");
    // Still waiting by then means the site isn't logged in.
    setTimeout(() => setFinishing((f) => (f === portal ? "" : f)), 15000);
  }

  return (
    <div>
      {error && <p role="alert" className="alert mb-3">{error}</p>}
      {missing && <GetExtension outdated={outdated} />}
      {reading && (
        <p className="mb-4 rounded-lg bg-tint p-4" role="status">
          Reading {SITE[reading]} now. A browser window is open for this and closes by itself. Leave it open; you can keep working in your other windows.
        </p>
      )}

      <ul className="divide-y">
        {data?.items.map((c) => {
          const s = STATE[c.state];
          const off = busy === c.portal;
          return (
            <li key={c.portal} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0">
              <div className="min-w-0 flex-1 basis-56">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{SITE[c.portal]}</span>
                  <span className={`tag ${s.tone}`}>{s.label}</span>
                </div>
                {c.state === "connecting" ? (
                  <p className="mt-1 text-sm text-muted">
                    {finishing === c.portal ? "Checking your login…"
                      : hosted ? "Log in using the tab that opened. This changes to Connected by itself. If it doesn't, press I've logged in."
                      : "Log in using the window that opened, then come back and press I've logged in."}
                  </p>
                ) : c.note && (
                  <p className="mt-1 text-sm text-muted">
                    {c.note}{c.checked_at && ` Checked ${parseTime(c.checked_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {c.state === "connecting" ? (
                  <>
                    <button disabled={off || finishing === c.portal} className="btn btn-primary btn-sm"
                      onClick={() => act(c.portal, () => finish(c.portal))}>
                      I&apos;ve logged in
                    </button>
                    {hosted && (
                      <button disabled={off} className="btn btn-text btn-sm" onClick={() => act(c.portal, () => connect(c.portal))}>
                        Open the login page again
                      </button>
                    )}
                  </>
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
                        onClick={() => act(c.portal, () => connect(c.portal))}>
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
