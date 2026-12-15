// Talks to the JobHunt browser extension (extension/ in this repo), which opens
// job sites in the user's own browser when the app is hosted.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

// Raise together with extension/manifest.json when an old copy stops working.
const NEEDS = "1.0.0";

export type Extension = { version: string; user: number | null; reading: string | null; waiting: string[] };
type Reply = { ok?: boolean; error?: string } & Partial<Extension>;

let count = 0;

/** The extension's answer, or null if it isn't installed in this browser. */
function ask(body: object, wait = 1500): Promise<Reply | null> {
  return new Promise((resolve) => {
    const id = `${Date.now()}-${++count}`;
    const done = (r: Reply | null) => { clearTimeout(timer); window.removeEventListener("message", on); resolve(r); };
    const on = (e: MessageEvent) => {
      if (e.source === window && e.data?.from === "jobhunt-extension" && e.data.id === id) done(e.data.reply ?? null);
    };
    const timer = setTimeout(() => done(null), wait);
    window.addEventListener("message", on);
    window.postMessage({ to: "jobhunt-extension", id, body }, window.location.origin);
  });
}

async function command(body: object) {
  // The server may be waking up, so this can take a while.
  const r = await ask(body, 120000);
  if (!r) throw new Error("The extension didn't answer. Reload this page and try again.");
  if (r.error) throw new Error("The extension couldn't reach the app. Try again in a minute.");
  return r;
}

/** Tells the extension which account it works for, with a key that opens nothing else. */
const withKey = async (user: number, body: object) => command({ ...body, user, ...(await api.extensionToken()) });

export const extension = {
  connect: (user: number, portal: string) => withKey(user, { type: "connect", portal }),
  check: (portal: string) => command({ type: "check", portal }),
  async read(user: number) {
    if (await ask({ type: "hello" })) await withKey(user, { type: "read" });
  },
  /** Passes on a changed time, but only to a browser already set up for this user. */
  async refresh(user: number) {
    const e = await ask({ type: "hello" });
    if (e?.user === user) await withKey(user, { type: "refresh" });
  },
};

/** undefined while looking, null if it isn't in this browser. */
export function useExtension(on: boolean) {
  const [state, setState] = useState<Extension | null | undefined>(undefined);
  const misses = useRef(0);
  const look = useCallback(async () => {
    const e = (await ask({ type: "hello" })) as Extension | null;
    misses.current = e ? 0 : misses.current + 1;
    if (e || misses.current > 1) setState(e); // one miss can be a worker starting up
  }, []);
  useEffect(() => {
    if (!on) return;
    look();
    const t = setInterval(look, 3000);
    return () => clearInterval(t);
  }, [on, look]);
  return { extension: state, outdated: !!state && older(state.version, NEEDS) };
}

function older(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}
