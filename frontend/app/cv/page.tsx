"use client";
import { useEffect, useState } from "react";
import { api, CareerReport } from "@/lib/api";
import CvBar, { CvProfile } from "@/components/CvBar";
import { Page, Section } from "@/components/Page";

export default function CvPage() {
  const [profile, setProfile] = useState<CvProfile | undefined>(undefined);
  const [r, setR] = useState<CareerReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { api.getProfile().then(setProfile).catch(() => setProfile(null)); }, []);
  useEffect(() => {
    if (profile) api.getReport().then(setR).catch((e) => setError(e.message));
  }, [profile]);

  return (
    <Page title="My CV" sub="Every job is scored against this, and your applications use only what it says.">
      <Section title="File">{profile !== undefined && <CvBar profile={profile} onChange={setProfile} />}</Section>
      {error && <p role="alert" className="alert mt-6">{error}</p>}
      {profile && r && (
        <>
          <Section title="What it shows" hint={`${r.years_experience} years of experience`}>
            <Tags title="Skills" list={r.strengths} tone="tag-ok" />
            {r.target_roles.length > 0 && <div className="mt-5"><Tags title="Roles it suits" list={r.target_roles} tone="" /></div>}
          </Section>
          <Section title="Missing skills" hint="Named in your jobs, not found on your CV. Add only the ones you have.">
            {r.focus_areas.length > 0 ? <Tags list={r.focus_areas} tone="tag-line" /> : <p className="text-muted">Nothing found yet. This fills in as you find jobs.</p>}
          </Section>
          <Section title="Readiness" hint={r.readiness_label.replace(" — ", ": ")}>
            <div className="grid gap-x-7 gap-y-5 sm:grid-cols-[auto_1fr]">
              <p className="text-[56px] font-bold leading-[.95] tracking-[-.05em] text-brand tabular-nums">{r.readiness}<span className="sr-only"> out of 100</span></p>
              <dl className="space-y-3">
                {r.skill_bars.map((b) => (
                  <div key={b.label} className="grid grid-cols-[9.5rem_1fr_2rem] items-center gap-3">
                    <dt>{b.label}</dt>
                    <dd className="contents">
                      <span className="h-1.5 overflow-hidden rounded-full bg-side"><span className="block h-full rounded-full bg-brand" style={{ width: `${b.value}%` }} /></span>
                      <span className="text-right font-semibold tabular-nums">{b.value}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </Section>
          {r.matches_analyzed > 0 && (
            <Section title="Your jobs so far">
              <p>
                {r.matches_analyzed} job{r.matches_analyzed > 1 ? "s" : ""} scored, {r.avg_score}% on average, {r.strong_matches || "none"} at 85% or more.
              </p>
              {r.top_companies.length > 0 && <p className="mt-1 text-muted">Most often from {r.top_companies.join(", ")}.</p>}
            </Section>
          )}
        </>
      )}
    </Page>
  );
}

function Tags({ title, list, tone }: { title?: string; list: string[]; tone: string }) {
  return (
    <div>
      {title && <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>}
      <ul className="flex flex-wrap gap-1.5">{list.map((s) => <li key={s} className={`tag ${tone}`}>{s}</li>)}</ul>
    </div>
  );
}
