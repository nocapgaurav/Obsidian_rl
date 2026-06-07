"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  PanelTopOpen,
  Search,
} from "lucide-react";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { useNoteDraft } from "@/hooks/useNoteDraft";
import { parseHeadings, type Heading } from "@/lib/parseHeadings";
import type { VaultItem } from "../types";
import { scrollEditorToHeadingIndex } from "./scrollEditor";
import { EmptyState, PanelToolbar, SearchBar, railBtn, railBtnActive } from "./shared";

type OutlineNode = {
  heading: Heading;
  children: OutlineNode[];
};

// Build a nested tree out of the flat heading list. Each heading owns the
// headings whose level is strictly greater than its own, until we encounter
// another heading at the same or shallower level. The algorithm is forgiving
// — an H3 with no H2 parent becomes a top-level root, which mirrors how real
// Obsidian's outline displays orphan headings.
function buildOutlineTree(headings: Heading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  for (const h of headings) {
    const node: OutlineNode = { heading: h, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].heading.level >= h.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }
  return roots;
}

// Filter the tree by `query` (case-insensitive substring on heading text).
// A node is kept if its own text matches OR any descendant matches — this
// preserves the path to every match so the user can navigate to it.
function filterOutlineTree(nodes: OutlineNode[], query: string): OutlineNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return nodes;
  const keep = (n: OutlineNode): OutlineNode | null => {
    const selfMatch = n.heading.text.toLowerCase().includes(needle);
    const filteredChildren: OutlineNode[] = [];
    for (const c of n.children) {
      const kept = keep(c);
      if (kept) filteredChildren.push(kept);
    }
    if (selfMatch || filteredChildren.length > 0) {
      return { heading: n.heading, children: filteredChildren };
    }
    return null;
  };
  const out: OutlineNode[] = [];
  for (const n of nodes) {
    const kept = keep(n);
    if (kept) out.push(kept);
  }
  return out;
}

// Collect indices of every node that has children — used by the "collapse
// all" toolbar button to flip the global open/closed state in one shot.
function collectFoldableIndices(nodes: OutlineNode[]): number[] {
  const out: number[] = [];
  const walk = (ns: OutlineNode[]) => {
    for (const n of ns) {
      if (n.children.length > 0) {
        out.push(n.heading.index);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

// Range = [start, end) in source-line coordinates. A section is the heading
// line plus every line under it until the next heading at the same OR shallower
// level (smaller `level` value), matching how Obsidian groups sections.
function sectionRange(
  headings: Heading[],
  index: number,
  totalLines: number,
): [number, number] {
  const head = headings[index];
  for (let i = index + 1; i < headings.length; i++) {
    if (headings[i].level <= head.level) {
      return [head.line, headings[i].line];
    }
  }
  return [head.line, totalLines];
}

// Swap two non-overlapping ranges in a line array. Assumes the caller has
// normalized so `first.start < second.start`.
function swapSections(
  lines: string[],
  first: [number, number],
  second: [number, number],
): string[] {
  const [a, b] = first;
  const [c, d] = second;
  return [
    ...lines.slice(0, a),
    ...lines.slice(c, d),
    ...lines.slice(b, c),
    ...lines.slice(a, b),
    ...lines.slice(d),
  ];
}

function findVisibleEditor(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  // Match any rendered editor surface (Live = .ProseMirror, Reading = <article>),
  // but exclude <textarea> since it can't host child heading elements.
  const eds = document.querySelectorAll<HTMLElement>(
    '[data-obs-editor="true"]:not([hidden]):not(textarea)',
  );
  return eds[eds.length - 1] ?? null;
}

// Per-indent-level horizontal step (pixels). Mirrors FileList.tsx's folder
// tree (12px) so the file explorer and outline read at the same scale.
const INDENT_STEP = 12;
const ROW_INDENT_BASE = 4;

export function OutlinePanel({
  activeItemId,
  onSelectHeading,
}: {
  activeItemId: number | null;
  onSelectHeading?: (heading: { index: number; line: number }) => void;
}) {
  const itemKey = activeItemId ? `/api/vault/items/${activeItemId}` : null;
  const { data } = useSWR<VaultItem & { content?: string | null }>(
    itemKey,
    fetcher,
  );
  const { mutate } = useSWRConfig();
  // Live draft from the editor wins when present — gives us instant
  // outline updates without waiting for autosave to round-trip the server.
  const liveDraft = useNoteDraft(activeItemId);
  const content = liveDraft ?? data?.content ?? "";
  const isMarkdown = data ? data.kind === "markdown" : true;

  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [autoScroll, setAutoScroll] = useState(false);
  const [activeHeadingIdx, setActiveHeadingIdx] = useState<number | null>(null);
  // Heading indices whose subtree is currently folded. Defaults to empty —
  // everything is expanded on first load and on every note switch.
  const [collapsedIdxs, setCollapsedIdxs] = useState<Set<number>>(new Set());

  // Drag-to-reorder state. Tracked by stable `heading.index`, not array
  // position, so filtering and folding don't break in-flight drags.
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const headings = useMemo(() => parseHeadings(content), [content]);
  const tree = useMemo(() => buildOutlineTree(headings), [headings]);
  const filteredTree = useMemo(
    () => filterOutlineTree(tree, search),
    [tree, search],
  );

  // Reset all transient state when the active note changes — matches real
  // Obsidian, where fold state and active highlight are per-note.
  useEffect(() => {
    setSearch("");
    setActiveHeadingIdx(null);
    setCollapsedIdxs(new Set());
    setAllCollapsedLatch(false);
    setDragIdx(null);
    setDropIdx(null);
  }, [activeItemId]);

  const toggleFold = (idx: number) => {
    setCollapsedIdxs((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const foldableIndices = useMemo(() => collectFoldableIndices(tree), [tree]);
  // Latched "all collapsed" state. With foldable headings, the icon mirrors
  // the real fold state. Without any foldable headings (e.g. a fresh note
  // with one H1 or just prose), the latch alone flips the chevron each click
  // so the user gets feedback — otherwise the button looks unresponsive
  // (bug 74 in QA). Same pattern as FileList.tsx's `allExpandedLatch`.
  const [allCollapsedLatch, setAllCollapsedLatch] = useState(false);
  const allCollapsed =
    foldableIndices.length > 0
      ? foldableIndices.every((i) => collapsedIdxs.has(i))
      : allCollapsedLatch;

  const toggleCollapseAll = () => {
    const next = !allCollapsed;
    setAllCollapsedLatch(next);
    if (next) {
      setCollapsedIdxs(new Set(foldableIndices));
    } else {
      setCollapsedIdxs(new Set());
    }
  };

  // Auto-scroll: watch the visible editor's scroll position and highlight the
  // outline row for the nearest heading above the viewport top.
  useEffect(() => {
    if (!autoScroll || headings.length === 0) return;
    const editor = findVisibleEditor();
    if (!editor) return;

    const scrollContainer = (() => {
      let node: HTMLElement | null = editor;
      while (node && node !== document.body) {
        const overflow = window.getComputedStyle(node).overflowY;
        if (overflow === "auto" || overflow === "scroll") return node;
        node = node.parentElement;
      }
      return window;
    })();

    const recompute = () => {
      const headingEls = editor.querySelectorAll<HTMLElement>(
        "h1, h2, h3, h4, h5, h6",
      );
      const editorRect = editor.getBoundingClientRect();
      const cutoff = editorRect.top + 80;
      let active: number | null = null;
      for (let i = 0; i < headingEls.length; i++) {
        const r = headingEls[i].getBoundingClientRect();
        if (r.top <= cutoff) active = i;
        else break;
      }
      setActiveHeadingIdx(active);
    };

    recompute();
    const target = scrollContainer as EventTarget;
    target.addEventListener("scroll", recompute, { passive: true });
    window.addEventListener("resize", recompute);
    return () => {
      target.removeEventListener("scroll", recompute);
      window.removeEventListener("resize", recompute);
    };
  }, [autoScroll, headings, activeItemId]);

  // When auto-scroll highlights a heading off-screen in the outline, gently
  // scroll the outline so the row is visible.
  useEffect(() => {
    if (!autoScroll || activeHeadingIdx === null || !listRef.current) return;
    const li = listRef.current.querySelector<HTMLElement>(
      `[data-heading-idx="${activeHeadingIdx}"]`,
    );
    if (li) li.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [autoScroll, activeHeadingIdx]);

  const handleClickHeading = (h: Heading) => {
    setActiveHeadingIdx(h.index);
    if (onSelectHeading) {
      onSelectHeading({ index: h.index, line: h.line });
    } else {
      scrollEditorToHeadingIndex(h.index, h.line);
    }
  };

  const reorder = async (fromIndex: number, toIndex: number) => {
    if (
      !activeItemId ||
      !content ||
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= headings.length ||
      toIndex >= headings.length
    ) {
      return;
    }
    const lines = content.split("\n");
    const a = sectionRange(headings, fromIndex, lines.length);
    const b = sectionRange(headings, toIndex, lines.length);
    if (
      (a[0] >= b[0] && a[0] < b[1]) ||
      (b[0] >= a[0] && b[0] < a[1])
    ) {
      return;
    }
    const [first, second] = a[0] < b[0] ? [a, b] : [b, a];
    const newLines = swapSections(lines, first, second);
    const newContent = newLines.join("\n");

    mutate(itemKey, { ...(data ?? {}), content: newContent } as VaultItem & {
      content: string;
    }, { revalidate: false });
    try {
      await mutationFetcher<VaultItem, { content: string }>(
        `/api/vault/items/${activeItemId}`,
        { arg: { content: newContent }, method: "PATCH" },
      );
      mutate(itemKey);
    } catch (err) {
      console.error("Outline reorder failed:", err);
      mutate(itemKey);
    }
  };

  // Per-level font weight nudges the visual hierarchy without rendering
  // literal `#` glyphs (real Obsidian doesn't show them).
  const levelWeight = (level: number): string => {
    if (level === 1) return "font-medium";
    return "font-normal";
  };

  const renderNode = (node: OutlineNode, depth: number) => {
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsedIdxs.has(node.heading.index);
    const isActive = activeHeadingIdx === node.heading.index;
    const isDragging = dragIdx === node.heading.index;
    const isDropTarget =
      dropIdx === node.heading.index && dragIdx !== node.heading.index;

    return (
      <li
        key={`${node.heading.line}-${node.heading.index}`}
        data-heading-idx={node.heading.index}
        className={isDropTarget ? "border-t-2 border-obs-accent" : ""}
      >
        <div
          className="relative flex items-center gap-0.5 pr-1"
          style={{ paddingLeft: `${depth * INDENT_STEP + ROW_INDENT_BASE}px` }}
          draggable
          onDragStart={(e) => {
            setDragIdx(node.heading.index);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", String(node.heading.index));
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (dropIdx !== node.heading.index) setDropIdx(node.heading.index);
          }}
          onDragLeave={() => {
            if (dropIdx === node.heading.index) setDropIdx(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragIdx !== null && dragIdx !== node.heading.index) {
              void reorder(dragIdx, node.heading.index);
            }
            setDragIdx(null);
            setDropIdx(null);
          }}
          onDragEnd={() => {
            setDragIdx(null);
            setDropIdx(null);
          }}
        >
          {/* Indent guides: one vertical 1px line per ancestor level. */}
          {Array.from({ length: depth }).map((_, i) => (
            <span
              key={i}
              aria-hidden
              className="absolute top-0 bottom-0 w-px bg-white/[0.08] pointer-events-none"
              style={{ left: `${i * INDENT_STEP + ROW_INDENT_BASE + 6}px` }}
            />
          ))}
          {/* Chevron column — always occupies space, only visible when foldable. */}
          <button
            type="button"
            aria-label={isCollapsed ? "Expand section" : "Collapse section"}
            className="w-4 h-4 flex items-center justify-center text-obs-textFaint hover:text-obs-textNormal shrink-0"
            style={{ visibility: hasChildren ? "visible" : "hidden" }}
            onClick={(e) => {
              e.stopPropagation();
              toggleFold(node.heading.index);
            }}
          >
            <ChevronRight
              className={`w-3 h-3 transition-transform ${isCollapsed ? "" : "rotate-90"}`}
              strokeWidth={2}
            />
          </button>
          {/* Heading text row. */}
          <button
            type="button"
            onClick={() => handleClickHeading(node.heading)}
            title={node.heading.text}
            className={`flex-1 min-w-0 text-left truncate rounded px-1 py-0.5 focus:outline-none ${levelWeight(
              node.heading.level,
            )} ${
              isActive
                ? "bg-white/[0.067] text-obs-textNormal"
                : "text-obs-textMuted hover:bg-white/[0.04] hover:text-obs-textNormal"
            } ${isDragging ? "opacity-40" : ""}`}
          >
            {node.heading.text}
          </button>
        </div>
        {hasChildren && !isCollapsed ? (
          <ul className="space-y-0.5">
            {node.children.map((c) => renderNode(c, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  };

  // Body branches: blank for no-file and non-markdown (match Obsidian), the
  // empty-state message only when the markdown note genuinely has no headings.
  const renderBody = () => {
    if (activeItemId == null) return null;
    if (data && !isMarkdown) return null;
    if (filteredTree.length === 0) {
      return <EmptyState>No headings found.</EmptyState>;
    }
    return (
      <ul ref={listRef} className="space-y-0.5">
        {filteredTree.map((n) => renderNode(n, 0))}
      </ul>
    );
  };

  return (
    <>
      <PanelToolbar>
        <button
          className={searchOpen ? railBtnActive : railBtn}
          aria-label="Show search filter"
          title="Show search filter"
          aria-pressed={searchOpen}
          onClick={() => setSearchOpen((v) => !v)}
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <button
          className={autoScroll ? railBtnActive : railBtn}
          aria-label="Auto-scroll with cursor"
          title="Auto-scroll with cursor"
          aria-pressed={autoScroll}
          onClick={() => setAutoScroll((v) => !v)}
        >
          <PanelTopOpen className="w-[18px] h-[18px]" strokeWidth={1.5} />
        </button>
        <button
          className={allCollapsed ? railBtnActive : railBtn}
          aria-label={allCollapsed ? "Expand all" : "Collapse all"}
          title={allCollapsed ? "Expand all" : "Collapse all"}
          aria-pressed={allCollapsed}
          // Always interactive (matches Obsidian — the button stays enabled
          // even on outlines that have nothing to fold; clicking it is a
          // silent no-op when there are no foldable headings).
          onClick={toggleCollapseAll}
        >
          {allCollapsed ? (
            <ChevronsUpDown className="w-[18px] h-[18px]" strokeWidth={1.5} />
          ) : (
            <ChevronsDownUp className="w-[18px] h-[18px]" strokeWidth={1.5} />
          )}
        </button>
      </PanelToolbar>
      {searchOpen ? <SearchBar value={search} onChange={setSearch} /> : null}
      <div className="flex-1 overflow-y-auto p-3 text-[13px]">
        {renderBody()}
      </div>
    </>
  );
}
