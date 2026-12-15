"use client";
import { useCallback, useEffect, useState } from "react";
import { api, Application } from "./api";
import { changed, isWorking } from "./format";

// The user's applications, kept fresh while something is being prepared and for
// a minute after a form is opened (the browser reports back what it filled).
export function useApplications() {
  const [items, setItems] = useState<Application[] | null>(null);
  const [canOpen, setCanOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(0);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      const a = await api.applications();
      setItems(a.items); setCanOpen(a.can_open_browser); setError("");
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const working = !!items?.some((a) => isWorking(a.state));
  useEffect(() => {
    if (!working && !openedAt) return;
    const t = setInterval(() => {
      if (openedAt && Date.now() - openedAt > 60000) setOpenedAt(0);
      reload();
    }, 3000);
    return () => { clearInterval(t); changed(); };
  }, [working, openedAt, reload]);

  return { items, canOpen, error, reload, onOpened: () => setOpenedAt(Date.now()) };
}
