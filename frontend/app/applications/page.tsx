"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, Usage } from "@/lib/api";
import { needsYou } from "@/lib/format";
import { useApplications } from "@/lib/useApplications";
import ApplicationsPanel from "@/components/ApplicationsPanel";
import { Page } from "@/components/Page";

export default function ApplicationsPage() {
  const { items, canOpen, error, reload, onOpened } = useApplications();
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => { api.billingMe().then((b) => setUsage(b.usage)).catch(() => {}); }, [items?.length]);

  const waiting = (items || []).filter((a) => needsYou(a.state)).length;
  const left = usage && usage.tailors_limit >= 0 ? Math.max(0, usage.tailors_limit - usage.tailors_used) : null;

  return (
    <Page title={waiting ? `${waiting} application${waiting > 1 ? "s" : ""} ready for you to submit` : "Applications"}
      sub={left !== null && <>You can prepare {left} more today on the {usage!.plan_name} plan. <Link href="/pricing" className="link">See plans</Link></>}>
      {error && <p role="alert" className="alert mt-5">{error}</p>}
      {items && <ApplicationsPanel items={items} canOpen={canOpen} onChanged={reload} onOpened={onOpened} />}
    </Page>
  );
}
