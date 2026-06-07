import type { Config } from "tailwindcss";

/**
 * All `obs-*` tokens are CSS variables defined in globals.css. The variables
 * are themed at runtime via `data-theme="dark" | "light"` on <html>, and the
 * accent is set by the Appearance settings via document.documentElement.style.
 *
 * Tailwind compiles each utility to `var(--obs-foo)` once at build time — no
 * per-component changes needed when the theme switches.
 */
const c = (token: string) => `var(--${token})`;

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        obs: {
          // Base ramp
          base00: c("obs-base00"),
          base05: c("obs-base05"),
          base10: c("obs-base10"),
          base20: c("obs-base20"),
          base25: c("obs-base25"),
          base30: c("obs-base30"),
          base35: c("obs-base35"),
          base40: c("obs-base40"),
          base50: c("obs-base50"),
          base60: c("obs-base60"),
          base70: c("obs-base70"),
          base100: c("obs-base100"),
          // Semantic
          bg: c("obs-bg"),
          bgAlt: c("obs-bgAlt"),
          bgSecondary: c("obs-bgSecondary"),
          titlebar: c("obs-titlebar"),
          hover: c("obs-hover"),
          textNormal: c("obs-textNormal"),
          textMuted: c("obs-textMuted"),
          textFaint: c("obs-textFaint"),
          accent: c("obs-accent"),
          red: c("obs-red"),
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
