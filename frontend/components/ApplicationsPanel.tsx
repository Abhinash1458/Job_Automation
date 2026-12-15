"use client";
import { useState } from "react";
import Link from "next/link";
import { Application } from "@/lib/api";
import { cityOf, STATE_LABEL, STATE_TONE } from "@/lib/format";
import ApplicationActions from "./ApplicationActions";

const TABS: { key: string; label: string; states: string[] }[] = [
  { key: "all", label: "All", states: [] },
  { key: "needs", label: "Needs you", states: ["ready", "opened"] },
  { key: "progress", label: "In progress", states: ["queued", "preparing"] },
  { key: "submitted", label: "Submitted", states: ["submitted"] },
  { key: "failed", label: "Failed", states: ["failed"] },
  { key: "skipped", label: "Skipped", states: ["skipped"] },
];

export default function ApplicationsPanel({ items, canOpen, onChanged, onOpened }: {
  items: Application[];
  canOpen: boolean;
  onChanged: () => Promise<void> | void;
  onOpened: () => void;
}) {
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");

  const states = TABS.find((t) => t.key === tab)!.states;
  const needle = q.trim().toLowerCase();
  const shown = items.filter((a) =>
    (tab === "all" || states.includes(a.state)) &&
    (!needle || `${a.company} ${a.title}`.toLowerCase().includes(needle)));

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b pb-3">
        <div className="flex flex-wrap gap-x-5" role="group" aria-label="Show">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)} aria-pressed={tab === t.key} className="tab">
              {t.label} <span className="tabular-nums">{t.key === "all" ? items.length : items.filter((a) => t.states.includes(a.state)).length}</span>
            </button>
          ))}
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company or job title"
          aria-label="Search applications" className="input input-sm md:!w-56" />
      </div>

      {shown.length === 0 ? (
        <p className="py-10 text-muted">
          {items.length === 0 ? <>No applications yet. Open a job in <Link href="/jobs" className="link">Jobs</Link> and press Prepare application.</> : "Nothing here."}
        </p>
      ) : (
        <ul id="applications">
          {shown.map((a) => (
            <ApplicationRow key={a.id} a={a} canOpen={canOpen} onChanged={onChanged} onOpened={onOpened} />
          ))}
        </ul>
      )}
    </>
  );
}

export function ApplicationRow({ a, canOpen, onChanged, onOpened }: {
  a: Application;
  canOpen: boolean;
  onChanged: () => Promise<void> | void;
  onOpened: () => void;
}) {
  return (
    <li className="grid gap-x-8 gap-y-3 border-b py-4 md:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Link href={`/jobs?job=${a.match_id}`} className="font-semibold hover:text-brand">{a.title}</Link>
          <span className={`tag ${STATE_TONE[a.state] || ""}`}>{STATE_LABEL[a.state]}</span>
        </p>
        <p className="mt-0.5 text-sm text-muted">
          {[a.company, cityOf(a.location), `${a.score}% match`, a.auto && "prepared automatically"].filter(Boolean).join(" · ")}
        </p>
        {a.note && <p className={`mt-1.5 max-w-[65ch] text-sm ${a.state === "failed" ? "text-danger" : "text-muted"}`}>{a.note}</p>}
      </div>
      <ApplicationActions app={a} canOpen={canOpen} onChanged={onChanged} onOpened={onOpened} />
    </li>
  );
}
