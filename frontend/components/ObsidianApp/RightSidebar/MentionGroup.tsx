"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Link as LinkIcon } from "lucide-react";
import { DISABLED_BUTTON_STYLE } from "@/lib/disabled";
import { usePreviewTrigger } from "../HoverPreview";
import type { BacklinkGroup, Mention } from "../types";

// Snippet text comes from the backend as the literal line containing the
// link, with raw `[[X|Y]]` / `[[X]]` / `[X](url)` / `![[embed]]` markup
// intact. Obsidian's sidebar shows this line with the markup rendered
// (just the visible text), so we mirror that here before painting.
// Emphasis markers (`*` `_` `~`) are LEFT alone — bold/italic context
// is meaningful in a snippet preview.
function cleanSnippetMarkup(input: string): string {
  let s = input;
  // Image embeds collapse to nothing (they don't contribute reading text).
  s = s.replace(/!\[\[[^\]]*\]\]/g, "");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  // `[[Target|Alias]]` → `Alias`; `[[Target]]` → `Target`.
  s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  s = s.replace(/\[\[([^\]]+)\]\]/g, "$1");
  // `[Alias](url)` → `Alias`. The brackets may be backslash-escaped if the
  // editor's serializer wrote `\[Alias\](url)` (happens when the source
  // line wasn't recognized as a real markdown link); the optional `\\?`
  // around `[` and `]` strips those escapes too.
  s = s.replace(/\\?\[([^\]\\]+)\\?\]\([^)]*\)/g, "$1");
  // CommonMark escapes for markdown syntax — drop the backslash so the
  // user sees the literal char (`\[`, `\]`, `\*`, `\_`, etc.).
  s = s.replace(/\\([\\`*_{}\[\]()#+\-.!~|])/g, "$1");
  // Collapse the whitespace that link removal can leave behind (` ,` → `,`,
  // `  ` → ` `).
  s = s.replace(/[ \t]+([,.;:!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
  return s.trim();
}

type Props = {
  group: BacklinkGroup;
  // True → start expanded; cycles via the parent "Collapse results" toggle.
  initialOpen?: boolean;
  // Swap snippet ↔ context per the "Show more context" toolbar button.
  showFullContext?: boolean;
  // True → render each mention as a standalone bordered box (used by the
  // in-document Backlinks section below the editor body). Default false →
  // keep the right-sidebar's tree-line indent style.
  boxedSnippets?: boolean;
  // Click on the file header → open the file. The chevron is separate so it
  // doesn't conflict with this action.
  onSelectItem: (id: number) => void;
  // Click on a snippet → open the file AND scroll to that line. The consumer
  // (BacklinksPanel / OutgoingLinksPanel) wires this through to the editor.
  onSelectMention?: (item: BacklinkGroup["item"], mention: Mention) => void;
  // When provided, each mention row shows a hover-only "Link" button that
  // converts the plain-text mention into a real wikilink (only used by the
  // Unlinked-mentions section).
  onPromoteMention?: (
    item: BacklinkGroup["item"],
    mention: Mention,
  ) => void | Promise<void>;
};

export function MentionGroup({
  group,
  initialOpen = true,
  showFullContext = false,
  boxedSnippets = false,
  onSelectItem,
  onSelectMention,
  onPromoteMention,
}: Props) {
  const [open, setOpen] = useState(initialOpen);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // Per-mention expand state. Defaults collapsed — each row shows only the
  // first two lines of its surrounding context. Clicking the row toggles
  // to the full snippet, matching Obsidian's "click to expand mention"
  // behavior (bug 71 in QA). Keyed by the mention's id-line so re-sorts
  // don't carry state between unrelated rows.
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Hover-preview on the file-name header. Backlinks + Outgoing share the
  // search-area Page Preview toggle (`search_backlinks_outgoing`).
  const headerPreviewProps = usePreviewTrigger({
    context: "search_backlinks_outgoing",
    itemId: group.item.kind === "markdown" ? group.item.id : null,
    enabled: group.item.kind === "markdown",
  });

  return (
    <div className="mb-1">
      <div className="flex items-center gap-1 py-0.5 text-[13px]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Collapse" : "Expand"}
          className="w-4 h-4 flex items-center justify-center text-obs-textFaint hover:text-obs-textNormal shrink-0"
        >
          {open ? (
            <ChevronDown className="w-3 h-3" strokeWidth={2} />
          ) : (
            <ChevronRight className="w-3 h-3" strokeWidth={2} />
          )}
        </button>
        <button
          type="button"
          onClick={() => onSelectItem(group.item.id)}
          {...headerPreviewProps}
          className="flex-1 text-left text-obs-textNormal hover:text-obs-accent truncate"
          title={group.item.path}
        >
          {group.item.name}
        </button>
        <span className="text-obs-textFaint text-[12px] shrink-0">
          {group.mentions.length}
        </span>
      </div>
      {open ? (
        // Two layouts share the same mention button + promote-button code:
        //   - tree-line (default, right sidebar) — `pl-5` indent + left
        //     border line.
        //   - boxed (in-document section below the editor) — each row sits
        //     in its own bordered rounded box with a hint of background so
        //     it visually separates from the editor body. Snippet text uses
        //     the brighter `textMuted` since the boxes give it more weight.
        <ul
          className={
            boxedSnippets
              ? "mt-1 mb-3 flex flex-col gap-1.5"
              : "pl-5 mt-0.5 mb-1 border-l border-white/[0.06]"
          }
        >
          {group.mentions.map((m, idx) => {
            const key = `${group.item.id}-${idx}-${m.line}`;
            const busy = busyKey === key;
            const expanded = expandedKeys.has(key);
            // Unlinked mentions (= `onPromoteMention` is provided) collapse
            // to the first two lines OF THE FULL paragraph rather than the
            // single-line snippet, so multi-line mentions like
            // `hii / hello / u` show the first two lines and reveal the
            // rest on expand — matches the original (bug 19 in QA). The
            // `WebKitLineClamp: 2` style below handles the truncation.
            const isUnlinked = !!onPromoteMention;
            const rawText =
              showFullContext || expanded
                ? m.context
                : isUnlinked
                  ? m.context
                  : m.snippet;
            // Collapsed view caps at the first two lines so the panel stays
            // compact (`webkit-line-clamp` keeps the trailing ellipsis when
            // the snippet wraps to a third line). Clicking the row clears
            // the clamp and reveals the full context for that mention.
            const clampStyle: React.CSSProperties = expanded
              ? {}
              : {
                  display: "-webkit-box",
                  WebkitBoxOrient: "vertical",
                  WebkitLineClamp: 2,
                  overflow: "hidden",
                };
            return (
              <li key={key}>
                <div
                  className={
                    boxedSnippets
                      ? "group flex items-stretch gap-1 rounded-md border border-white/[0.08] bg-white/[0.015] hover:bg-white/[0.04] transition-colors"
                      : "group flex items-stretch gap-1 hover:bg-white/[0.03] rounded"
                  }
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      // Modifier-click + Enter (a11y default) still routes
                      // to the file. Plain click toggles the per-mention
                      // expand/collapse so the user can preview without
                      // navigating, matching Obsidian.
                      if (e.metaKey || e.ctrlKey || e.shiftKey) {
                        onSelectMention?.(group.item, m);
                        return;
                      }
                      toggleExpand(key);
                    }}
                    onDoubleClick={() => onSelectMention?.(group.item, m)}
                    className={
                      boxedSnippets
                        ? "flex-1 text-left px-3 py-2 text-[13px] text-obs-textMuted hover:text-obs-textNormal whitespace-pre-wrap leading-snug"
                        : "flex-1 text-left px-2 py-1 text-[11.5px] text-obs-textFaint hover:text-obs-textNormal whitespace-pre-wrap leading-snug"
                    }
                    style={clampStyle}
                    title={`Line ${m.line + 1} — click to ${expanded ? "collapse" : "expand"}, double-click to open`}
                  >
                    {cleanSnippetMarkup(rawText)}
                  </button>
                  {onPromoteMention ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async (e) => {
                        e.stopPropagation();
                        setBusyKey(key);
                        try {
                          await onPromoteMention(group.item, m);
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      aria-label="Link this mention"
                      title="Link this mention"
                      className={`w-6 mr-1 shrink-0 self-center opacity-0 group-hover:opacity-100 focus:opacity-100 text-obs-textFaint hover:text-obs-accent ${DISABLED_BUTTON_STYLE}`}
                    >
                      <LinkIcon className="w-3.5 h-3.5 mx-auto" strokeWidth={1.75} />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
