// Two jobs: notice when the user has logged in to a job site, and once a day
// read the pages the server lists, in one window that closes itself.
// It never sees passwords, never clicks anything, and stops at security checks.
importScripts("extract.js");

const APPS = chrome.runtime.getManifest().content_scripts[0].matches.map((m) => new URL(m.replace("*", "")).origin);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const between = (lo, hi) => sleep(lo + Math.random() * (hi - lo));
const load = async (key) => (await chrome.storage.local.get(key))[key];
const save = (values) => chrome.storage.local.set(values);

// ---------- JobHunt server ----------

async function call(path, body) {
  const account = await load("account");
  if (!account) throw new Error("no account");
  let failure;
  // The free server may be asleep and take a minute to answer.
  for (let i = 0; i < 6; i++) {
    let res;
    try {
      res = await fetch(`${account.api}/extension${path}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${account.token}`, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
    } catch (e) {
      failure = e;
    }
    if (res?.ok) return res.status === 204 ? null : res.json();
    if (res?.status === 401) {
      await chrome.storage.local.remove(["account", "nextAt"]);
      throw new Error("signed out");
    }
    if (res) failure = new Error(`server answered ${res.status}`);
    if (res && res.status < 500) break;
    await sleep(4000);
  }
  throw failure;
}

async function rememberNext(plan, justRead) {
  const now = Date.now();
  const known = await load("nextAt");
  if (!justRead && known && known <= now) return; // today's reading is still owed
  let next = plan.next_at ? Date.parse(plan.next_at) : null;
  if (justRead && next && next <= now) next += 24 * 3600 * 1000;
  await save({ nextAt: next });
}

// ---------- What is open in a tab ----------

// ok | login | blocked | away (another site, such as Google sign-in) | failed | gone
async function pageState(tabId, site, rules) {
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return "gone"; }
  if (!tab.url) return "away";
  const { hostname, pathname, protocol } = new URL(tab.url);
  if (protocol !== "https:") return "failed";
  if (hostname !== site.domain && !hostname.endsWith(`.${site.domain}`)) return "away";
  if (rules.challenges.some((t) => (tab.title || "").toLowerCase().includes(t))) return "blocked";
  if (new RegExp(rules.logged_out, "i").test(pathname)) return "login";
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => [...document.querySelectorAll("input[type=password]")].some((i) => i.checkVisibility()),
    });
    return result ? "login" : "ok";
  } catch {
    return "failed"; // the browser's own error page
  }
}

// ---------- Connect: wait until the user has logged in ----------

// Several login tabs can be open, so changes to the list take turns.
let turn = Promise.resolve();
function pending(change) {
  turn = turn.then(async () => {
    const all = (await load("pending")) || {};
    const result = change(all);
    await save({ pending: all });
    return result;
  });
  return turn;
}

async function connect(portal, appTab) {
  const plan = await call("/plan");
  const site = plan.sites.find((s) => s.portal === portal);
  const old = await pending((all) => {
    const ids = Object.keys(all).filter((id) => all[id].site.portal === portal);
    ids.forEach((id) => delete all[id]);
    return ids;
  });
  for (const id of old) await chrome.tabs.remove(Number(id)).catch(() => {});
  const tab = await chrome.tabs.create({ url: site.login_url });
  const rules = { logged_out: plan.logged_out, challenges: plan.challenges };
  await pending((all) => { all[tab.id] = { site, rules, appTab, step: "login" }; });
  lookSoon(tab.id);
  await rememberNext(plan);
}

const timers = {};
function lookSoon(tabId) {
  clearTimeout(timers[tabId]);
  timers[tabId] = setTimeout(() => look(tabId).catch(() => {}), 2500); // let redirects settle
}

async function look(tabId, asked = false) {
  const p = ((await load("pending")) || {})[tabId];
  if (!p) return;
  const state = await pageState(tabId, p.site, p.rules);
  if (p.step === "login" && (state === "ok" || (asked && state !== "gone"))) {
    // Logged in, it seems. Open a page we'll really read and see if that holds.
    await pending((all) => { if (all[tabId]) all[tabId].step = "check"; });
    await chrome.tabs.update(tabId, { url: p.site.check_url });
  } else if (p.step === "check" && state === "login") {
    await pending((all) => { if (all[tabId]) all[tabId].step = "login"; });
  } else if (p.step === "check" && state === "ok") {
    await pending((all) => { delete all[tabId]; });
    await call("/state", { portal: p.site.portal, report: "connected" });
    await chrome.tabs.remove(tabId).catch(() => {});
    if (p.appTab) await chrome.tabs.update(p.appTab, { active: true }).catch(() => {});
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if ((change.status === "complete" || change.url || change.title) && ((await load("pending")) || {})[tabId]) lookSoon(tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const p = await pending((all) => { const was = all[tabId]; delete all[tabId]; return was; });
  if (p) await call("/state", { portal: p.site.portal, report: "cancelled" }).catch(() => {});
});

// ---------- Reading the connected sites ----------

let reading = false;
let starting = null;
const startReading = () => (starting ||= begin().finally(() => { starting = null; }));

async function begin() {
  if (await load("sync")) return run();
  const plan = await call("/plan");
  const sites = plan.sites.filter((s) => s.urls.length);
  if (!sites.length) return rememberNext(plan, true);
  // A normal window that stays behind: pages in hidden tabs don't load their lists.
  const win = await chrome.windows.create({ url: "about:blank", focused: false, width: 1280, height: 900 });
  await save({ sync: {
    windowId: win.id, tabId: win.tabs[0].id, sites, rules: { logged_out: plan.logged_out, challenges: plan.challenges },
    site: 0, page: 0, opened: 0, cards: [],
  } });
  return run();
}

// Progress is saved after every page, so if the browser stops this worker the
// next tick carries on from there.
async function run() {
  if (reading) return;
  reading = true;
  try {
    for (let sync; (sync = await load("sync"));) {
      if (sync.site < sync.sites.length) await readPage(sync);
      else await finish(sync);
    }
  } finally {
    reading = false;
  }
}

async function finish(sync) {
  await chrome.storage.local.remove("sync");
  await chrome.windows.remove(sync.windowId).catch(() => {});
  await save({ nextAt: Date.now() + 20 * 3600 * 1000 }); // even if the server can't be reached now
  await rememberNext(await call("/plan"), true);
}

async function readPage(sync) {
  const site = sync.sites[sync.site];
  const state = await open(sync.tabId, site, sync.rules, site.urls[sync.page]);
  if (state === "ok") {
    sync.opened++;
    try {
      for (let i = 0; i < 6; i++) {
        await chrome.scripting.executeScript({ target: { tabId: sync.tabId }, func: scroll });
        await between(700, 1600);
      }
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: sync.tabId },
        world: site.cards.react_prop ? "MAIN" : "ISOLATED",
        func: extractJobs,
        args: [site.cards],
      });
      const have = new Set(sync.cards.map((c) => c.href + c.jobid));
      sync.cards.push(...(result?.jobs || []).filter((c) => !have.has(c.href + c.jobid)));
    } catch { /* the page went away; the next one may work */ }
  }
  sync.page++;

  const stopped = { login: "login", blocked: "blocked", gone: "closed" }[state];
  if (stopped || sync.page >= site.urls.length) {
    const report = stopped || (sync.opened ? "connected" : "failed");
    try {
      await call("/jobs", { portal: site.portal, report, jobs: sync.cards.slice(0, 600) });
    } catch (e) {
      if (e.message === "signed out") sync.site = sync.sites.length;
    }
    // A closed window means the user wants it to stop.
    sync.site = state === "gone" ? sync.sites.length : sync.site + 1;
    sync.page = sync.opened = 0;
    sync.cards = [];
  }
  await save({ sync });
  if (state !== "gone") await between(4000, 9000);
}

async function open(tabId, site, rules, url) {
  try { await chrome.tabs.update(tabId, { url }); } catch { return "gone"; }
  await sleep(1500);
  for (let i = 0; i < 80; i++) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return "gone";
    if (tab.status === "complete") break;
    await sleep(500);
  }
  await between(3000, 6000);
  let state = await pageState(tabId, site, rules);
  if (state === "blocked") { // some checks clear by themselves; we never try to pass them
    await sleep(12000);
    state = await pageState(tabId, site, rules);
  }
  return state;
}

function scroll() {
  window.scrollBy(0, 900);
  document.querySelectorAll('.jobs-search-results-list, .scaffold-layout__list, [class*="results-list"]')
    .forEach((el) => { el.scrollTop += 900; });
}

// ---------- Clock ----------

chrome.alarms.get("tick").then((a) => a || chrome.alarms.create("tick", { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener(async () => {
  const { sync, nextAt, account } = await chrome.storage.local.get(["sync", "nextAt", "account"]);
  if (sync) return run().catch(() => {});
  if (reading || !account || !nextAt || Date.now() < nextAt) return;
  try {
    const plan = await call("/plan");
    if (plan.next_at) await startReading();
    else await save({ nextAt: null }); // switched off from another computer
  } catch { /* offline or asleep: try again at the next tick */ }
});

// If the browser stopped this worker in the middle of a reading, carry on.
run().catch(() => {});

// ---------- Messages from the JobHunt website ----------

const handlers = {
  async hello() {
    const { sync, account, pending: tabs } = await chrome.storage.local.get(["sync", "account", "pending"]);
    return {
      version: chrome.runtime.getManifest().version, user: account?.user ?? null,
      reading: sync?.sites[sync.site]?.portal || null,
      waiting: Object.values(tabs || {}).map((p) => p.site.portal),
    };
  },
  async connect(m, tabId) { await connect(m.portal, tabId); return { ok: true }; },
  async check(m) {
    const tabs = (await load("pending")) || {};
    const id = Object.keys(tabs).find((t) => tabs[t].site.portal === m.portal);
    if (id) await look(Number(id), true);
    return { ok: !!id };
  },
  async refresh() { await rememberNext(await call("/plan")); return { ok: true }; },
  async read() { startReading().catch(() => {}); return { ok: true }; },
};

chrome.runtime.onMessage.addListener((m, sender, answer) => {
  const handler = APPS.includes(sender.origin) && Object.hasOwn(handlers, m?.type) && handlers[m.type];
  if (!handler) return false;
  (async () => {
    if (m.token) await save({ account: { api: `${sender.origin}/api`, token: m.token, user: m.user } });
    return handler(m, sender.tab?.id);
  })().then(answer, (e) => answer({ error: e.message }));
  return true;
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: `${APPS[0]}/daily` }));

// Pages opened before the extension was added don't have the bridge yet.
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: APPS.map((a) => `${a}/*`) }))
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["bridge.js"] }).catch(() => {});
});
