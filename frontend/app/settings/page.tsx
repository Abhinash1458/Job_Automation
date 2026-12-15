"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, BillingMe } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import ApplySettingsForm from "@/components/ApplySettingsForm";
import { Page, Section } from "@/components/Page";

const used = (n: number, cap: number) => (cap < 0 ? `${n} used, no limit` : `${n} of ${cap} used`);

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const [billing, setBilling] = useState<BillingMe | null>(null);
  useEffect(() => { api.billingMe().then(setBilling).catch(() => {}); }, []);
  const u = billing?.usage;

  return (
    <Page title="Settings">
      <Section title="Details for application forms" hint="Filled in for you along with your name, email and CV.">
        <ApplySettingsForm section="details" />
      </Section>
      {u && (
        <Section title="Plan" hint={u.plan_name}>
          <dl className="grid max-w-sm grid-cols-[1fr_auto] gap-y-1.5">
            <dt>Searches today</dt><dd className="text-right tabular-nums text-muted">{used(u.runs_used, u.runs_limit)}</dd>
            <dt>Applications prepared today</dt><dd className="text-right tabular-nums text-muted">{used(u.tailors_used, u.tailors_limit)}</dd>
          </dl>
          <Link href="/pricing" className="btn btn-quiet btn-sm mt-4">See plans</Link>
        </Section>
      )}
      <Section title="Account" hint={user?.full_name}>
        <p className="mb-4 break-words">{user?.email}</p>
        <button onClick={logout} className="btn btn-quiet btn-sm">Log out</button>
      </Section>
    </Page>
  );
}
