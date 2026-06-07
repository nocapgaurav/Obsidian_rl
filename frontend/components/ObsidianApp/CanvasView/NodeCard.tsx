"use client";

import { ExternalLink, FileText } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import useSWR, { useSWRConfig } from "swr";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { parseFrontmatter } from "@/lib/frontmatter";
import type { VaultItem } from "@/components/ObsidianApp/types";
import { BasesView } from "@/components/ObsidianApp/BasesView";
import { renderWithEmbeds } from "@/components/ObsidianApp/EmbedCard/renderWithEmbeds";
import { renderWithWikilinks } from "@/components/ObsidianApp/Wikilink/renderWithWikilinks";
import { TitleContextMenu } from "../menus/TitleContextMenu";
import { NodeMiniToolbar } from "./NodeMiniToolbar";
import { resolveColor, type CanvasNode, type CardSide } from "./types";

type ItemDetail = VaultItem & { content: string | null };

// File-kind canvas embeds support inline source-mode editing only for
// editable markdown — `.base` (Bases table) and `.canvas` (nested canvas)
// embeds aren't editable as raw text and would corrupt if treated that
// way. Media files (.png/.jpg/...) also fall through as not-editable.
// The toolbar uses this to decide whether to show the Edit affordance,
// and FileBody uses it to gate the textarea swap.
function isInlineEditableFile(path: string | undefined | null): boolean {
  if (!path) return false;
  const lower = path.toLowerCase();
  if (lower.endsWith(".base")) return false;
  if (lower.endsWith(".canvas")) return false;
  const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".")) : "";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".pdf", ".mp4", ".mp3", ".mov", ".wav"].includes(ext)) {
    return false;
  }
  return true;
}

type Props = {
  node: CanvasNode;
  selected: boolean;
  editing: boolean;
  /** Render the per-node mini-toolbar above the card. The parent decides
   *  when (typically: single-selection on a text card, not editing). */
  showMiniToolbar: boolean;
  onMouseDownNode: (e: React.MouseEvent) => void;
  onDoubleClick: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onAnchorMouseDown: (e: React.MouseEvent, side: CardSide) => void;
  onResizeMouseDown: (
    e: React.MouseEvent,
    direction: "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se",
  ) => void;
  onTextChange: (text: string) => void;
  onEditBlur: () => void;
  // Mini-toolbar actions
  onRemove: () => void;
  onSetColor: (color: string | undefined) => void;
  onZoomTo: () => void;
  onEnterEdit: () => void;
  // Group-only actions
  onAlign?: (action: import("./AlignSubmenu").AlignAction) => void;
  onSetBackground?: () => void;
};

const ANCHOR_POS: Record<CardSide, string> = {
  top: "-top-1.5 left-1/2 -translate-x-1/2",
  bottom: "-bottom-1.5 left-1/2 -translate-x-1/2",
  left: "-left-1.5 top-1/2 -translate-y-1/2",
  right: "-right-1.5 top-1/2 -translate-y-1/2",
};

// One canvas card. Dispatches body rendering on `node.type`. The chrome
// (selection ring, anchors, resize handle, color tint) is shared so every
// node feels like the same primitive.
export function NodeCard({
  node,
  selected,
  editing,
  showMiniToolbar,
  onMouseDownNode,
  onDoubleClick,
  onContextMenu,
  onAnchorMouseDown,
  onResizeMouseDown,
  onTextChange,
  onEditBlur,
  onRemove,
  onSetColor,
  onZoomTo,
  onEnterEdit,
  onAlign,
  onSetBackground,
}: Props) {
  // Connection-anchor side. Held in a ref + mutated via direct DOM,
  // NOT React state — this is the only thing the mousemove handler
  // touches, so promoting it to state used to re-render the entire
  // NodeCard subtree (CardBody → BasesView → table rows) every time
  // the cursor crossed an edge or left the card. Embedded base
  // tables flickered visibly because of it. With a ref we keep the
  // UX (anchor follows the nearest edge) but pay zero re-render cost.
  const activeSideRef = useRef<CardSide | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const isGroup = node.type === "group";
  const accent = resolveColor(node.color);

  // How close (px) the cursor has to be to an edge before the
  // connection anchor appears. Inside the interior we keep the
  // anchor OFF — matches Obsidian's UX where anchors only show
  // when reaching for an edge to draw a connection.
  const EDGE_ZONE_PX = 28;

  const ANCHOR_BASE_CLASS =
    "absolute z-10 w-2.5 h-2.5 rounded-full bg-obs-accent border border-white/40 cursor-crosshair";

  // Imperatively set the anchor element's visibility + position.
  // Bypasses React entirely — no setState, no re-render. We keep the
  // "current side" in a ref so the onMouseDown handler can read it
  // synchronously when the user grabs the anchor.
  const applyAnchorSide = (side: CardSide | null) => {
    if (activeSideRef.current === side) return;
    activeSideRef.current = side;
    const el = anchorRef.current;
    if (!el) return;
    if (side === null) {
      el.style.display = "none";
      return;
    }
    el.style.display = "";
    el.className = `${ANCHOR_BASE_CLASS} ${ANCHOR_POS[side]}`;
    el.setAttribute("aria-label", `Connect from ${side}`);
  };

  const updateActiveSide = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX;
    const py = e.clientY;
    const dTop = py - rect.top;
    const dBottom = rect.bottom - py;
    const dLeft = px - rect.left;
    const dRight = rect.right - px;
    const min = Math.min(dTop, dBottom, dLeft, dRight);
    if (min > EDGE_ZONE_PX) {
      applyAnchorSide(null);
      return;
    }
    const next: CardSide =
      min === dTop
        ? "top"
        : min === dBottom
          ? "bottom"
          : min === dLeft
            ? "left"
            : "right";
    applyAnchorSide(next);
  };

  // Groups sit behind everything — they're labelled regions, not cards. We
  // keep their border visible at all times so the region is discoverable
  // even on hover-free touch input.
  const baseClass = isGroup
    ? "absolute rounded-md border-2 border-dashed"
    : "absolute rounded-md border shadow-md transition-shadow";

  // User-set color always wins for the border — selection draws no purple
  // ring once a color is in play. For uncolored cards, fall back to the
  // accent color on selection and a faint white otherwise.
  const borderColor = accent
    ? accent
    : selected
      ? "var(--obs-accent, #7f6df2)"
      : isGroup
        ? "rgba(255,255,255,0.18)"
        : "rgba(255,255,255,0.10)";

  // Card fill: when the user sets a color, blend ~22% of it into the dark
  // card background. Produces the same "tinted card body + saturated
  // border" look Obsidian's canvas uses. Falls back to the plain dark
  // surface when no color is set. Groups keep their semi-transparent
  // wash so they read as backdrops rather than first-class cards.
  const cardBg = isGroup
    ? accent
      ? `${accent}26`
      : "rgba(127,109,242,0.06)"
    : accent
      ? `color-mix(in srgb, ${accent} 22%, #1f1f1f)`
      : "#1f1f1f";

  return (
    <div
      className={baseClass}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        borderColor,
        boxShadow: selected && !isGroup ? `0 0 0 1px ${borderColor} inset` : undefined,
        backgroundColor: cardBg,
        zIndex: isGroup ? 0 : 1,
      }}
      // onMouseEnter populates the anchor on the very first frame the
      // cursor crosses into the card — without it, a fast user clicking
      // straight after entering can land before any onMouseMove fires,
      // missing the anchor entirely and starting a node drag instead.
      onMouseEnter={updateActiveSide}
      onMouseMove={updateActiveSide}
      onMouseLeave={() => applyAnchorSide(null)}
      onMouseDown={onMouseDownNode}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      {showMiniToolbar ? (
        <NodeMiniToolbar
          kind={
            node.type === "text"
              ? "text"
              : node.type === "group"
                ? "group"
                : "file"
          }
          onRemove={onRemove}
          onSetColor={onSetColor}
          onZoomTo={onZoomTo}
          onEdit={
            // Text + group are always editable in place. File nodes only
            // get the Edit affordance when they reference an editable
            // markdown note — `.base` (and other non-markdown embeds)
            // can't be flipped to source mode in the canvas embed, so
            // we drop the button entirely instead of showing a no-op.
            node.type === "text" || node.type === "group"
              ? onEnterEdit
              : node.type === "file" && isInlineEditableFile(node.file)
                ? onEnterEdit
                : undefined
          }
          onAlign={onAlign}
          onSetBackground={onSetBackground}
        />
      ) : null}

      <CardBody
        node={node}
        editing={editing}
        onTextChange={onTextChange}
        onEditBlur={onEditBlur}
      />

      {/* Connection anchor — one at a time, on the side nearest the
          cursor. Always mounted (display toggled imperatively via the
          ref) so cursor moves never trigger a React re-render of the
          card or its embedded body. `z-10` stacks it above the edge
          resize strips so clicking the anchor starts a CONNECT
          instead of a resize when the card is selected. */}
      <div
        ref={anchorRef}
        style={{ display: "none" }}
        className={ANCHOR_BASE_CLASS}
        onMouseDown={(e) => {
          const side = activeSideRef.current;
          if (side) onAnchorMouseDown(e, side);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      />


      {/* Resize handles — 4 corners + 4 edge midpoints, shown only when
          this card is the active selection. Mirrors Obsidian's Canvas which
          lets the user grab any side or corner to enlarge / shrink the
          card. Corners get a small accent square; edges are invisible
          but pick up the matching `*-resize` cursor over a thin strip. */}
      {selected ? (
        <>
          {/* Corner handles — visible accent squares */}
          <div
            className="absolute -top-1 -left-1 w-3 h-3 rounded-sm bg-obs-accent/80 cursor-nw-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "nw")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from top-left"
          />
          <div
            className="absolute -top-1 -right-1 w-3 h-3 rounded-sm bg-obs-accent/80 cursor-ne-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "ne")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from top-right"
          />
          <div
            className="absolute -bottom-1 -left-1 w-3 h-3 rounded-sm bg-obs-accent/80 cursor-sw-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "sw")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from bottom-left"
          />
          <div
            className="absolute -bottom-1 -right-1 w-3 h-3 rounded-sm bg-obs-accent/80 cursor-se-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "se")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from bottom-right"
          />
          {/* Edge handles — thin invisible strips. `inset` keeps them clear
              of the corner squares so the cursor flips reliably as the
              user moves between an edge and a corner. The connection
              anchor circle (rendered above) stacks on top via `z-10`,
              so clicks at the anchor midpoint trigger a CONNECT, not
              a resize — these strips only catch clicks on the rest of
              the edge. */}
          <div
            className="absolute -top-1 left-2 right-2 h-2 cursor-n-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "n")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from top"
          />
          <div
            className="absolute -bottom-1 left-2 right-2 h-2 cursor-s-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "s")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from bottom"
          />
          <div
            className="absolute -left-1 top-2 bottom-2 w-2 cursor-w-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "w")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from left"
          />
          <div
            className="absolute -right-1 top-2 bottom-2 w-2 cursor-e-resize"
            onMouseDown={(e) => onResizeMouseDown(e, "e")}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label="Resize from right"
          />
        </>
      ) : null}
    </div>
  );
}

type BodyProps = {
  node: CanvasNode;
  editing: boolean;
  onTextChange: (text: string) => void;
  onEditBlur: () => void;
};

function CardBody({ node, editing, onTextChange, onEditBlur }: BodyProps) {
  switch (node.type) {
    case "text":
      return (
        <TextBody
          text={node.text}
          editing={editing}
          onChange={onTextChange}
          onBlur={onEditBlur}
        />
      );
    case "file":
      return (
        <FileBody
          file={node.file}
          subpath={node.subpath}
          editing={editing && isInlineEditableFile(node.file)}
          onEditBlur={onEditBlur}
        />
      );
    case "link":
      return <LinkBody url={node.url} />;
    case "group":
      return (
        <GroupLabelBody
          label={node.label ?? ""}
          editing={editing}
          onChange={onTextChange}
          onBlur={onEditBlur}
        />
      );
  }
}

function GroupLabelBody({
  label,
  editing,
  onChange,
  onBlur,
}: {
  label: string;
  editing: boolean;
  onChange: (next: string) => void;
  onBlur: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      ref.current.select();
    }
  }, [editing]);
  // Hovers above the group rect, mimicking the reference. In edit mode it
  // becomes a small inline input; otherwise it's read-only text.
  const wrapClass =
    "absolute -top-5 left-2 text-[11px] uppercase tracking-wide text-obs-textFaint";
  if (editing) {
    return (
      <TitleContextMenu targetRef={ref}>
        <input
          ref={ref}
          className={`${wrapClass} bg-obs-bgAlt rounded px-1 outline-none border border-obs-accent/50`}
          value={label}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape" || e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            }
            e.stopPropagation();
          }}
          aria-label="Group label"
        />
      </TitleContextMenu>
    );
  }
  return label ? (
    <div className={wrapClass} style={{ pointerEvents: "none" }}>
      {label}
    </div>
  ) : null;
}

type TextBodyProps = {
  text: string;
  editing: boolean;
  onChange: (t: string) => void;
  onBlur: () => void;
};

function TextBody({ text, editing, onChange, onBlur }: TextBodyProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing && ref.current) {
      // Park the caret at the START of the text and DON'T select-all.
      // The previous `.select()` highlighted the entire card body the
      // instant the user clicked the edit (✎) action, so a stray
      // keypress would wipe the existing text. Obsidian's canvas drops
      // the caret at position 0 instead, leaving the content intact
      // until the user explicitly selects or types into it.
      ref.current.focus();
      ref.current.setSelectionRange(0, 0);
    }
  }, [editing]);

  if (editing) {
    return (
      <TitleContextMenu targetRef={ref}>
        <textarea
          ref={ref}
          className="w-full h-full bg-transparent text-obs-textNormal text-[13px] p-3 outline-none resize-none"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          // Block the canvas's right-click handler so the textarea owns the
          // contextmenu event — the TitleContextMenu wrapper then renders our
          // own short Cut/Copy/Paste/Paste-as-text surface in place of the
          // bloated macOS menu (Look Up, Translate, Writing Tools, etc.).
          onContextMenu={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // Escape exits edit mode; Enter inserts newlines normally. We
            // stop the event in BOTH propagation AND any sibling listeners
            // attached to the same target so canvas-level Delete/undo
            // shortcuts can never fire while typing inside the card —
            // important for Cmd+Z, where a leaked window-level handler
            // would race the browser's native textarea undo and leak
            // serialized canvas snapshots into this textarea's buffer.
            if (e.key === "Escape") {
              e.preventDefault();
              (e.target as HTMLTextAreaElement).blur();
            }
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation?.();
          }}
        />
      </TitleContextMenu>
    );
  }
  return (
    <div className="w-full h-full text-obs-textNormal text-[13px] p-3 whitespace-pre-wrap overflow-hidden break-words">
      {text}
    </div>
  );
}

function FileBody({
  file,
  subpath,
  editing = false,
  onEditBlur,
}: {
  file: string;
  subpath?: string;
  editing?: boolean;
  onEditBlur?: () => void;
}) {
  // Fetch the vault index, find the item by path, then fetch its detail
  // by id. SWR caches both globally, so multiple cards referencing the
  // same file share a single network round-trip.
  //
  // Tame the auto-revalidation: when the user is interacting with an
  // embedded BasesView (filter popover open, in-flight sort change,
  // new-record draft, …) a focus-driven revalidation rebuilds the
  // table mid-gesture and feels like the card just "refreshed" and
  // lost the user's spot. The interactive PATCH endpoints (filters,
  // sort, view, new record, etc.) already mutate the cache explicitly,
  // so we don't need passive revalidation to stay current — every
  // committed change auto-saves and gets reflected; the cache only
  // needs to be refreshed when something OUTSIDE this card writes to
  // the same file (handled by the cross-window save bus).
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const item = items?.find((i) => i.path === file);
  const { data: detail } = useSWR<ItemDetail>(
    item ? `/api/vault/items/${item.id}` : null,
    fetcher,
    {
      revalidateOnFocus: false,
      revalidateIfStale: false,
      revalidateOnReconnect: false,
      dedupingInterval: 10_000,
    },
  );

  // Strip frontmatter so the user doesn't see raw `---\ntags: ...\n---`
  // text — reading view shows content, not the YAML block.
  const parsed = useMemo(
    () => parseFrontmatter(detail?.content ?? ""),
    [detail?.content],
  );

  // Inline source-edit mode for markdown file embeds. Triggered by the
  // Edit affordance on the mini-toolbar (CanvasView setEditingId). We
  // edit the YAML body only — the frontmatter prefix is re-attached on
  // save so properties stay intact. Save runs on blur OR on Esc; the
  // canvas's background-mousedown handler also clears editingId, which
  // fires onEditBlur via NodeCard's onEditBlur callback so a click
  // outside the card persists the change naturally.
  const yamlPrefix = useMemo(() => {
    const raw = detail?.content ?? "";
    return raw.slice(0, raw.length - parsed.body.length);
  }, [detail?.content, parsed.body]);
  const [draft, setDraft] = useState<string>(parsed.body);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const lastSeenBodyRef = useRef<string>(parsed.body);
  const editingRef = useRef(editing);
  useEffect(() => {
    // When the source body changes from SWR and we're not editing,
    // adopt it. While editing we keep the user's in-progress draft.
    if (!editingRef.current && parsed.body !== lastSeenBodyRef.current) {
      lastSeenBodyRef.current = parsed.body;
      setDraft(parsed.body);
    }
  }, [parsed.body]);
  useEffect(() => {
    if (editing && !editingRef.current) {
      // Entering edit mode: seed draft from the latest body.
      setDraft(parsed.body);
      lastSeenBodyRef.current = parsed.body;
    }
    editingRef.current = editing;
  }, [editing, parsed.body]);

  const { mutate } = useSWRConfig();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Focus + place cursor at position 0 when entering edit mode. Matches
  // the text-card edit gesture's "no select-all" behavior.
  useEffect(() => {
    if (!editing) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(0, 0);
  }, [editing]);

  async function commitEdit() {
    if (!item) {
      onEditBlur?.();
      return;
    }
    const nextBody = draftRef.current;
    if (nextBody === parsed.body) {
      onEditBlur?.();
      return;
    }
    const nextContent = yamlPrefix + nextBody;
    try {
      await mutationFetcher(`/api/vault/items/${item.id}`, {
        arg: { content: nextContent },
        method: "PATCH",
      });
      await mutate(`/api/vault/items/${item.id}`);
      lastSeenBodyRef.current = nextBody;
    } catch {
      // Swallow — the textarea keeps the user's draft if the PATCH fails
      // so they can retry without losing what they typed. Surfacing a
      // modal inside an embedded card would be jarring.
    } finally {
      onEditBlur?.();
    }
  }

  return (
    <div className="w-full h-full flex flex-col text-obs-textNormal overflow-hidden">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.06] text-[12px] text-obs-textMuted">
        <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
        <span className="truncate">
          {file || "Untitled"}
          {subpath ? <span className="text-obs-textFaint">{subpath}</span> : null}
        </span>
      </div>
      <div
        className="flex-1 overflow-auto p-3 prose prose-invert prose-sm max-w-none text-obs-textNormal [&_a]:text-obs-accent [&_code]:bg-white/[0.06] [&_code]:px-1 [&_code]:rounded [&_h1]:text-[20px] [&_h2]:text-[17px] [&_h3]:text-[15px] [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
        // Allow the body itself to receive wheel events for internal
        // scrolling without the canvas wrap's pan/zoom handler eating
        // them. The canvas only scrolls when wheels happen on empty
        // surface; here we want the markdown to be readable inside the
        // card box.
        onWheel={(e) => e.stopPropagation()}
        // Let interactive elements inside an embedded note (wikilinks,
        // external links, tag chips, table action buttons, view picker,
        // Bases dropdowns, etc.) actually fire instead of being eaten by
        // the card's node-drag handler.
        //
        // BUBBLE phase (not capture) is critical here: the target
        // button/anchor must fire its OWN onClick / onMouseDown first;
        // we then stopPropagation on the way back up so the outer
        // card's `onMouseDown={onMouseDownNode}` (also bubble) never
        // sees the event and doesn't start a node drag or steal focus.
        // Using capture phase here would suppress the target handler
        // and break every link inside the embed (QA round 3 follow-up).
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target &&
            target.closest(
              "a, button, input, textarea, select, [contenteditable='true'], [role='button'], [role='menuitem'], [role='listbox'], [role='option'], [data-canvas-interactive='true']",
            )
          ) {
            e.stopPropagation();
          }
        }}
        onClick={(e) => {
          // Wikilink chips fire on click, not mousedown — same target
          // filter so they navigate without selecting / dragging the
          // surrounding card.
          const target = e.target as HTMLElement | null;
          if (
            target &&
            target.closest(
              "a, button, [role='button'], [role='menuitem'], [role='option'], [data-canvas-interactive='true']",
            )
          ) {
            e.stopPropagation();
          }
        }}
        onDoubleClick={(e) => {
          // Prevent the card-level double-click (canvas's "edit text
          // body" gesture) from swallowing dblclick on interactive
          // elements inside the embed.
          const target = e.target as HTMLElement | null;
          if (
            target &&
            target.closest(
              "a, button, input, textarea, [role='button'], [data-canvas-interactive='true']",
            )
          ) {
            e.stopPropagation();
          }
        }}
      >
        {editing && item?.kind === "markdown" && typeof detail?.content === "string" ? (
          // Inline source-edit textarea. Resizes with the card via
          // `w-full h-full`; the surrounding scroll wrap handles overflow.
          // Esc commits + exits; blur commits too (covers click-outside).
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commitEdit()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                void commitEdit();
              }
            }}
            className={
              "w-full h-full resize-none bg-transparent outline-none " +
              "text-obs-textNormal text-[13px] leading-relaxed font-mono " +
              "placeholder:text-obs-textFaint"
            }
            placeholder="Empty note"
            spellCheck={false}
          />
        ) : item?.kind === "markdown" && typeof detail?.content === "string" ? (
          // Mirror EditorPane's reading view: remarkGfm for tables / task
          // lists, plus paragraph/list/cell overrides that turn Obsidian's
          // `![[X]]` embed and `[[X]]` wikilink syntax into proper
          // components instead of raw text. Reuses the project's existing
          // renderWithEmbeds + renderWithWikilinks helpers.
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              p({ children, ...props }) {
                const withEmbeds = renderWithEmbeds(children, items);
                if (withEmbeds !== null) return <>{withEmbeds}</>;
                const withWiki = renderWithWikilinks(children);
                return <p {...props}>{withWiki ?? children}</p>;
              },
              li({ children, ...props }) {
                const withWiki = renderWithWikilinks(children);
                return <li {...props}>{withWiki ?? children}</li>;
              },
              td({ children, ...props }) {
                const withWiki = renderWithWikilinks(children);
                return <td {...props}>{withWiki ?? children}</td>;
              },
            }}
          >
            {parsed.body}
          </ReactMarkdown>
        ) : item?.kind === "base" && typeof detail?.content === "string" ? (
          // .base files render as live Bases table views — same component
          // EditorPane uses, dropped into the canvas embed surface. Pass
          // `itemId` + `expectedUpdatedAt` so the embedded toolbar (Filter /
          // Sort / Properties / Limit / New) is writable — without these
          // the Bases table inside a canvas card was rendering read-only,
          // so the user couldn't access or interact with base card data
          // from Canvas (bug 99).
          <BasesView
            source={detail.content}
            title={item.name}
            itemId={item.id}
            expectedUpdatedAt={detail.updated_at}
          />
        ) : null}
      </div>
    </div>
  );
}

// Allow only http(s) and mailto: links — anything else (javascript:, data:,
// etc.) renders as inert text so a malicious canvas can't execute via href.
const SAFE_URL_RE = /^(https?:\/\/|mailto:)/i;
function sanitizeUrl(url: string): string | null {
  const trimmed = url.trim();
  return SAFE_URL_RE.test(trimmed) ? trimmed : null;
}

function LinkBody({ url }: { url: string }) {
  const safeUrl = sanitizeUrl(url);
  return (
    <div className="w-full h-full flex flex-col text-obs-textNormal overflow-hidden">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.06] text-[12px] text-obs-textMuted">
        <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
        {safeUrl ? (
          <a
            className="truncate text-obs-accent hover:underline"
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {url}
          </a>
        ) : (
          <span className="truncate text-obs-textMuted">{url || ""}</span>
        )}
      </div>
    </div>
  );
}
