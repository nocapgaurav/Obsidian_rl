import React from "react";

// Inline Obsidian-flavour `==highlight==` syntax. Standard CommonMark
// + remark-gfm don't recognise it, so we walk the children of every
// rendered block in Reading mode and substitute matches with a styled
// `<mark>` element. Same pattern as renderWithTags / renderWithWikilinks.
//
// The regex requires the inner content to be non-empty and on a single
// line; multi-line / multi-paragraph spans are split into per-paragraph
// chunks earlier (expandMultiParagraphEmphasis) so each piece is a
// well-formed single-line `==foo==` by the time it reaches here.
const HIGHLIGHT_RE = /==([^=\n]+?)==/g;

export function renderWithHighlights(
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
    HIGHLIGHT_RE.lastIndex = 0;
    let cursor = 0;
    for (let m = HIGHLIGHT_RE.exec(child); m !== null; m = HIGHLIGHT_RE.exec(child)) {
      matched = true;
      foundAny = true;
      const idx = m.index;
      if (idx > cursor) out.push(child.slice(cursor, idx));
      out.push(
        <mark
          key={`hl-${i}-${idx}`}
          className="bg-[rgba(255,208,0,0.35)] text-inherit rounded-sm px-[2px]"
        >
          {m[1]}
        </mark>,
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
