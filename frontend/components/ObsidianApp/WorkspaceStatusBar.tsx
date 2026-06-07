"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { BookOpen, ChevronUp, CloudOff, Code, Pencil } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { parseFrontmatter } from "@/lib/frontmatter";
import { useNoteDraft } from "@/hooks/useNoteDraft";
import { notePlainTextStore } from "@/lib/notePlainTextStore";
import { Menu } from "./Menu";
import type { BacklinkGroup, VaultItem } from "./types";

// Workspace-level status bar. Sits at the bottom of the editor area and never
// unmounts as the user splits / closes panes — the previous per-pane footer
// (and its portal-based variant) disappeared mid-split because React unmounts
// EditorPane subtrees when the pane tree changes shape. Owning the footer at
// the workspace level guarantees the user always sees a single status bar
// pinned to the bottom-right. Bugs 12 + 13 in QA.

type ViewMode = "editing" | "reading";
type EditingMode = "live" | "source";

type ModeState = {
  viewMode: ViewMode;
  editingMode: EditingMode;
  showStatusBar: boolean;
};

const DEFAULT_MODE: ModeState = {
  viewMode: "editing",
  editingMode: "live",
  showStatusBar: true,
};

// Strip markdown markup down to the rendered prose so the count matches
// what Obsidian's status bar shows (frontmatter is already stripped by the
// caller via `parseFrontmatter`). Critical rules:
//   - `*` / `_` / `~` are ONLY stripped when they form a valid emphasis
//     PAIR around non-empty content. Isolated `*` (e.g. `5*3=15`) is kept
//     as a regular character — previously every `*` got stripped and the
//     character count came in low.
//   - Fenced code blocks and embeds count as 0 (they don't contribute
//     prose); inline code keeps its body (the backtick markers are
//     stripped, the inner text counts).
//   - Heading hashes, blockquote `>`, list bullets only consume the
//     leading marker on each line — the line's text still counts.
function stripMarkdownForCount(input: string): string {
  let s = input;
  // Fenced code blocks and inline code: keep the body, strip the fences.
  s = s.replace(/```[a-zA-Z0-9-]*\n?([\s\S]*?)```/g, "$1");
  s = s.replace(/`([^`\n]+)`/g, "$1");
  // HTML comments + tags.
  let previous: string;
  do {
    previous = s;
    s = s.replace(/<!--[\s\S]*?-->/g, "");
  } while (s !== previous);
  do {
    previous = s;
    s = s.replace(/<[^>\n]+>/g, "");
  } while (s !== previous);
  // Image embeds — `![[Note]]` / `![alt](src)` carry no prose.
  s = s.replace(/!\[\[[^\]]*\]\]/g, "");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  // Wikilinks: alias if present, otherwise target.
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  s = s.replace(/\[\[([^\]]+)\]\]/g, "$1");
  // Markdown links: keep visible text.
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // Block-level line prefixes: heading hashes, blockquote `>`, list bullets.
  s = s.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");
  s = s.replace(/^[ \t]*>[ \t]?/gm, "");
  s = s.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, "");
  // Emphasis pairs ONLY — leave stray `*` / `_` / `~` alone.
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "$1");
  s = s.replace(/__([^_\n]+)__/g, "$1");
  s = s.replace(/~~([^~\n]+)~~/g, "$1");
  // Single-marker emphasis: marker + non-whitespace + ... + non-whitespace + marker.
  s = s.replace(/(^|[^*])\*([^*\s][^*\n]*?[^*\s]|\S)\*(?!\*)/g, "$1$2");
  s = s.replace(/(^|[^_])_([^_\s][^_\n]*?[^_\s]|\S)_(?!_)/g, "$1$2");
  return s;
}

function countWords(text: string): number {
  const trimmed = stripMarkdownForCount(text).trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

// Match Obsidian: every character in the rendered prose counts, including
// embedded spaces and newlines. We strip ONLY leading whitespace — that's a
// frontmatter-separator artifact (`parseFrontmatter` returns `\nbody...`
// when the user has properties). Trailing whitespace counts so pressing
// Enter after "Hi" immediately bumps the count from 2 to 3 (`Hi` + `\n`),
// matching what the user sees in the editor.
function countCharacters(text: string): number {
  return stripMarkdownForCount(text).replace(/^\s+/, "").length;
}

// Plain-text variants — input is already the editor's rendered text (no
// markdown markup to strip) so we count directly. Used when the live
// editor has published its plain-text snapshot to `notePlainTextStore`;
// preserves trailing-empty-paragraph newlines that the markdown
// serializer drops.
function countWordsPlain(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
function countCharactersPlain(text: string): number {
  return text.replace(/^\s+/, "").length;
}

// Hook that subscribes to the editor's live plain-text snapshot for the
// focused note. Returns undefined when no snapshot has been published yet
// (Reading / Source mode, or before the editor mounts).
function useNotePlainText(itemId: number | null): string | undefined {
  return useSyncExternalStore(
    (listener) => notePlainTextStore.subscribe(listener),
    () => (itemId == null ? undefined : notePlainTextStore.get(itemId)),
    () => undefined,
  );
}

export function WorkspaceStatusBar({
  focusedItemId,
  focusedTabKind,
}: {
  focusedItemId: number | null;
  /** Kind of the focused tab. Lets the status bar trim its content
   *  per-surface: canvases / bases only show the backlink count;
   *  graph tabs show only the sync / connectivity indicator; markdown
   *  notes and other surfaces keep the full footer. */
  focusedTabKind?: "markdown" | "canvas" | "base" | "graph" | "folder" | null;
}) {
  // Saved content from the server; the live draft (typed but not yet saved)
  // overrides it when present so the word count tracks the editor in real
  // time — same data flow EditorPane's old per-pane footer used.
  const itemKey = focusedItemId ? `/api/vault/items/${focusedItemId}` : null;
  const { data: itemData } = useSWR<VaultItem & { content?: string | null }>(
    itemKey,
    fetcher,
  );
  const liveDraft = useNoteDraft(focusedItemId);
  const livePlain = useNotePlainText(focusedItemId);
  const content = liveDraft ?? itemData?.content ?? "";

  const parsed = useMemo(() => parseFrontmatter(content), [content]);
  // Prefer the editor's live plain-text snapshot for counts — it preserves
  // trailing empty paragraphs (so pressing Enter after "Hi" immediately
  // shows 3 characters, not 2). Falls back to markdown-stripped counts in
  // Source / Reading mode or before the editor mounts.
  const words = useMemo(
    () =>
      livePlain !== undefined
        ? countWordsPlain(livePlain)
        : countWords(parsed.body),
    [livePlain, parsed.body],
  );
  const chars = useMemo(
    () =>
      livePlain !== undefined
        ? countCharactersPlain(livePlain)
        : countCharacters(parsed.body),
    [livePlain, parsed.body],
  );
  const propsCount = parsed.properties.length;

  // Drop the previous `isMarkdown` guard — canvas / base files can also
  // be the target of `[[wikilinks]]` (the backend's link extractor
  // resolves `[[Foo.canvas]]` / `[[Foo.base]]` the same way as
  // `[[Foo.md]]`), and the `/backlinks/{id}/grouped` endpoint doesn't
  // gate on item kind. Without this, the trimmed canvas/base footer
  // always rendered "0 backlinks" even when other notes linked to the
  // file (CodeRabbit on PR #45).
  const backlinksKey = focusedItemId
    ? `/api/backlinks/${focusedItemId}/grouped`
    : null;
  const { data: backlinkGroups } = useSWR<BacklinkGroup[]>(
    backlinksKey,
    fetcher,
  );
  const backlinkCount = useMemo(
    () =>
      (backlinkGroups ?? []).reduce(
        (acc, group) => acc + group.mentions.length,
        0,
      ),
    [backlinkGroups],
  );

  // The focused EditorPane broadcasts its mode whenever it (re)focuses or its
  // mode changes. We mirror it here so the mode-picker icon reflects the
  // active pane. Clicking the picker dispatches obs:command, which the
  // focused EditorPane handles — single source of truth for the actual
  // editor view, this is just the chrome reflection.
  const [mode, setMode] = useState<ModeState>(DEFAULT_MODE);
  useEffect(() => {
    function onModeChanged(e: Event) {
      const detail = (e as CustomEvent<ModeState>).detail;
      if (!detail) return;
      setMode(detail);
    }
    window.addEventListener("obs:focused-mode-changed", onModeChanged);
    return () =>
      window.removeEventListener("obs:focused-mode-changed", onModeChanged);
  }, []);

  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const isReading = mode.viewMode === "reading";

  const dispatchCommand = (commandId: string) => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("obs:command", { detail: { commandId } }),
    );
  };

  // Per-tab-kind footer shape (QA round 3 follow-up):
  //   - graph                 → only the red sync/cloud indicator
  //   - canvas / base         → only the backlink count
  //   - markdown / folder /
  //     unknown               → full footer (backlinks + properties + mode
  //                             picker + words + characters + sync icon)
  const kind = focusedTabKind ?? (itemData?.kind as
    | "markdown"
    | "canvas"
    | "base"
    | "folder"
    | undefined);
  const isGraphTab = kind === "graph";
  const isCanvasTab = kind === "canvas";
  const isBaseTab = kind === "base";
  // Graph: ultra-minimal footer (only the red icon).
  if (isGraphTab) {
    return (
      <div className="h-[28px] shrink-0 flex items-center justify-end gap-4 px-4 text-[11.5px] text-obs-textFaint overflow-hidden whitespace-nowrap bg-obs-bg">
        <button
          type="button"
          disabled
          aria-label="Sync unavailable"
          title="Sync unavailable"
          className="inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CloudOff className="w-3.5 h-3.5 text-obs-red" strokeWidth={1.5} />
        </button>
      </div>
    );
  }
  // Canvas + base: backlinks + sync indicator only (matches the
  // screenshots — no words / characters / mode picker on those
  // surfaces because none of them are markdown editors).
  if (isCanvasTab || isBaseTab) {
    return (
      <div className="h-[28px] shrink-0 flex items-center justify-end gap-4 px-4 text-[11.5px] text-obs-textFaint overflow-hidden whitespace-nowrap bg-obs-bg">
        <button
          className="flex items-center gap-1 hover:text-obs-textNormal cursor-pointer"
          onClick={() => dispatchCommand("backlinks:open")}
          aria-label={`${backlinkCount} backlinks — open backlinks panel`}
        >
          <ChevronUp className="w-3 h-3" strokeWidth={2} />
          <span>
            {backlinkCount} {backlinkCount === 1 ? "backlink" : "backlinks"}
          </span>
        </button>
        <button
          type="button"
          disabled
          aria-label="Sync unavailable"
          title="Sync unavailable"
          className="inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CloudOff className="w-3.5 h-3.5 text-obs-red" strokeWidth={1.5} />
        </button>
      </div>
    );
  }
  return (
    <div className="h-[28px] shrink-0 flex items-center justify-end gap-4 px-4 text-[11.5px] text-obs-textFaint overflow-hidden whitespace-nowrap bg-obs-bg">
      <button
        className="flex items-center gap-1 hover:text-obs-textNormal cursor-pointer"
        onClick={() => dispatchCommand("backlinks:open")}
        aria-label={`${backlinkCount} backlinks — open backlinks panel`}
      >
        <ChevronUp className="w-3 h-3" strokeWidth={2} />
        <span>
          {backlinkCount} {backlinkCount === 1 ? "backlink" : "backlinks"}
        </span>
      </button>
      {propsCount > 0 ? (
        <button
          type="button"
          onClick={() => dispatchCommand("note-properties:open")}
          className="hover:text-obs-textNormal cursor-pointer"
          aria-label={`${propsCount} ${propsCount === 1 ? "property" : "properties"} — open Properties panel`}
        >
          {propsCount} {propsCount === 1 ? "property" : "properties"}
        </button>
      ) : null}
      {mode.showStatusBar ? (
        <div className="relative">
          <button
            type="button"
            onClick={() => setModeMenuOpen((v) => !v)}
            aria-label={
              isReading
                ? "Reading view (click to change mode)"
                : mode.editingMode === "source"
                  ? "Source mode (click to change mode)"
                  : "Live Preview (click to change mode)"
            }
            aria-expanded={modeMenuOpen}
            className="flex items-center justify-center w-5 h-5 rounded hover:text-obs-textNormal hover:bg-white/[0.067]"
            title={
              isReading
                ? "Reading"
                : mode.editingMode === "source"
                  ? "Source mode"
                  : "Live Preview"
            }
          >
            {isReading ? (
              <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : mode.editingMode === "source" ? (
              <Code className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
          </button>
          <Menu
            open={modeMenuOpen}
            onClose={() => setModeMenuOpen(false)}
            // No explicit `position` — route through Menu's default portal
            // path. That portals into `document.body`, so the dropdown
            // escapes the status bar's `overflow-hidden` clip box (which was
            // hiding the inline-absolute variant). The portal also
            // auto-flips upward when the trigger sits near the bottom of
            // the viewport (which is exactly where the status bar lives),
            // so the menu still opens above the icon as before.
            width={170}
            items={[
              {
                kind: "item",
                label: "Reading",
                icon: BookOpen,
                checked: isReading,
                onSelect: () => dispatchCommand("markdown:set-reading"),
              },
              {
                kind: "item",
                label: "Source mode",
                icon: Code,
                checked: !isReading && mode.editingMode === "source",
                onSelect: () => dispatchCommand("markdown:set-source"),
              },
              {
                kind: "item",
                label: "Live Preview",
                icon: Pencil,
                checked: !isReading && mode.editingMode === "live",
                onSelect: () => dispatchCommand("markdown:set-live"),
              },
            ]}
          />
        </div>
      ) : null}
      <span>{words} words</span>
      <span>{chars} characters</span>
      <button
        type="button"
        disabled
        aria-label="Sync unavailable"
        title="Sync unavailable"
        className="inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <CloudOff
          className="w-3.5 h-3.5 text-obs-red"
          strokeWidth={1.5}
        />
      </button>
    </div>
  );
}
