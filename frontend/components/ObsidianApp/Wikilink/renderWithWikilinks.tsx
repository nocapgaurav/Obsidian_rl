import React from "react";

import { WikilinkChip } from "./WikilinkChip";

// Inline `[[X|alias]]` — does NOT match `![[X]]` (the leading `!` is an embed,
// handled separately and runs first because remark gives us text nodes that
// already contain the literal `![[X]]` string).
const WIKILINK_RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;

// Walks react-markdown's children and replaces `[[X]]` text matches with a
// styled inline link. Returns null when nothing matches so the caller can
// short-circuit and render the original wrapper.
export function renderWithWikilinks(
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
    // Skip text that starts with `!` immediately before `[[` — that's an
    // embed match, handled by renderWithEmbeds upstream.
    let matched = false;
    WIKILINK_RE.lastIndex = 0;
    let cursor = 0;
    for (
      let m = WIKILINK_RE.exec(child);
      m !== null;
      m = WIKILINK_RE.exec(child)
    ) {
      const idx = m.index;
      // Defensive: don't grab the closing of `![[X]]` mid-stride. If the
      // char immediately before the `[[` is `!`, the embed renderer should
      // have already handled this paragraph and we shouldn't see this match.
      if (idx > 0 && child.charCodeAt(idx - 1) === 0x21) continue;
      matched = true;
      foundAny = true;
      if (idx > cursor) out.push(child.slice(cursor, idx));
      const target = m[1].trim();
      const alias = m[2]?.trim() ?? null;
      // WikilinkChip uses a SWR hook internally to decide resolved vs
      // unresolved — the hook hits the shared `/api/vault/items` cache so no
      // extra network requests are issued per chip.
      out.push(<WikilinkChip key={`wl-${i}-${idx}`} target={target} alias={alias} />);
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
