// Reads the job cards on the open page. Used by the extension and by src/scrapers/portals.py.
// It must not use anything outside the function: it is copied into the page.
function extractJobs(cfg) {
  const txt = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");
  const first = (root, sels) => {
    for (const s of sels || []) {
      try {
        for (const el of root.querySelectorAll(s)) {
          const t = el.getAttribute && el.getAttribute("title") && s.includes("[title]")
                    ? el.getAttribute("title") : txt(el);
          if (t) return t;
        }
      } catch (e) {}
    }
    return "";
  };
  // Talent500's cards have no links, but the page's own list has the full jobs.
  if (cfg.react_prop) {
    const card = document.querySelector(cfg.card);
    const key = card && Object.keys(card).find((k) => k.startsWith("__reactFiber"));
    for (let f = key && card[key]; f; f = f.return) {
      const list = f.memoizedProps && f.memoizedProps[cfg.react_prop];
      if (!Array.isArray(list)) continue;
      return {mode: "data", jobs: list.map((j) => ({
        title: j.title || "", company: (j.company && j.company.name) || "", location: j.location || "",
        posted: j.posted_on || "", jobid: "",
        href: `https://talent500.com/jobs/${(j.company && j.company.slug) || "company"}/${j.slug}/`,
        text: [j.title, `${j.min_experience_years}-${j.max_experience_years} years`, j.employment_type, j.job_category,
               ...(j.primary_skills || []), ...(j.secondary_skills || [])].filter(Boolean).join(", ").slice(0, 700),
      }))};
    }
    return {mode: "data", jobs: []};
  }
  const linkRe = new RegExp(cfg.link_re, "i");
  const out = [];
  let cards = [];
  try { cards = Array.from(document.querySelectorAll(cfg.card)); } catch (e) {}
  for (const c of cards) {
    let a = null;
    try { a = c.querySelector(cfg.link); } catch (e) {}
    if (!a) a = Array.from(c.querySelectorAll("a[href]")).find(x => linkRe.test(x.href)) || null;
    const jobid = c.getAttribute("data-occludable-job-id") || c.getAttribute("data-job-id")
               || (a && a.getAttribute("data-jk")) || "";
    out.push({
      title: first(c, cfg.title), company: first(c, cfg.company),
      location: first(c, cfg.location), posted: first(c, cfg.posted),
      href: a ? a.href : "", jobid, text: txt(c).slice(0, 700),
    });
  }
  if (out.length) return {mode: "cards", jobs: out};
  // Fallback: bare job links (title only; company may be missing).
  const seen = new Set();
  for (const a of document.querySelectorAll("a[href]")) {
    if (!linkRe.test(a.href) || seen.has(a.href)) continue;
    seen.add(a.href);
    const card = a.closest("li, article, div[class*='card'], div[class*='tuple']") || a;
    out.push({title: txt(a), company: "", location: "", posted: "", href: a.href,
              jobid: "", text: txt(card).slice(0, 700)});
  }
  return {mode: "links", jobs: out};
}
