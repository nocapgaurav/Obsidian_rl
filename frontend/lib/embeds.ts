// Parse `![[X|alias]]` embed syntax and resolve targets against the vault.
//
// Used by:
//   - Reading view (react-markdown override) to swap text matches → <EmbedCard>
//   - Live editor (TipTap Embed node) to do the same in WYSIWYG
//   - <EmbedCard> itself to fetch / render the embed target

import type { VaultItem } from "@/components/ObsidianApp/types";

// Capture the inside of `![[...]]`. Supports alias `![[Name|Alias]]` and
// heading/block fragments `![[Name#Heading]]` / `![[Name#^block]]` (we keep
// the fragment for future use; today we only resolve the base name).
export const EMBED_RE = /!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g;

export interface EmbedRef {
  // Raw match including the `![[...]]` delimiters.
  match: string;
  // Bare target name without extension. e.g. "Books" for `![[Books.base]]`.
  name: string;
  // Original target as written, may include extension (`.base`, `.canvas`).
  rawTarget: string;
  // Optional `#heading` or `#^block` fragment.
  fragment: string | null;
  // Optional `|alias` display text.
  alias: string | null;
  // Inferred kind from the target's extension, or "markdown" when none.
  kind: "markdown" | "base" | "canvas" | "image" | "pdf" | "other";
  // Position in the source string (start, end exclusive).
  start: number;
  end: number;
}

const _EXT_KIND: Record<string, EmbedRef["kind"]> = {
  base: "base",
  canvas: "canvas",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  pdf: "pdf",
};

function classify(rawTarget: string): { name: string; kind: EmbedRef["kind"] } {
  const dot = rawTarget.lastIndexOf(".");
  if (dot < 0) return { name: rawTarget, kind: "markdown" };
  const ext = rawTarget.slice(dot + 1).toLowerCase();
  const kind = _EXT_KIND[ext];
  if (!kind) return { name: rawTarget, kind: "markdown" };
  return { name: rawTarget.slice(0, dot), kind };
}

export function findEmbeds(text: string): EmbedRef[] {
  const out: EmbedRef[] = [];
  EMBED_RE.lastIndex = 0;
  for (let m = EMBED_RE.exec(text); m; m = EMBED_RE.exec(text)) {
    const rawTarget = m[1].trim();
    const { name, kind } = classify(rawTarget);
    out.push({
      match: m[0],
      name,
      rawTarget,
      fragment: m[2]?.trim() ?? null,
      alias: m[3]?.trim() ?? null,
      kind,
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return out;
}

// Find the vault item whose `name` (stored without extension) matches the
// embed target. Obsidian matches case-insensitively. When `preferKind` is
// given, prefer items of that kind first — important when both
// `Categories/Evergreen.md` AND `Templates/Bases/Evergreen.base` exist:
// the embed `![[Evergreen.base]]` should resolve to the .base, but
// `![[Evergreen]]` should resolve to the .md.
export function resolveEmbed(
  name: string,
  items: VaultItem[] | undefined,
  preferKind?: EmbedRef["kind"],
): VaultItem | null {
  if (!items) return null;
  const needle = name.toLowerCase();
  // Map embed kinds back to VaultItem.kind values (only the ones we model).
  const wanted: VaultItem["kind"] | null =
    preferKind === "base"
      ? "base"
      : preferKind === "canvas"
        ? "canvas"
        : preferKind === "markdown"
          ? "markdown"
          : null;

  let fallback: VaultItem | null = null;
  for (const item of items) {
    if (item.kind === "folder") continue;
    if (item.name.toLowerCase() !== needle) continue;
    if (wanted && item.kind === wanted) return item;
    if (!fallback) fallback = item;
  }
  return fallback;
}
