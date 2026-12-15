// Tiny typed fetch wrapper around the FastAPI backend.
const BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const TOKEN_KEY = "jh_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string) {
  window.localStorage.setItem(TOKEN_KEY, t);
}
export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function handle(res: Response) {
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail || detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(typeof detail === "string" ? detail : JSON.stringify(detail), res.status);
  }
  if (res.status === 204) return null;
  return res.json();
}

function authHeaders(): Record<string, string> {
  const t = getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

export const api = {
  async register(email: string, password: string, full_name: string) {
    return handle(
      await fetch(`${BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, full_name }),
      })
    );
  },

  async login(email: string, password: string) {
    // OAuth2 password form expects x-www-form-urlencoded with 'username'.
    const form = new URLSearchParams({ username: email, password });
    return handle(
      await fetch(`${BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      })
    );
  },

  async me() {
    return handle(await fetch(`${BASE}/auth/me`, { headers: authHeaders() }));
  },

  async getProfile() {
    return handle(await fetch(`${BASE}/profile`, { headers: authHeaders() }));
  },

  async uploadCV(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    return handle(
      await fetch(`${BASE}/profile/upload`, {
        method: "POST",
        headers: authHeaders(),
        body: fd,
      })
    );
  },

  async startRun(
    opts: { company_type?: string; job_type?: string; keywords?: string[]; location?: string } = {}
  ) {
    return handle(
      await fetch(`${BASE}/matches/run`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ company_type: "any", job_type: "any", ...opts }),
      })
    );
  },

  async matchOptions() {
    return handle(await fetch(`${BASE}/matches/options`, { headers: authHeaders() }));
  },

  async getRun(id: number) {
    return handle(await fetch(`${BASE}/matches/runs/${id}`, { headers: authHeaders() }));
  },

  async latestRun() {
    return handle(await fetch(`${BASE}/matches/runs/latest`, { headers: authHeaders() }));
  },

  async runResults(id: number) {
    return handle(await fetch(`${BASE}/matches/runs/${id}/results`, { headers: authHeaders() }));
  },

  async setMatchStatus(id: number, status: string) {
    return handle(
      await fetch(`${BASE}/matches/${id}?status=${status}`, {
        method: "PATCH",
        headers: authHeaders(),
      })
    );
  },

  async getMatch(id: number) {
    return handle(await fetch(`${BASE}/matches/${id}`, { headers: authHeaders() }));
  },

  async tailorMatch(id: number) {
    return handle(
      await fetch(`${BASE}/matches/${id}/tailor`, { method: "POST", headers: authHeaders() })
    );
  },

  // --- CV adapted to one job ---
  async getCv(id: number): Promise<AdaptedCv | null> {
    return handle(await fetch(`${BASE}/matches/${id}/cv`, { headers: authHeaders() }));
  },
  async createCv(id: number): Promise<AdaptedCv> {
    return handle(await fetch(`${BASE}/matches/${id}/cv`, { method: "POST", headers: authHeaders() }));
  },
  async saveCv(
    id: number,
    body: { approved: boolean; reorder_on: boolean; changes: { id: string; on: boolean; after: string }[] }
  ): Promise<AdaptedCv> {
    return handle(
      await fetch(`${BASE}/matches/${id}/cv`, {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
    );
  },
  async downloadCv(id: number) {
    const res = await fetch(`${BASE}/matches/${id}/cv.docx`, { headers: authHeaders() });
    if (!res.ok) await handle(res);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `CV_${id}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },

  async listMatches(status?: string) {
    const q = status ? `?status=${status}` : "";
    return handle(await fetch(`${BASE}/matches${q}`, { headers: authHeaders() }));
  },

  // --- Browse + applications ---
  async jobs(): Promise<Job[]> {
    return handle(await fetch(`${BASE}/jobs`, { headers: authHeaders() }));
  },
  async addLink(job: { url: string; title: string; company: string; location: string; description: string }): Promise<Job> {
    return handle(
      await fetch(`${BASE}/jobs/link`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(job),
      })
    );
  },
  async applications(): Promise<{ can_open_browser: boolean; items: Application[] }> {
    return handle(await fetch(`${BASE}/applications`, { headers: authHeaders() }));
  },
  async apply(match_ids: number[]) {
    return handle(
      await fetch(`${BASE}/applications`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ match_ids }),
      })
    );
  },
  async openApplication(id: number) {
    return handle(await fetch(`${BASE}/applications/${id}/open`, { method: "POST", headers: authHeaders() }));
  },
  async setApplication(id: number, state: "submitted" | "skipped") {
    return handle(
      await fetch(`${BASE}/applications/${id}`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      })
    );
  },
  async applySettings(): Promise<ApplySettings> {
    return handle(await fetch(`${BASE}/apply-settings`, { headers: authHeaders() }));
  },
  async saveApplySettings(s: ApplySettings): Promise<ApplySettings> {
    return handle(
      await fetch(`${BASE}/apply-settings`, {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(s),
      })
    );
  },

  async getReport() {
    return handle(await fetch(`${BASE}/report`, { headers: authHeaders() }));
  },

  // --- Phase 3: billing ---
  async plans() {
    return handle(await fetch(`${BASE}/billing/plans`));
  },
  async billingMe() {
    return handle(await fetch(`${BASE}/billing/me`, { headers: authHeaders() }));
  },
  async checkout(plan_code: string) {
    return handle(
      await fetch(`${BASE}/billing/checkout`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ plan_code }),
      })
    );
  },
  async confirm(order_id: string, payment_id = "mock_payment", signature = "mock_signature") {
    return handle(
      await fetch(`${BASE}/billing/confirm`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ order_id, payment_id, signature }),
      })
    );
  },

  // --- Daily run + job sites ---
  async daily(): Promise<Daily> {
    return handle(await fetch(`${BASE}/daily`, { headers: authHeaders() }));
  },
  async saveDaily(c: DailyConfig): Promise<Daily> {
    return handle(
      await fetch(`${BASE}/daily`, {
        method: "PUT",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(c),
      })
    );
  },
  async runDaily(): Promise<Daily> {
    return handle(await fetch(`${BASE}/daily/run`, { method: "POST", headers: authHeaders() }));
  },
  async connections(): Promise<Connections> {
    return handle(await fetch(`${BASE}/connections`, { headers: authHeaders() }));
  },
  async connectSite(portal: string): Promise<Connections> {
    return handle(await fetch(`${BASE}/connections/${portal}`, { method: "POST", headers: authHeaders() }));
  },
  async extensionToken(): Promise<{ token: string }> {
    return handle(await fetch(`${BASE}/extension/token`, { method: "POST", headers: authHeaders() }));
  },
  async finishConnect(portal: string): Promise<void> {
    await handle(await fetch(`${BASE}/connections/${portal}/finish`, { method: "POST", headers: authHeaders() }));
  },
  async includeSite(portal: string, enabled: boolean): Promise<Connections> {
    return handle(
      await fetch(`${BASE}/connections/${portal}`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      })
    );
  },
  async disconnectSite(portal: string): Promise<Connections> {
    return handle(await fetch(`${BASE}/connections/${portal}`, { method: "DELETE", headers: authHeaders() }));
  },
};

export type Match = {
  id: number;
  url: string;
  title: string;
  company: string;
  location: string;
  source: string;
  score: number;
  verdict: string;
  reasons: string[];
  missing: string[];
  status: string;
};

export type Job = Match & {
  days_old: number | null;
  workplace: string;
  years_required: number | null;
  company_kind: string;
  application_state: string | null;
};

export type Application = {
  id: number;
  match_id: number;
  state: string;
  note: string;
  auto: boolean;
  title: string;
  company: string;
  location: string;
  url: string;
  score: number;
  has_packet: boolean;
  cv: "" | "draft" | "approved";
  updated_at: string;
};

export type AdaptedCv = {
  approved: boolean;
  changes: { id: string; where: string; before: string; after: string; on: boolean }[];
  rejected: { where: string; text: string; why: string }[];
  reorder_on: boolean;
  skills_first: string[];
  gaps: string[];
  lost: string[];
};

export type ApplySettings = {
  write_packet: boolean;
  adapt_cv: boolean;
  auto_prepare: boolean;
  min_score: number;
  max_per_day: number;
  phone: string;
  linkedin_url: string;
  portfolio_url: string;
};

export type MatchRun = {
  id: number;
  status: string;
  keywords: string;
  location: string;
  total: number;
  scored: number;
  error: string;
};

export type QA = { question: string; answer: string };

export type Factor = { factor: string; score: number; weight: number; detail: string };

export type MatchDetail = Job & {
  description: string;
  skills_both: string[];
  skills_job: string[];
  breakdown: Factor[];
  cover_letter: string;
  pitch: string;
  answers: QA[];
};

export type CareerReport = {
  headline: string;
  years_experience: number;
  readiness: number;
  readiness_label: string;
  strengths: string[];
  focus_areas: string[];
  target_roles: string[];
  skill_bars: { label: string; value: number }[];
  matches_analyzed: number;
  strong_matches: number;
  avg_score: number;
  top_companies: string[];
};

export type Plan = {
  code: string;
  name: string;
  price_inr: number;
  runs_per_day: number;
  tailors_per_day: number;
  scheduling: boolean;
  features: string[];
};

export type Usage = {
  plan: string;
  plan_name: string;
  runs_used: number;
  runs_limit: number;
  tailors_used: number;
  tailors_limit: number;
  scheduling: boolean;
};

export type BillingMe = { plan: string; plan_name: string; plan_expires: string | null; usage: Usage };

export type DailyConfig = {
  enabled: boolean;
  run_at: string;
  timezone: string;
  roles: string;
  cities: string[];
  company_type: string;
  job_type: string;
};

export type Daily = DailyConfig & {
  allowed: boolean;
  hosted: boolean;
  has_cv: boolean;
  roles_from_cv: string[];
  next_run: string;
  last_run: { id: number; status: string; error: string; total: number; new_jobs: number; started_at: string } | null;
};

export type Connections = {
  via: "window" | "extension";
  items: {
    portal: string;
    state: "none" | "connecting" | "connected" | "login" | "blocked" | "error";
    enabled: boolean;
    note: string;
    last_count: number | null;
    checked_at: string | null;
  }[];
};

// The API stores UTC; SQLite drops the zone, so add it back before parsing.
export function parseTime(t: string) {
  return new Date(/(Z|[+-]\d\d:\d\d)$/.test(t) ? t : `${t}Z`);
}
