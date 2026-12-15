import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        panel: "var(--panel)", side: "var(--side)", hover: "var(--hover)", line: "var(--line)",
        text: "var(--text)", muted: "var(--muted)", brand: "var(--brand)", tint: "var(--tint)",
        danger: "var(--danger)",
      },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"] },
    },
  },
  plugins: [],
};
export default config;
