"use client";

import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Check,
  ClipboardList,
  FileText,
  Flame,
  HelpCircle,
  Info,
  List,
  Pencil,
  Quote,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";

const TYPE_ICONS: Record<string, LucideIcon> = {
  note: Pencil,
  abstract: ClipboardList,
  summary: ClipboardList,
  tldr: ClipboardList,
  info: Info,
  todo: CheckCircle2,
  tip: Flame,
  hint: Flame,
  important: Flame,
  success: Check,
  check: Check,
  done: Check,
  question: HelpCircle,
  help: HelpCircle,
  faq: HelpCircle,
  warning: AlertTriangle,
  caution: AlertTriangle,
  attention: AlertTriangle,
  failure: X,
  fail: X,
  missing: X,
  danger: Zap,
  error: Zap,
  bug: Bug,
  example: List,
  quote: Quote,
  cite: Quote,
};

const CALLOUT_RE = /^\[!([a-zA-Z]+)\][-+]?\s*(.*?)(?:\n|$)/;

const capitalize = (s: string) =>
  s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1).toLowerCase();

/**
 * TipTap NodeView for the `blockquote` node. Peeks at the rendered text
 * content; when it starts with the Obsidian callout marker (`[!type] title`),
 * the wrapper switches from `<blockquote>` to the styled callout shell so the
 * box paints WHILE the user is still editing in Live preview. The marker line
 * and the body remain inside a single `NodeViewContent` (the editable
 * surface) — we can't easily strip the `[!type] ` prefix from view without
 * breaking ProseMirror's positions, but a `data-callout-title-line` attribute
 * on the wrapper lets the CSS hide / restyle that line in place.
 */
export function CalloutBlockquoteNodeView({ node }: NodeViewProps) {
  const text = node.textContent;
  const match = text.match(CALLOUT_RE);
  // Keep the wrapper element STABLE (`<blockquote>`) regardless of whether
  // the callout marker is present. Swapping the root tag mid-type
  // (`<blockquote>` ↔ `<div>`) forces React to remount the NodeView, which
  // drops ProseMirror's selection — the visible symptom is the caret
  // jumping out of the blockquote up to the paragraph above as soon as the
  // user finishes typing `[!type]`. With a fixed wrapper we just toggle
  // classes / data attributes to switch between the plain-quote styling
  // and the callout box.
  const type = match ? (match[1] ?? "").toLowerCase() : "";
  const title = match
    ? (match[2] ?? "").trim() || capitalize(type)
    : "";
  const Icon = match ? TYPE_ICONS[type] ?? FileText : null;

  return (
    <NodeViewWrapper
      as="blockquote"
      className={match ? "callout" : undefined}
      data-callout={match ? type : undefined}
    >
      {match && Icon ? (
        // Static title row painted alongside the editable content. Set
        // contentEditable=false so the cursor can't get stuck inside it;
        // the `[!type] title` text in the first paragraph of the content
        // area is what the user actually edits.
        <div className="callout-title" contentEditable={false}>
          <div className="callout-icon">
            <Icon className="svg-icon" strokeWidth={2} />
          </div>
          <div className="callout-title-inner">{title}</div>
        </div>
      ) : null}
      <NodeViewContent className={match ? "callout-content" : undefined} />
    </NodeViewWrapper>
  );
}
