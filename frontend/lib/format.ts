// Small wording helpers shared by the pages.

export const STATE_LABEL: Record<string, string> = {
  queued: "Waiting", preparing: "Preparing", ready: "Needs you", opened: "Needs you",
  submitted: "Submitted", failed: "Failed", skipped: "Skipped",
};
export const STATE_TONE: Record<string, string> = {
  ready: "tag-warn", opened: "tag-warn", submitted: "tag-ok",
};
export const PLACE: Record<string, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };
export const KIND: Record<string, string> = { gcc: "GCC", product: "Product company", service: "IT services" };
export const SITE: Record<string, string> = {
  naukri: "Naukri", linkedin: "LinkedIn", indeed: "Indeed", foundit: "Foundit", instahyre: "Instahyre", talent500: "Talent500",
};

// Where a job was found. Career pages are stored under their software's name.
export function foundOn(source: string) {
  const s = source.toLowerCase();
  if (!s) return "";
  if (s === "added by you") return "added by you";
  const site = Object.keys(SITE).find((k) => s.includes(k));
  if (site) return `found on ${SITE[site]}`;
  if (/greenhouse|lever|ashby|smartrecruiters|recruitee|workday/.test(s)) return "found on the company's career page";
  return `found on ${source}`;
}

export const isWorking = (state?: string | null) => state === "queued" || state === "preparing";
export const needsYou = (state?: string | null) => state === "ready" || state === "opened";
// Skipped and failed applications leave the job free to be prepared again.
export const isActive = (state?: string | null) => !!state && state !== "skipped" && state !== "failed";

export function age(days: number | null) {
  if (days === null) return "";
  if (days <= 0) return "Today";
  if (days === 1) return "1 day ago";
  return days < 60 ? `${days} days ago` : `${Math.round(days / 30)} months ago`;
}

// "Bengaluru, Karnataka, India" and "Bangalore" are the same place to a person.
export function cityOf(location: string) {
  const l = location.toLowerCase();
  if (/bengaluru|bangalore/.test(l)) return "Bangalore";
  if (/hyderabad|secunderabad/.test(l)) return "Hyderabad";
  return location.split(",")[0].trim();
}

// "2026-12-16 08:00" is already in the user's chosen zone, so show it as is.
export function nextRun(next: string, tz: string) {
  const [day, time] = next.split(" ");
  const on = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: tz });
  const word = day === on(Date.now()) ? "today" : day === on(Date.now() + 86400000) ? "tomorrow" : day;
  return `${word} at ${time}`;
}

// Browsers may say Asia/Calcutta for Asia/Kolkata. Same clock all year, same zone.
export function sameZone(a: string, b: string) {
  const clock = (tz: string) => [0, 182].map((d) =>
    new Date(Date.UTC(2026, 0, 1 + d)).toLocaleString("en", { timeZone: tz })).join();
  try { return clock(a) === clock(b); } catch { return false; }
}

// Tells the side menu that its counts may be out of date.
export const CHANGED = "jobhunt:changed";
export const changed = () => window.dispatchEvent(new Event(CHANGED));
