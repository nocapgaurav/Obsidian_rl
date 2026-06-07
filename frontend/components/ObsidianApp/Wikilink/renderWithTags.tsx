import React from "react";

// Inline `#tag` (incl. nested `#tag/sub`). The negative lookbehind keeps us
// from matching the `#` in things like `email@host.com#fragment`,
// `http://x#anchor`, or `someword#frag`. The character after `#` must be a
// letter so `# heading` (markdown header) doesn't match either.
//
// Mirrors the backend tag regex `(?<![\w/])#([A-Za-z][\w\-/]*)` in
// `backend/app/api/vault.py` so the two ends agree on what counts as a tag.
const TAG_RE = /(?<![\w/])#([A-Za-z][\w\-/]*)/g;

// Walks react-markdown's children and replaces `#tag` text matches with a
// clickable colored chip. Returns null when nothing matches so the caller can
// short-circuit and render the original wrapper.
//
// Clicks dispatch an `obs:tag-click` CustomEvent on `window`, payload
// `{ tag: string }`. ObsidianApp listens and routes it to the search panel.
// Decoupled via window event so this helper has zero React-context
// dependencies — same pattern as the existing `obs:command` bus.
export function renderWithTags(
  children: React.ReactNode,
): React.ReactNode[] | null {
  const flat = React.Children.toArray(children);
  let foundAny = false;
  const out: React.ReactNode[] = [];

  for (let i = 0; i < flat.length; i++) {
    const child = flat[i];
    if (typeof child !== "string") {
      out.push(child);
      continue;
    }
    let matched = false;
    TAG_RE.lastIndex = 0;
    let cursor = 0;
    for (let m = TAG_RE.exec(child); m !== null; m = TAG_RE.exec(child)) {
      matched = true;
      foundAny = true;
      const idx = m.index;
      if (idx > cursor) out.push(child.slice(cursor, idx));
      const tag = m[1];
      out.push(
        <button
          key={`tag-${i}-${idx}`}
          type="button"
          onClick={(e) => {
            e.preventDefault();
            if (typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("obs:tag-click", { detail: { tag } }),
              );
            }
          }}
          className="inline-block rounded-full px-1.5 py-px text-[0.85em] leading-tight bg-[color:var(--obs-accent,#8b5cf6)]/15 text-[color:var(--obs-accent,#8b5cf6)] hover:bg-[color:var(--obs-accent,#8b5cf6)]/25 align-baseline"
        >
          #{tag}
        </button>,
      );
      cursor = idx + m[0].length;
    }
    if (matched) {
      if (cursor < child.length) out.push(child.slice(cursor));
    } else {
      out.push(child);
    }
  }

  return foundAny ? out : null;
}
