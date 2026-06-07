"use client";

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
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

// Obsidian callout type → icon. Colors are driven entirely from CSS in
// globals.css (`.callout[data-callout="..."]`), so the rendered DOM matches
// Obsidian's own structure (`.callout`, `.callout-title`, `.callout-icon`,
// `.callout-title-inner`, `.callout-content`) and inherits its variables.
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

const CALLOUT_RE = /^\[!([a-zA-Z]+)\]([-+]?)\s*(.*?)(?:\n|$)/;

const capitalize = (s: string) =>
  s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1).toLowerCase();

/**
 * Custom ReactMarkdown blockquote renderer that recognises Obsidian's callout
 * syntax (`> [!TYPE] title\n> body`). The blockquote's first paragraph holds
 * the literal `[!TYPE] title\nbody…` text — we strip the `[!TYPE]` prefix off
 * the front and rebuild the children inside the standard Obsidian DOM shape
 * (`.callout > .callout-title + .callout-content`) so the matching CSS in
 * `globals.css` paints it. Non-callout blockquotes fall through to a plain
 * `<blockquote>` so ordinary quotes keep their styling.
 */
export function CalloutBlockquote({ children }: { children?: ReactNode }) {
  const childArray = Children.toArray(children).filter(
    (c) => !(typeof c === "string" && c.trim() === ""),
  );
  const firstP = childArray.find(
    (c): c is ReactElement<{ children: ReactNode }> =>
      isValidElement(c) && (c as ReactElement).type === "p",
  );
  if (!firstP) return <blockquote>{children}</blockquote>;

  const pChildren = Children.toArray(firstP.props.children);
  const firstText = pChildren[0];
  if (typeof firstText !== "string") {
    return <blockquote>{children}</blockquote>;
  }

  const match = firstText.match(CALLOUT_RE);
  if (!match) return <blockquote>{children}</blockquote>;

  const [fullMatch, rawType, , titleHead] = match;
  const type = (rawType ?? "").toLowerCase();
  const Icon = TYPE_ICONS[type] ?? FileText;
  const title = (titleHead ?? "").trim() || capitalize(type);

  // The first text chunk minus the consumed `[!TYPE] title\n` prefix. Often
  // empty when the title fits on its own line; otherwise carries the body
  // text that markdown-it glued onto the first paragraph.
  const remainingFirstText = firstText.slice(fullMatch.length);

  const contentChildren: ReactNode[] = [];
  if (remainingFirstText.length > 0 || pChildren.length > 1) {
    contentChildren.push(
      <p key="first-p">
        {remainingFirstText}
        {pChildren.slice(1)}
      </p>,
    );
  }
  for (const c of childArray) {
    if (c !== firstP) contentChildren.push(c);
  }

  return (
    <div className="callout" data-callout={type}>
      <div className="callout-title">
        <div className="callout-icon">
          <Icon className="svg-icon" strokeWidth={2} />
        </div>
        <div className="callout-title-inner">{title}</div>
      </div>
      <div className="callout-content">{contentChildren}</div>
    </div>
  );
}
