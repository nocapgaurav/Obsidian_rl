// Shared className helpers for "disabled but visible" controls.
//
// See CLAUDE.md → Disabled UI elements. Use these so we render the right
// hover cursor (not-allowed) + reduced opacity consistently across the app.
//
// IMPORTANT — why no `pointer-events-none` in the default helper:
// `pointer-events-none` blocks ALL mouse events on the element, including
// hover. With it set, the browser never sees the cursor entering the
// element, so `cursor-not-allowed` never applies — you get the default
// arrow instead of the no-entry icon. For native <button>/<input> the
// `disabled` attribute already blocks click events, so we don't need
// pointer-events-none at all. Only add `pointer-events-none` (use
// `DISABLED_LOCKED_STYLE`) when you're disabling a non-interactive wrapper
// that has child elements you need to suppress.

export const DISABLED_STYLE = "opacity-50 cursor-not-allowed";

// For when you really need to block pointer events on children — e.g.
// disabling a complex card without relying on a native disabled attribute.
// Use sparingly; this still loses the cursor icon on hover.
export const DISABLED_LOCKED_STYLE =
  "opacity-50 cursor-not-allowed pointer-events-none";

// Variant for native <button>/<input> elements that rely on the `disabled`
// HTML attribute. Tailwind's `disabled:` variants only apply while the
// `:disabled` pseudo-class matches.
export const DISABLED_BUTTON_STYLE =
  "disabled:opacity-50 disabled:cursor-not-allowed";
