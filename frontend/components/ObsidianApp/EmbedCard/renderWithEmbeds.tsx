import React from "react";

import { findEmbeds } from "@/lib/embeds";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { EmbedCard } from "./EmbedCard";

// Walks react-markdown's children and replaces any text node containing
// `![[X]]` with one or more <EmbedCard> elements. Non-matching parts of the
// text remain as-is. Used by EditorPane's reading-view `components.p` override.
//
// Important: returns null when the children don't contain any embeds, so
// callers can short-circuit and render the original `<p>` wrapper. When an
// embed IS found, the caller should render the result as a fragment instead
// of wrapping in a `<p>` — EmbedCard is a block element and a block inside
// `<p>` is invalid HTML the browser will silently reorder.
export function renderWithEmbeds(
  children: React.ReactNode,
  items: VaultItem[] | undefined,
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
    const embeds = findEmbeds(child);
    if (embeds.length === 0) {
      out.push(child);
      continue;
    }
    foundAny = true;
    let cursor = 0;
    for (const embed of embeds) {
      if (embed.start > cursor) {
        out.push(child.slice(cursor, embed.start));
      }
      out.push(
        <EmbedCard
          key={`embed-${i}-${embed.start}`}
          embed={embed}
          items={items}
        />,
      );
      cursor = embed.end;
    }
    if (cursor < child.length) out.push(child.slice(cursor));
  }

  return foundAny ? out : null;
}
