/** @type {import('next').NextConfig} */
// STATIC_SITE=1 builds plain files into out/, served by the backend (see Dockerfile).
const nextConfig = process.env.STATIC_SITE ? { output: "export" } : {
  // The dashboard is the first page. The rest are addresses from before the redesign. The browser keeps any #section.
  async redirects() {
    return [
      { source: "/", destination: "/dashboard", permanent: false },
      { source: "/tracker", destination: "/jobs?view=saved", permanent: false },
      { source: "/report", destination: "/cv", permanent: false },
      { source: "/auto-apply", destination: "/daily", permanent: false },
      { source: "/matches/:id(\\d+)", destination: "/jobs?job=:id", permanent: false },
    ];
  },
};
export default nextConfig;
