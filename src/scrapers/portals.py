"""Logged-in job-portal scraper: Naukri, LinkedIn, Indeed, Foundit, Instahyre.

How it works
------------
* YOU sign in once:  python -m src.main portals-login
  A real (visible) browser opens one tab per portal. Log in normally — OTP,
  CAPTCHA, Google SSO, whatever the site asks. Your password is typed straight
  into the site; it is never stored by this project or seen by anyone else.
  The browser keeps the session cookies in data/.browser_portals (git-ignored).
  In the web app each user does the same with Connect on the Daily run page,
  and has their own separate folder per portal.
* Daily runs reuse that saved session (python -m src.main daily --portals, or
  PORTALS_ENABLED=true in .env). It is READ-ONLY: it opens search / recommended
  pages, reads the job cards and closes. It never applies, messages or edits
  your profile.
* It is deliberately slow (a few seconds between pages, a capped number of
  searches) to stay light on the sites. Portals' terms forbid automated access,
  so keep the volume low. If a site shows a bot check we stop there for the day;
  we never try to solve or avoid it.

Runs only on your own PC (needs the saved login + a visible browser) — it is
skipped automatically in GitHub Actions.

Returns the normalized job shape used everywhere else:
    {title, company, location, url, description, posted, source}
"""
from __future__ import annotations

import os
import random
import re
import time
from collections.abc import Callable
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit, parse_qs

from .. import config
from .company_scraper import _keep

PROFILE_DIR = config.DATA_DIR / ".browser_portals"
DEBUG_DIR = config.DATA_DIR / "logs"

ALL_PORTALS = ("naukri", "linkedin", "indeed", "foundit", "instahyre")

LOGIN_URLS = {
    "naukri": "https://www.naukri.com/nlogin/login",
    "linkedin": "https://www.linkedin.com/login",
    "indeed": "https://secure.indeed.com/auth?hl=en_IN",
    "foundit": "https://www.foundit.in/rio/login",
    "instahyre": "https://www.instahyre.com/login/",
}

# Signs that the saved session is gone and the site bounced us to a login wall.
_LOGGED_OUT = re.compile(r"/(n?login|signin|sign-in|authwall|auth\b|checkpoint|uas/login)", re.I)
# Bot-check interstitials (Cloudflare / Akamai). We never try to solve these —
# we wait a little in case it clears, else skip the page.
_CHALLENGE_TITLES = ("just a moment", "access denied", "attention required", "security check")


# --------------------------------------------------------------------------
# Per-portal card selectors. Each field is a list of CSS selectors tried in
# order (first non-empty text wins). Several alternatives per field because
# these sites change markup often and logged-in vs guest pages differ.
# `link_re` is the fallback: if no cards match, any <a> whose href matches it
# is treated as a job link.
# --------------------------------------------------------------------------
SITES: dict[str, dict] = {
    "naukri": {
        "card": "div.srp-jobtuple-wrapper, div.cust-job-tuple, article.jobTuple, div.jobTuple",
        "title": ["a.title", "p.title", ".row1 a", "a[title]"],
        "company": ["a.comp-name", ".comp-name", "a.subTitle", ".companyInfo a", "span.comp-name"],
        "location": ["span.locWdth", ".loc-wrap .locWdth", "li.location span", ".location span", ".loc"],
        "posted": ["span.job-post-day", ".job-post-day", "span.fleft.postedDate", ".type br + span"],
        "link": "a.title, a[href*='job-listings']",
        "link_re": r"naukri\.com/job-listings-",
    },
    "linkedin": {
        # logged-in search list | logged-in recommended | guest search
        "card": "li[data-occludable-job-id], div.job-card-container, div.base-card",
        "title": ["a.job-card-list__title--link strong", "a.job-card-list__title--link",
                  ".job-card-list__title", ".artdeco-entity-lockup__title",
                  "h3.base-search-card__title"],
        "company": [".artdeco-entity-lockup__subtitle", ".job-card-container__primary-description",
                    ".job-card-container__company-name", "h4.base-search-card__subtitle"],
        "location": [".job-card-container__metadata-wrapper li", ".artdeco-entity-lockup__caption",
                     ".job-card-container__metadata-item", "span.job-search-card__location"],
        "posted": ["time", ".job-card-container__listed-time", ".job-search-card__listdate"],
        "link": "a.job-card-list__title--link, a.job-card-container__link, a.base-card__full-link",
        "link_re": r"linkedin\.com/jobs/view/",
    },
    "indeed": {
        "card": "div.job_seen_beacon, div.cardOutline, td.resultContent",
        "title": ["h2.jobTitle span[title]", "h2.jobTitle a span", "h2.jobTitle", "a.jcs-JobTitle"],
        "company": ["[data-testid='company-name']", "span.companyName", ".company_location .css-1x7z1ps"],
        "location": ["[data-testid='text-location']", "div.companyLocation"],
        "posted": ["[data-testid='myJobsStateDate']", "span.date"],
        "link": "h2.jobTitle a, a.jcs-JobTitle, a[data-jk]",
        "link_re": r"indeed\.com/(viewjob|rc/clk|pagead/clk)",
    },
    "foundit": {
        "card": "div.srpResultCardContainer, div.cardContainer, div.jobTuple, div[class*='srpResultCard']",
        "title": ["div.jobTitle", ".jobTitle", "h3", "a.jobTitle"],
        "company": ["div.companyName p", "div.companyName", ".companyName", "span.company-name"],
        "location": ["div.details.location", ".location", "span.loc"],
        "posted": ["div.jobAddedTime p.timeText", ".jobAddedTime", "span.posted"],
        "link": "a[href*='/job/']",
        "link_re": r"foundit\.in/job/",
    },
    "instahyre": {
        "card": "div.employer-block",
        # Instahyre shows "Company - Job title" in one heading; split below.
        "title": ["h2.company-name", ".employer-job-name"],
        "company": [],
        "location": ["span.chip-location", ".employer-locations", ".location"],
        "posted": [],
        "link": "a[href*='/job-']",
        "link_re": r"instahyre\.com/job-\d+",
    },
}

# Browser-side extraction. Returns [{title, company, location, posted, href, text, jobid}].
_EXTRACT_JS = r"""
(cfg) => {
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
"""


# ------------------------------ helpers -----------------------------------

def _enabled_portals() -> list[str]:
    raw = os.getenv("PORTALS", ",".join(ALL_PORTALS))
    wanted = [p.strip().lower() for p in raw.split(",") if p.strip()]
    return [p for p in wanted if p in ALL_PORTALS]


def _portal_keywords() -> list[str]:
    """Searches per portal x city. Kept short on purpose (each = one page load)."""
    raw = os.getenv("PORTAL_KEYWORDS", "AI Engineer, Generative AI, Machine Learning Engineer, LLM")
    return [k.strip() for k in raw.split(",") if k.strip()]


def _city_names(city: str) -> tuple[str, str]:
    """(display name for LinkedIn/Indeed/Foundit, slug for Naukri)."""
    low = city.strip().lower()
    if low in ("bangalore", "bengaluru", "bangaluru"):
        return "Bengaluru", "bangalore"
    return city.strip().title(), re.sub(r"[^a-z0-9]+", "-", low).strip("-")


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def search_urls(portal: str, keywords: list[str], cities: list[str]) -> list[str]:
    """Every page we'll visit for one portal: recommended feed first, then searches."""
    urls: list[str] = []
    if portal == "naukri":
        urls.append("https://www.naukri.com/mnjuser/recommendedjobs")
    elif portal == "linkedin":
        urls.append("https://www.linkedin.com/jobs/collections/recommended/")
    elif portal == "instahyre":
        # Instahyre's own resume-matched feed; its keyword search is not usable.
        return ["https://www.instahyre.com/candidate/opportunities/?matching=true"]

    for city in cities:
        name, cslug = _city_names(city)
        for kw in keywords:
            q = quote(kw)
            if portal == "naukri":
                urls.append(f"https://www.naukri.com/{_slug(kw)}-jobs-in-{cslug}?experience=3&jobAge=15")
            elif portal == "linkedin":
                urls.append("https://www.linkedin.com/jobs/search/?keywords="
                            f"{q}&location={quote(name + ', India')}&f_TPR=r1209600")
            elif portal == "indeed":
                urls.append(f"https://in.indeed.com/jobs?q={q}&l={quote(name)}&fromage=14")
            elif portal == "foundit":
                urls.append(f"https://www.foundit.in/srp/results?query={q}&locations={quote(name)}")
    return urls


def _canonical(portal: str, href: str, jobid: str) -> str:
    """Stable URL per job (tracking params removed) so dedupe/seen tracking works."""
    if portal == "linkedin":
        m = re.search(r"/jobs/view/(?:[^/?]*-)?(\d{6,})", href or "")
        jid = jobid or (m.group(1) if m else "")
        return f"https://www.linkedin.com/jobs/view/{jid}/" if jid else ""
    if portal == "indeed":
        jk = jobid or (parse_qs(urlsplit(href).query).get("jk") or [""])[0]
        return f"https://in.indeed.com/viewjob?jk={jk}" if jk else href
    if not href:
        return ""
    p = urlsplit(href)
    return urlunsplit((p.scheme, p.netloc, p.path, "", ""))


def _normalize(portal: str, raw: dict) -> dict | None:
    title, company = raw.get("title", "").strip(), raw.get("company", "").strip()
    if portal == "instahyre" and " - " in title and not company:
        company, title = (s.strip() for s in title.split(" - ", 1))
    # LinkedIn sometimes duplicates the title ("AI Engineer AI Engineer") or appends "with verification".
    title = re.sub(r"\s+with verification$", "", title, flags=re.I)
    half = len(title) // 2
    if len(title) > 3 and title[:half].strip() == title[half:].strip():
        title = title[:half].strip()
    url = _canonical(portal, raw.get("href", ""), raw.get("jobid", ""))
    if not (title and url):
        return None
    return {
        "title": title, "company": company, "location": raw.get("location", "").strip(),
        "url": url, "description": raw.get("text", ""), "posted": raw.get("posted", "").strip(),
        "source": portal,
    }


def _pause(lo: float = 4.0, hi: float = 9.0) -> None:
    time.sleep(random.uniform(lo, hi))


def _scroll(page, steps: int = 6) -> None:
    """Scroll the page AND any inner scrolling list (LinkedIn's left pane) to load lazy cards."""
    for _ in range(steps):
        try:
            page.evaluate("""() => {
                window.scrollBy(0, 900);
                for (const el of document.querySelectorAll('.jobs-search-results-list, .scaffold-layout__list, [class*="results-list"]')) {
                    el.scrollTop += 900;
                }
            }""")
        except Exception:  # noqa: BLE001
            pass
        time.sleep(random.uniform(0.7, 1.6))


def _blocked(page) -> bool:
    try:
        return any(t in (page.title() or "").lower() for t in _CHALLENGE_TITLES)
    except Exception:  # noqa: BLE001
        return False


def open_context(pw, profile_dir: Path):
    """Persistent, visible browser. Prefers your installed Google Chrome; falls
    back to Playwright's Chromium."""
    profile_dir.mkdir(parents=True, exist_ok=True)
    kwargs = dict(headless=False, locale="en-IN", viewport={"width": 1366, "height": 900})
    try:
        return pw.chromium.launch_persistent_context(str(profile_dir), channel="chrome", **kwargs)
    except Exception:  # noqa: BLE001 - Chrome not installed
        return pw.chromium.launch_persistent_context(str(profile_dir), **kwargs)


def _in_ci() -> bool:
    return os.getenv("GITHUB_ACTIONS") == "true" or os.getenv("CI") == "true"


def page_state(page) -> str:
    """ok | blocked | login, judged from the page that's open now."""
    if _blocked(page):
        return "blocked"
    if _LOGGED_OUT.search(page.url):
        return "login"
    try:
        if page.locator("input[type=password]:visible").count():
            return "login"
    except Exception:  # noqa: BLE001 - page is navigating
        pass
    return "ok"


def check_login(page, portal: str) -> str:
    """Open a page we'll really read later and see whether the session holds."""
    page.goto(search_urls(portal, ["AI Engineer"], ["Bangalore"])[0],
              wait_until="domcontentloaded", timeout=45000)
    page.wait_for_timeout(4000)
    return page_state(page)


# ------------------------------ public API --------------------------------

def login(portals: list[str] | None = None) -> None:
    """CLI: open each portal's login page in turn; YOU sign in by hand."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        for portal in portals or _enabled_portals():
            ctx = open_context(pw, PROFILE_DIR / portal)
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            try:
                page.goto(LOGIN_URLS[portal], wait_until="domcontentloaded", timeout=45000)
                input(f"{portal}: log in in the browser window, then press Enter here ... ")
                state = check_login(page, portal)
                print({"ok": f"  {portal}: connected", "login": f"  {portal}: not logged in yet",
                       "blocked": f"  {portal}: the site is showing a bot check"}[state])
            except Exception as exc:  # noqa: BLE001
                print(f"  {portal}: {exc.__class__.__name__}, skipped")
            finally:
                try:
                    ctx.close()
                except Exception:  # noqa: BLE001 - window already closed
                    pass
    print("Test with: python -m src.main portals")


def _scrape_one(page, portal: str, urls: list[str], keywords: list[str],
                filter_jobs: bool) -> tuple[list[dict], str, str]:
    """Read every page of one portal. Returns (jobs, state, note for the user)."""
    jobs: list[dict] = []
    seen: set[str] = set()
    failed = empty = 0
    for url in urls:
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=45000)
        except Exception as exc:  # noqa: BLE001
            print(f"      {portal}: page failed ({exc.__class__.__name__}) {url}")
            failed += 1
            _pause(2, 4)
            continue
        _pause(3, 6)
        if _blocked(page):  # some checks clear on their own after a moment
            time.sleep(12)
        state = page_state(page)
        if state == "blocked":
            return jobs, "blocked", "The site asked to prove you're human, so we stopped there."
        if state == "login":
            return jobs, "login", "Your login has expired. Connect again."
        _scroll(page)
        try:
            result = page.evaluate(_EXTRACT_JS, SITES[portal])
        except Exception as exc:  # noqa: BLE001
            print(f"      {portal}: could not read page ({exc.__class__.__name__})")
            failed += 1
            continue
        if not result["jobs"]:
            empty += 1
            DEBUG_DIR.mkdir(parents=True, exist_ok=True)
            snap = DEBUG_DIR / f"portal_{portal}.html"
            snap.write_text(page.content(), encoding="utf-8")
            print(f"      {portal}: 0 jobs on {url}; page saved to {snap}")
        for raw in result["jobs"]:
            job = _normalize(portal, raw)
            if not job or job["url"] in seen:
                continue
            seen.add(job["url"])
            if not filter_jobs or _keep(job["title"], job["location"], keywords):
                jobs.append(job)
        _pause()
    print(f"      {portal}: {len(seen)} read, {len(jobs)} kept (city/keyword/seniority)")
    if failed == len(urls):
        return jobs, "error", "The site couldn't be opened."
    if not seen:
        return jobs, "error", "No jobs could be read. The site's layout may have changed."
    return jobs, "ok", f"Read {len(seen)} jobs, {len(jobs)} fit your roles and cities."


def scrape(keywords: list[str] | None = None, cities: list[str] | None = None,
           portals: list[str] | None = None, filter_jobs: bool = True,
           profile_root: Path | None = None, search_for: list[str] | None = None,
           on_result: Callable[[str, str, str, int], None] | None = None) -> list[dict]:
    """Read job cards from each logged-in portal. Never raises: a broken portal
    is reported and skipped so the rest of the run still works.

    `profile_root` holds one browser profile per portal (defaults to the CLI's).
    `on_result(portal, state, note, kept)` fires after each; state is
    ok | login | blocked | error.
    """
    if _in_ci():
        print("      portals: skipped (needs your local logged-in browser, not CI)")
        return []
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("      portals: playwright not installed (pip install playwright)")
        return []

    root = profile_root or PROFILE_DIR
    keywords = keywords or config.JOB_KEYWORDS
    cities = cities or config.JOB_LOCATIONS
    jobs: list[dict] = []
    with sync_playwright() as pw:
        for portal in portals or _enabled_portals():
            if not (root / portal).exists():
                print(f"      {portal}: not connected, skipped")
                continue
            found: list[dict] = []
            ctx = None
            try:
                ctx = open_context(pw, root / portal)
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                urls = search_urls(portal, search_for or _portal_keywords(), cities)
                found, state, note = _scrape_one(page, portal, urls, keywords, filter_jobs)
            except Exception as exc:  # noqa: BLE001
                print(f"      {portal}: {exc.__class__.__name__}: {exc}")
                state, note = "error", "The browser window was closed or couldn't start."
            finally:
                if ctx is not None:
                    try:
                        ctx.close()
                    except Exception:  # noqa: BLE001
                        pass
            jobs += found
            if on_result:
                on_result(portal, state, note, len(found))
    return jobs
