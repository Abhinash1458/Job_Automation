// Single-column pages: a title, then sections split by hairlines with the
// heading on the left and the content on the right.
export function Page({ title, sub, children }: { title: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="max-w-[960px] px-5 pb-16 pt-8 lg:px-12 lg:pt-9">
      <h1 className="text-[28px] font-bold leading-tight">{title}</h1>
      {sub && <p className="mt-1.5 text-muted">{sub}</p>}
      {children}
    </main>
  );
}

export function Section({ id, title, hint, children }: { id?: string; title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-8 grid scroll-mt-4 gap-x-10 gap-y-4 border-t pt-7 md:grid-cols-[220px_minmax(0,1fr)]">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
