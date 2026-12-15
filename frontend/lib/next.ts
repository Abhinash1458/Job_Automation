// Remembers the page someone was heading for while they sign in.
export const signIn = (to: string) => `/login?next=${encodeURIComponent(to)}`;

// Where to go afterwards. Only pages of this app: a link with another site in
// `next` must not send people there.
export function nextPage() {
  const to = new URLSearchParams(window.location.search).get("next") || "";
  try {
    const url = new URL(to, window.location.origin);
    if (to.startsWith("/") && url.origin === window.location.origin) return url.pathname + url.search + url.hash;
  } catch { /* not a usable address */ }
  return "/dashboard";
}
