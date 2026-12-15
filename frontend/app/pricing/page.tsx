"use client";
import { useEffect, useState } from "react";
import { api, BillingMe, Plan } from "@/lib/api";
import { Page } from "@/components/Page";

export default function PricingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [billing, setBilling] = useState<BillingMe | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.plans().then(setPlans).catch((e) => setError(e.message));
    api.billingMe().then(setBilling).catch(() => {});
  }, []);

  async function upgrade(code: string) {
    setBusy(code); setError(""); setMsg("");
    try {
      const order = await api.checkout(code);
      if (order.is_mock) {
        const updated: BillingMe = await api.confirm(order.order_id);
        setBilling(updated);
        setMsg(`You're on ${updated.plan_name} now. No payment was taken, because payments aren't set up in this copy of the app.`);
      } else {
        setMsg("Razorpay checkout would open here (live keys configured).");
      }
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  return (
    <Page title="Plans" sub={billing && `You're on ${billing.plan_name}.`}>
      {msg && <p role="status" className="mt-5 rounded-lg bg-tint px-4 py-3">{msg}</p>}
      {error && <p role="alert" className="alert mt-5">{error}</p>}
      <div className="mt-7 grid border-y max-md:divide-y md:grid-cols-2 md:divide-x">
        {plans.map((p) => (
          <section key={p.code} className="flex flex-col py-7 md:px-8 md:first:pl-0">
            <h2 className="text-base font-semibold">{p.name}</h2>
            <p className="mt-1"><span className="text-4xl font-bold tracking-tight tabular-nums">₹{p.price_inr}</span> <span className="text-muted">a month</span></p>
            <ul className="mb-7 mt-5 list-disc space-y-1.5 pl-5 marker:text-brand">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
            <div className="mt-auto">
              {p.code === (billing?.plan || "free") ? <span className="tag tag-ok">Your plan</span> : p.price_inr > 0 && (
                <button onClick={() => upgrade(p.code)} disabled={busy === p.code} className="btn btn-primary">
                  {busy === p.code ? "Switching…" : `Switch to ${p.name}`}
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
    </Page>
  );
}
