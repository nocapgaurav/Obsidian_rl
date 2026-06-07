"use client";

import { isValidElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronRight as ChevronRightIcon,
  ChevronUp,
  CloudOff,
  MoreHorizontal,
  Pencil,
  X,
} from "lucide-react";
import {
  AlignLeft,
  Bold,
  BookOpen as BookOpenIcon,
  Bookmark as BookmarkIcon,
  Check,
  CircleDashed,
  CircleHelp,
  ClipboardCopy,
  ClipboardPaste,
  ClipboardType,
  Code,
  Copy as CopyIcon,
  Database,
  ExternalLink,
  FilePenLine,
  FilePlus,
  FileText,
  Folder,
  GitBranch,
  GitMerge,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  History,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  MessageCircleWarning,
  MessageSquare,
  Minus,
  Pilcrow,
  Plus as PlusIcon,
  Quote,
  RemoveFormatting,
  Replace as ReplaceIcon,
  Scissors,
  Search as SearchIcon,
  Sigma,
  SplitSquareHorizontal,
  SplitSquareVertical,
  SquareAsterisk,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Type as TypeIcon,
} from "lucide-react";
import {
  ArrowUpRight,
  BacklinksIcon,
  CirclePlus,
  Clipboard as ClipboardAppIcon,
  Code2,
  FileDown,
  FileSearch,
  FolderTree,
  Link as LinkAppIcon,
  PenLine,
  PictureInPicture2,
  SplitDownIcon,
  SplitRightIcon,
} from "@/components/icons/AppIcons";
import { ApiError, fetcher, mutationFetcher } from "@/lib/fetcher";
import { isExternalUrl } from "@/lib/externalLinks";
import { validateFileName } from "@/lib/fileNameValidation";
import { noteDraftStore } from "@/lib/noteDraftStore";
import {
  setFindMode as setFindModeStore,
  setFindQuery as setFindQueryStore,
  setReplaceQuery as setReplaceQueryStore,
  useFindStore,
  type FindMode,
} from "@/lib/findStateStore";
import { notePlainTextStore } from "@/lib/notePlainTextStore";
import { dispatchNotice } from "@/lib/notice";
import {
  NAME_TOO_LONG_MESSAGE,
  isVaultNameTooLong,
} from "@/lib/vaultName";
import { postNoteSync, subscribeNoteSync } from "@/lib/noteSync";
import { findWordAt, getSpellchecker } from "@/lib/spellcheck";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import {
  LivePreviewEditor,
  type LivePreviewEditorHandle,
} from "./LivePreviewEditor";
import type { TableContext } from "./tableContextOps";
import { Menu, type MenuItem } from "./Menu";
import { useAppearance } from "@/hooks/useAppearance";
import { useBacklinksSettings } from "@/hooks/useBacklinksSettings";
import { useDailyNotesSettings } from "@/hooks/useDailyNotesSettings";
import { useEditorSettings } from "@/hooks/useEditorSettings";
import type {
  AppearanceSettings,
  EditorSettings,
} from "@/components/SettingsModal/Types";
import { useFilesAndLinksSettings } from "@/hooks/useFilesAndLinksSettings";
import { useTemplatesSettings } from "@/hooks/useTemplatesSettings";
import { formatDate } from "@/lib/formatDate";
import { applyTemplateTokens } from "@/lib/templateTokens";
import { useBacklinksInDocument } from "./BacklinksInDocument";
import { useEditorTabModeController } from "./EditorTabMode";
import { InDocumentBacklinks } from "./InDocumentBacklinks";
import { InsertTemplateModal } from "./InsertTemplateModal";
import { makeKeyHandler } from "@/lib/editorKeyHandlers";
import { parseFrontmatter } from "@/lib/frontmatter";
import { BasesView } from "./BasesView";
import { BookmarkModal } from "./BookmarkModal";
import { CalloutBlockquote } from "./Callout";
import { CanvasView } from "./CanvasView";
import { EditableHeading } from "./EditableHeading";
import { renderWithEmbeds } from "./EmbedCard/renderWithEmbeds";
import { FootnotePopup } from "./FootnotePopup";
import { PropertiesSlot } from "./PropertiesSlot";
import { RenameDialog } from "./RenameDialog";
import { renderWithTags } from "./Wikilink/renderWithTags";
import { renderWithWikilinks } from "./Wikilink/renderWithWikilinks";
import { renderWithHighlights } from "./Wikilink/renderWithHighlights";
import type { BacklinkGroup, BookmarksResponse, VaultItem } from "./types";

// Spellcheck language settings ship as human labels (e.g. "English (United
// States)"); the browser's `lang` attribute wants a BCP-47 tag. Map the ones
// the settings page exposes; fall back to "en" for unknown labels.
const LANG_LABEL_TO_CODE: Record<string, string> = {
  "English (United States)": "en-US",
  "English (United Kingdom)": "en-GB",
  "English (Australia)": "en-AU",
  "English (Canada)": "en-CA",
  Español: "es",
  Français: "fr",
  Deutsch: "de",
  Italiano: "it",
  "Português (Brasil)": "pt-BR",
  "Português (Portugal)": "pt-PT",
  Nederlands: "nl",
  Polski: "pl",
  Русский: "ru",
  日本語: "ja",
  한국어: "ko",
  "中文 (简体)": "zh-CN",
  "中文 (繁體)": "zh-TW",
};

const langCodeFromLabel = (label: string | undefined): string =>
  (label && LANG_LABEL_TO_CODE[label]) || "en";

// Strip Obsidian-style comments (`%%inline%%` or `%%\nmulti-line\n%%`) from
// the markdown before it hits ReactMarkdown — Obsidian's reading view hides
// these entirely. The non-greedy `.*?` / `[\s\S]*?` handles both flavors.
const stripObsidianComments = (content: string): string =>
  content.replace(/%%[\s\S]*?%%/g, "");

// Live-preview mode runs the draft through TipTap's markdown serializer,
// which escapes `[` and `]` in plain text (so `[link]` written outside an
// actual link node serializes to `\[link\]`). That escape also catches the
// Obsidian-flavor shapes we care about in reading view:
//   - GFM footnotes  `[^N]` / `[^N]: text`     → `\[^N\]` / `\[^N\]: text`
//   - Callout marker `[!type]` (inside a `> `) → `\[!type\]`
// remark-gfm + our callout renderer don't recognise the escaped form, so we
// reverse it here just before the markdown hits ReactMarkdown.
// Split a multi-paragraph emphasis span (`**foo\n\nbar**`, `*foo\n\nbar*`,
// `~~foo\n\nbar~~`, `==foo\n\nbar==`) into per-paragraph chunks so each
// paragraph carries a self-contained pair of delimiters. CommonMark /
// remark only recognise emphasis when both delimiters live in the same
// paragraph, so the user's multi-paragraph bold span would otherwise
// render as raw `**foo` + `bar**`. Splitting to `**foo**\n\n**bar**`
// lets remark render each piece as bold and the visual result reads as
// a continuous bold span across paragraphs.
const expandMultiParagraphEmphasis = (md: string): string => {
  const specs: Array<{ re: RegExp; delim: string }> = [
    { re: /\*\*([^*]+?)\*\*/g, delim: "**" },
    { re: /~~([^~]+?)~~/g, delim: "~~" },
    { re: /==([^=]+?)==/g, delim: "==" },
    { re: /(?<!\*)\*([^*]+?)\*(?!\*)/g, delim: "*" },
    { re: /`([^`]+?)`/g, delim: "`" },
  ];
  let out = md;
  for (const { re, delim } of specs) {
    out = out.replace(re, (_match, inner: string) => {
      if (!inner.includes("\n\n")) return `${delim}${inner}${delim}`;
      const parts = inner.split(/\n\n+/);
      return parts.map((p) => `${delim}${p}${delim}`).join("\n\n");
    });
  }
  return out;
};

const unescapeObsidianSyntax = (content: string): string => {
  const unescaped = content
    // `\[^N\]` (footnote ref or the leading `[^N]:` of a definition)
    .replace(/\\\[(\^[^\]\n]+)\\\]/g, "[$1]")
    // `\[!type\]` (callout marker at the start of a blockquote)
    .replace(/\\\[(![A-Za-z]+)\\\]/g, "[$1]")
    // `\*` / `\~` / `\=` — prosemirror-markdown's defensive escapes for
    // chars that look like formatting syntax. In our model these chars
    // ARE the syntax (bold `**`, strike `~~`, highlight `==`, italic
    // `*`) and we want Reading mode to render them as such, not as
    // literal escaped characters. Same scope as the unescape applied
    // in LivePreviewEditor's onUpdate + SourceTextarea display.
    .replace(/\\([*~=`])/g, "$1");
  // Split any emphasis span that crosses a `\n\n` paragraph boundary
  // into per-paragraph chunks so remark can recognise each side.
  return expandMultiParagraphEmphasis(unescaped);
};

// `tiptap-markdown` falls back to raw HTML when a TipTap table isn't fully
// "markdown-serializable" (e.g. body rows contain header cells, or any
// cell has > 1 child, or spans). Without `rehype-raw` the reading view
// renders that HTML as literal text. Convert any `<table>...</table>`
// block to GFM `| … |` markdown so `remark-gfm` can render it cleanly.
const htmlTablesToGfm = (content: string): string => {
  return content.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (match, inner) => {
    const rows: string[][] = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(inner)) !== null) {
      const cells: string[] = [];
      const cellRe = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
        // Convert cell HTML to plain text via DOM parsing (safer than
        // regex-based multi-character tag stripping), then collapse
        // whitespace and escape markdown-sensitive characters (`\` first,
        // then `|`) so cell boundaries stay unambiguous.
        const parsed = new DOMParser().parseFromString(cellMatch[1], "text/html");
        const cellText = parsed.body.textContent ?? "";
        const text = cellText
          .replace(/\s+/g, " ")
          .trim()
          .replace(/\\/g, "\\\\")
          .replace(/\|/g, "\\|");
        cells.push(text);
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length === 0) return match;
    const width = Math.max(...rows.map((r) => r.length));
    const pad = (row: string[]): string[] => {
      const out = row.slice();
      while (out.length < width) out.push("");
      return out;
    };
    const header = pad(rows[0]);
    const delim = new Array(width).fill("---");
    const body = rows.slice(1).map(pad);
    const lines = [
      `| ${header.join(" | ")} |`,
      `| ${delim.join(" | ")} |`,
      ...body.map((r) => `| ${r.join(" | ")} |`),
    ];
    // Surround with blank lines so the table reads as its own block —
    // GFM tables need a blank line before/after to parse.
    return `\n\n${lines.join("\n")}\n\n`;
  });
};

type Props = {
  /** Vault item id rendered in this pane. */
  activeItemId: number | null;
  /** Tab id for the pane's active tab — drives the per-tab "Backlinks in
   *  document" override store. Optional only because NotePopup mounts an
   *  EditorPane without a real tab strip. */
  activeTabId?: number | null;
  onNewTab: () => void;
  onCloseActiveTab: () => void;
  canBack?: boolean;
  canForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  // Only the focused pane should react to global editor commands
  // (Ctrl+F, Ctrl+H, bold/italic toggles, etc). Without this gate every
  // open pane opens its own Find bar at once. Defaults to true so the
  // single-pane case keeps working when callers don't pass it.
  isFocused?: boolean;
};

type ViewMode = "editing" | "reading";

type ItemDetail = VaultItem & { content: string | null };

const navBtn =
  // Disabled state shows the ⊘ "not-allowed" cursor so the dimmed nav arrow
// reads as un-clickable rather than just visually faded. Hover background
// + text recolor are suppressed so the disabled state stays inert.
"w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-obs-textFaint disabled:cursor-not-allowed";
const navBtnActive =
  "w-7 h-7 flex items-center justify-center rounded text-obs-textNormal bg-white/[0.067]";

// Word / character counts now live in WorkspaceStatusBar (the footer moved
// out of EditorPane to survive split-pane remounts — see WorkspaceStatusBar
// for the canonical strip-and-count implementation).

export function EditorPane({
  activeItemId,
  activeTabId,
  onNewTab,
  onCloseActiveTab,
  canBack,
  canForward,
  onBack,
  onForward,
  isFocused = true,
}: Props) {
  // Settings — driven by the Settings modal. Same SWR keys, so PATCHes in
  // the modal propagate here without a refetch.
  const { data: appearance, mutate: mutateAppearance } = useAppearance();
  const { data: editorSettings, mutate: mutateEditorSettings } = useEditorSettings();
  const { data: filesAndLinksSettings } = useFilesAndLinksSettings();
  // Files & Links → "Use Wikilinks" gates the `[[` autocomplete insertion:
  // when true (default), emit an obsidianWikilink node; when false, emit a
  // plain markdown `[name](name.ext)` link.
  const useWikilinks = filesAndLinksSettings?.use_wikilinks ?? true;
  // Templates settings power the `templates:insert` command — `folder` drives
  // the picker's source folder, the format strings drive `{{date}}` /
  // `{{time}}` substitution. Defaults match the Templates page placeholders.
  const { data: templatesSettings } = useTemplatesSettings();
  const [insertTemplateOpen, setInsertTemplateOpen] = useState(false);
  // Backlinks core-plugin setting → when on, render the inline Linked /
  // Unlinked mentions section below each markdown note. Default true to
  // match Obsidian's out-of-the-box behavior; the optional chain protects
  // the brief window before SWR fills in.
  // Backlinks at bottom of notes — both the global setting AND the per-tab
  // override (toggled via the tab menu / editor more-menu) are read through
  // `useBacklinksInDocument`. `effective` is the merged truth used to gate
  // the inline `<InDocumentBacklinks>` render. Toggling flips the per-tab
  // override against `effective`; both menus share the same hook so their
  // checkmarks stay in sync automatically.
  const {
    effective: showBacklinksAtBottom,
    toggle: toggleBacklinksInDocument,
  } = useBacklinksInDocument(activeTabId ?? null);
  // Ref pointing at the inline backlinks section so the menu actions can
  // scroll it into view after toggling on.
  const inlineBacklinksRef = useRef<HTMLDivElement | null>(null);
  const fontSize = appearance?.font_size ?? 16;
  const inlineTitle = appearance?.inline_title ?? true;
  const showStatusBar =
    editorSettings?.show_editing_mode_status_bar ?? true;
  const spellcheck = editorSettings?.spellcheck ?? true;
  const readableLineLength = editorSettings?.readable_line_length ?? true;
  const lineNumbers = editorSettings?.line_numbers ?? false;
  const indentationGuides = editorSettings?.indentation_guides ?? true;
  const autoPairBrackets = editorSettings?.auto_pair_brackets ?? true;
  const autoPairMarkdown = editorSettings?.auto_pair_markdown_syntax ?? true;
  const smartLists = editorSettings?.smart_lists ?? true;
  const indentUsingTabs = editorSettings?.indent_using_tabs ?? true;
  const indentVisualWidth = editorSettings?.indent_visual_width ?? 4;
  const propertiesMode = editorSettings?.properties_in_document ?? "Visible";
  // Display-tab settings that drive the body content (not the chrome). `rtl`
  // flips text direction on the editor body only — the tab bar, status bar,
  // and inline title stay LTR. The fold + strict-breaks + paste flags are
  // forwarded to the live + source editors below so each surface can react.
  const rtl = editorSettings?.rtl ?? false;
  const strictLineBreaks = editorSettings?.strict_line_breaks ?? false;
  const foldHeading = editorSettings?.fold_heading ?? true;
  const foldIndent = editorSettings?.fold_indent ?? true;
  const convertPastedHtml = editorSettings?.convert_pasted_html ?? true;
  const vimKeyBindings = editorSettings?.vim_key_bindings ?? false;
  const spellcheckLang = langCodeFromLabel(
    editorSettings?.spellcheck_languages?.[0],
  );
  const defaultViewMode: ViewMode =
    editorSettings?.default_view_new_tabs === "Reading view"
      ? "reading"
      : "editing";
  const defaultEditingMode: "live" | "source" =
    editorSettings?.default_editing_mode === "Source mode" ? "source" : "live";

  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const { data: bookmarksData } = useSWR<BookmarksResponse>(
    "/api/bookmarks",
    fetcher,
  );
  // Fetch full content for the active item (with `content` field).
  const { data: detail } = useSWR<ItemDetail>(
    activeItemId ? `/api/vault/items/${activeItemId}` : null,
    fetcher,
  );
  const { mutate } = useSWRConfig();

  const [modalOpen, setModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  // Footer mode-picker dropdown — replaces the static Pencil/BookOpen icon
  // with a clickable affordance that lets the user jump between Reading,
  // Source mode, and Live Preview without opening Settings or the more-
  // menu. Matches the dropdown shown on hover of the same indicator.
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  // viewMode + editingMode live in a per-tab context so the tab right-click
  // menu can read them and render the ✓ tick on Reading view / Source mode.
  // Same setter shape as `useState` — `setViewMode("reading")` and
  // `setEditingMode(prev => ...)` both work. `editingMode` decides which
  // surface renders inside the "editing" view:
  //   - "live":   TipTap WYSIWYG — formats render as you type.
  //   - "source": raw textarea — full Find/Replace, smart lists. Opt-in via
  //     the `</>` toggle in the editor header.
  const {
    viewMode,
    setViewMode,
    editingMode,
    setEditingMode,
  } = useEditorTabModeController(activeTabId ?? null, {
    viewMode: "editing",
    editingMode: defaultEditingMode,
  });
  const liveEditorRef = useRef<LivePreviewEditorHandle | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  // Right-click context menu state. `null` = closed. Holds viewport coords
  // so the menu opens exactly where the user clicked.
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  // Per-tab "a template was inserted in this session" gate for the
  // double-click view-options popover. State for renders, ref for the
  // native dblclick listener (avoids stale-closure reads). The wrapped
  // setter keeps both in sync atomically.
  const [hasInsertedTemplate, _setHasInsertedTemplateState] = useState(false);
  const hasInsertedTemplateRef = useRef(false);
  const setHasInsertedTemplate = useCallback((next: boolean) => {
    hasInsertedTemplateRef.current = next;
    _setHasInsertedTemplateState(next);
  }, []);
  const [templateOptionsMenu, setTemplateOptionsMenu] =
    useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    setHasInsertedTemplate(false);
    setTemplateOptionsMenu(null);
  }, [activeTabId, setHasInsertedTemplate]);

  // Dblclick listener scoped to this pane's scroll container. Uses
  // bounding-box detection against the editor body element — comparing
  // raw clientX/Y against the body's rect is more reliable than DOM
  // hit-testing (which can be confused by ProseMirror's contenteditable
  // event handling). The popover opens only when:
  //   • a template has been inserted this session (`hasInsertedTemplateRef`)
  //   • the click was OUTSIDE the editor body's bounding box on the X
  //     axis (left or right gutter)
  //   • the click was WITHIN the editor body's Y range (so dblclick on
  //     the title / properties pane above the body doesn't trigger)
  const editorScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = editorScrollRef.current;
    if (!el) return;
    const onDblClick = (e: MouseEvent) => {
      if (!hasInsertedTemplateRef.current) return;
      const body = el.querySelector<HTMLElement>("[data-obs-editor]");
      if (!body) return;
      const rect = body.getBoundingClientRect();
      const inGutterX = e.clientX < rect.left || e.clientX > rect.right;
      const inBodyY = e.clientY >= rect.top && e.clientY <= rect.bottom;
      if (!inGutterX || !inBodyY) return;
      setTemplateOptionsMenu({
        x: Math.min(e.clientX, window.innerWidth - 240),
        y: Math.min(e.clientY, window.innerHeight - 160),
      });
    };
    // Capture phase so the listener fires before any deeper React or
    // ProseMirror handler can stopPropagation it.
    el.addEventListener("dblclick", onDblClick, true);
    return () => el.removeEventListener("dblclick", onDblClick, true);
  }, []);
  // Snapshot of the textarea's selection range AT the moment of right-click.
  // Without this, macOS/Linux Chrome collapses the selection on right-click
  // before the menu opens — so by the time Copy/Cut runs, `selectionStart`
  // and `selectionEnd` are equal and the action becomes a no-op. We capture
  // the range during onContextMenu and prefer it inside readSelection().
  const ctxSelectionRef = useRef<{ start: number; end: number } | null>(null);
  // Selected text captured at right-click time. Source mode derives this
  // from `ctxSelectionRef` + `draft`; live mode reads it from the TipTap
  // editor handle (since ProseMirror positions don't index into `draft`).
  // Used to gate Cut/Copy menu items so they only enable when something
  // is actually highlighted, regardless of which editor surface is active.
  const ctxSelectedTextRef = useRef<string>("");
  // Word + replace callback captured at right-click time. Populated by the
  // shared right-click handler so the menu can prepend spellcheck suggestions
  // without re-resolving the word from scratch.
  const ctxWordRef = useRef<
    { word: string; replace: (next: string) => void } | null
  >(null);
  // Heading info captured at right-click time. `level` is 1-6 when the
  // cursor is on a heading line, 0 otherwise. `replace` swaps just the
  // heading text (the `#` markers stay in place) — fed by the
  // Rename-this-heading menu item AND by the Paragraph submenu's
  // heading-checkmark indicators.
  const ctxHeadingRef = useRef<
    { level: number; text: string; replace: (next: string) => void } | null
  >(null);
  // Table row/column context captured at right-click time. Populated only
  // when the click lands inside a table cell; the right-click menu uses its
  // presence as the gate for surfacing the Row / Column submenus.
  const ctxTableRef = useRef<TableContext | null>(null);
  const [ctxSuggestions, setCtxSuggestions] = useState<string[]>([]);
  // Heading-rename dialog state. Decoupled from `ctxHeadingRef` so the
  // refs can be torn down on menu close without losing the rename target.
  const [headingRename, setHeadingRename] = useState<{
    text: string;
    replace: (next: string) => void;
  } | null>(null);
  // In-file find/replace overlay state. `findMode === "closed"` hides the
  // bar; `"find"` shows just the search row; `"replace"` adds a second row
  // with a replacement input + Replace-one / Replace-all buttons.
  //
  // Lifted to a module-level store (`findStateStore`), keyed by tab id —
  // the bar persists across note switches within the same tab and across
  // EditorPane unmounts (e.g. Graph view round-trips), but each tab has
  // its OWN bar state so opening find in tab A doesn't bleed into tab B.
  // Only an explicit X / Escape closes it.
  const findTabId = activeTabId ?? null;
  const { findMode, findQuery, replaceQuery } = useFindStore(findTabId);
  const findOpen = findMode !== "closed";
  // Tab-bound setter wrappers so call sites can read like a normal
  // `useState` setter — the store needs the tab id at every write.
  const setFindMode = useCallback(
    (next: FindMode | ((prev: FindMode) => FindMode)) => {
      setFindModeStore(findTabId, next);
    },
    [findTabId],
  );
  const setFindQuery = useCallback(
    (next: string | ((prev: string) => string)) => {
      setFindQueryStore(findTabId, next);
    },
    [findTabId],
  );
  const setReplaceQuery = useCallback(
    (next: string | ((prev: string) => string)) => {
      setReplaceQueryStore(findTabId, next);
    },
    [findTabId],
  );
  // "Find all" toggle in the find bar.
  //   - Default (false): only the CURRENT match (the one navigated to
  //     with Enter / ↑ / ↓) is highlighted.
  //   - On  (true):      every match in the document gets the
  //     persistent yellow background AND the current one keeps its
  //     brighter highlight on top.
  // The dashed-square icon next to the nav arrows toggles this; the
  // hover tooltip always reads "Find all" (the on/off state is shown
  // via the button's pressed-state styling). Replace-mode lives on
  // the `editor:open-search-replace` command, not in this bar.
  const [highlightAll, setHighlightAll] = useState(false);

  // Inline footnote-definition editor. Opens when the user clicks a `[^N]`
  // reference in the source-mode textarea. `null` = closed.
  const [footnoteEdit, setFootnoteEdit] = useState<{
    label: string;
    initial: string;
    x: number;
    y: number;
  } | null>(null);

  // Error surfaced by the inline-rename `EditableHeading`. Non-null while the
  // most recent commit was rejected (e.g. 409 duplicate name); cleared when
  // the user focuses or types in the heading again, or when a subsequent
  // commit succeeds.
  const [titleError, setTitleError] = useState<string | null>(null);

  // Track which item the draft was loaded from, so we don't clobber a fresh
  // tab switch by saving the previous tab's text into the new one.
  const loadedItemIdRef = useRef<number | null>(null);
  const lastSavedRef = useRef<string>("");
  const saveTimerRef = useRef<number | null>(null);
  // Per-pane id used to skip our own `obs:draft-sync` broadcasts when
  // mirroring drafts between split panes that show the same item.
  // BroadcastChannel covers cross-window but doesn't fire same-window, so we
  // use a window-level CustomEvent for in-window sibling pane sync.
  const paneIdRef = useRef<string>("");
  if (paneIdRef.current === "") {
    paneIdRef.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `p_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  const activeItem = useMemo(
    () => items?.find((i) => i.id === activeItemId) ?? null,
    [items, activeItemId],
  );

  const bookmarksForItem = useMemo(() => {
    if (!bookmarksData || activeItemId == null) return [];
    return bookmarksData.bookmarks.filter((b) => b.item?.id === activeItemId);
  }, [bookmarksData, activeItemId]);
  const existingBookmark = bookmarksForItem[0] ?? null;
  const isBookmarked = bookmarksForItem.length > 0;
  const groups = bookmarksData?.groups ?? [];

  const isEmptyTab = activeItem == null;
  const isCanvas = activeItem?.kind === "canvas";
  const displayName = activeItem?.name ?? "New tab";
  // Editor top-bar title. For notes that live inside a folder we render a
  // "Folder / Note" breadcrumb (matches Obsidian — bug 33 in QA). Root-level
  // items show just the name. We only style the breadcrumb prefix on the
  // top-bar; downstream uses of `displayName` (window title, EditableHeading
  // inline-rename, tab strip) keep showing the bare name.
  // Render the FULL ancestor chain in the breadcrumb so a deeply nested
  // note ("a/b/c/note") reads "a / b / c / note" — matches real Obsidian.
  // Previously this took only the immediate parent (`.pop()`), dropping
  // every ancestor above it. Bug 33 in QA.
  const breadcrumbFolder = activeItem?.parent_path
    ? activeItem.parent_path.split("/").filter(Boolean).join(" / ")
    : "";
  const breadcrumbTitle = breadcrumbFolder
    ? `${breadcrumbFolder} / ${displayName}`
    : displayName;
  // Inline-rename state for the top-bar breadcrumb. Click swaps the display
  // out for an `<input>` that PATCHes through `handleTitleCommit` on Enter /
  // blur — same code path the EditableHeading H1 uses, so a 409 / forbidden-
  // char failure surfaces through the shared `titleError` popover.
  const [editingBreadcrumb, setEditingBreadcrumb] = useState(false);
  const [breadcrumbDraft, setBreadcrumbDraft] = useState("");
  const breadcrumbInputRef = useRef<HTMLInputElement>(null);
  const isReading = viewMode === "reading";
  const isMarkdown = activeItem?.kind === "markdown";

  // Today's-daily-note detector. Matches the same name + parent_path that
  // `openTodayDailyNote` writes to (see ObsidianApp.tsx) — i.e. a markdown
  // note named after today's date in the configured daily-notes folder.
  // Used to suppress the inline "Add property" affordance and the
  // "Linked mentions / Unlinked mentions" footer so the daily note opens
  // with only the date heading visible (matches the reference UX).
  const { data: dailyNotesSettings } = useDailyNotesSettings();
  // Sticky cache of item ids previously identified as today's daily note.
  // Once an item is recognised we keep treating it as a daily note even if
  // the user renames the inline title — otherwise the H1 rename PATCHes the
  // file name, `activeItem.name` no longer matches today's date, and the
  // backlinks footer / Properties affordance suddenly appear under the
  // editor on every keystroke. The cache lives for the EditorPane lifetime,
  // so reopening the app re-evaluates each note from scratch.
  const dailyNoteIdsRef = useRef<Set<number>>(new Set());
  const isTodayDailyNote = useMemo(() => {
    if (!activeItem || activeItem.kind !== "markdown") return false;
    const fmt = dailyNotesSettings?.date_format || "YYYY-MM-DD";
    const folder = (dailyNotesSettings?.new_file_location ?? "")
      .trim()
      .replace(/^\/+|\/+$/g, "");
    const todayName = formatDate(new Date(), fmt);
    const matchesNow =
      activeItem.name === todayName &&
      (activeItem.parent_path ?? "") === folder;
    if (matchesNow) {
      dailyNoteIdsRef.current.add(activeItem.id);
      return true;
    }
    return dailyNoteIdsRef.current.has(activeItem.id);
  }, [activeItem, dailyNotesSettings]);

  // Daily notes used to force-hide both the Properties affordance and
  // the inline backlinks footer regardless of the user's settings. That
  // broke the More-menu "Backlinks in document" / "Add property" toggles
  // on daily notes — flipping them had no visible effect because the
  // gate clamped the result back to hidden. Daily notes now follow the
  // same global setting + per-tab menu-toggle path as any other note,
  // so "Backlinks in document" and the Properties affordance respond
  // identically across all notes (QA round 2 follow-up).
  const effectivePropertiesMode = propertiesMode;
  const showInlineBacklinks = showBacklinksAtBottom;
  // `isTodayDailyNote` is kept computed (above) because the value is
  // still referenced by sticky-cache tests, but no longer gates UI.
  void isTodayDailyNote;

  // Mirror of `draft` so the cross-window sync handler can read the latest
  // value without taking a dep on it (which would re-subscribe every keystroke).
  const draftRef = useRef<string>("");
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // Split draft into frontmatter + body once per render. The body is what
  // the editor and ReactMarkdown actually render; properties feed the pane.
  // `frontmatterPrefixRef` lets the live editor's onChange recombine without
  // a stale closure on `draft`.
  const parsed = useMemo(() => parseFrontmatter(draft), [draft]);
  const frontmatterPrefixRef = useRef<string>("");
  frontmatterPrefixRef.current = draft.slice(0, draft.length - parsed.body.length);

  // Sync draft from server detail. Two cases:
  //   1. Brand new item — adopt content as the starting draft.
  //   2. Same item, content changed externally (a sibling window saved) —
  //      adopt only if the local draft is clean; otherwise keep the user's
  //      unsaved edits in place.
  useEffect(() => {
    if (!detail) return;
    if (detail.id !== loadedItemIdRef.current) {
      loadedItemIdRef.current = detail.id;
      const initial = detail.content ?? "";
      setDraft(initial);
      lastSavedRef.current = initial;
      return;
    }
    const incoming = detail.content ?? "";
    if (incoming === lastSavedRef.current) return;
    if (draftRef.current !== lastSavedRef.current) return;
    setDraft(incoming);
    lastSavedRef.current = incoming;
  }, [detail]);

  // Listen for cross-window save broadcasts. When another window saves the
  // SAME item we have open, patch our SWR cache so the editor's `detail`
  // effect above picks up the new content (and adopts it iff the local
  // draft is clean).
  useEffect(() => {
    return subscribeNoteSync((msg) => {
      if (msg.type !== "save") return;
      if (msg.itemId !== activeItemId) return;
      // Patch the cached item detail without revalidating — the new content
      // we just received IS the latest server state.
      void mutate(
        `/api/vault/items/${msg.itemId}`,
        (prev: ItemDetail | undefined) =>
          prev ? { ...prev, content: msg.content } : prev,
        { revalidate: false },
      );
    });
  }, [activeItemId, mutate]);

  // Same-window split-pane sync. BroadcastChannel doesn't deliver to the
  // window that posted the message, so two split panes in this window
  // viewing the same item won't see each other's edits until a save +
  // tab-switch round-trips. We bridge that with a window-level CustomEvent:
  // every keystroke we broadcast the current draft; sibling panes adopt it
  // when (a) the message is for the item they have open and (b) the
  // receiving pane has no unsaved local edits to clobber.
  useEffect(() => {
    if (activeItemId == null) return;
    if (loadedItemIdRef.current !== activeItemId) return;
    if (typeof window === "undefined") return;
    // Publish to the in-memory draft store so subscribers (Outline panel,
    // future panes) see keystrokes without waiting for autosave + SWR
    // revalidation. The parallel plain-text store is published via the
    // editor's `onPlainTextChange` prop (fires on every update including
    // Enter, which doesn't change the markdown draft).
    noteDraftStore.set(activeItemId, draft);
    window.dispatchEvent(
      new CustomEvent("obs:draft-sync", {
        detail: {
          itemId: activeItemId,
          content: draft,
          sourceId: paneIdRef.current,
        },
      }),
    );
  }, [draft, activeItemId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (e: Event) => {
      const detail = (
        e as CustomEvent<{ itemId: number; content: string; sourceId: string }>
      ).detail;
      if (!detail) return;
      if (detail.sourceId === paneIdRef.current) return;
      if (detail.itemId !== activeItemId) return;
      if (loadedItemIdRef.current !== activeItemId) return;
      // Don't clobber local unsaved edits — the editing pane wins.
      if (draftRef.current !== lastSavedRef.current) return;
      if (detail.content === draftRef.current) return;
      // Bump lastSavedRef alongside draft so the receiver stays "clean";
      // otherwise its own 500ms auto-save would race the sender's save.
      lastSavedRef.current = detail.content;
      setDraft(detail.content);
    };
    window.addEventListener("obs:draft-sync", handler);
    return () => window.removeEventListener("obs:draft-sync", handler);
  }, [activeItemId]);

  // Apply Editor → "Default view for new tabs" only when the user switches
  // to a *different* item — not when the setting itself changes. Changing
  // the setting in the Settings modal should affect *future* tabs, not
  // overwrite the view mode the user already picked on the current one.
  // We read the latest default through a ref so the effect can stay
  // scoped to `activeItemId` without React's exhaustive-deps complaining.
  const defaultViewModeRef = useRef(defaultViewMode);
  useEffect(() => {
    defaultViewModeRef.current = defaultViewMode;
  }, [defaultViewMode]);
  const defaultEditingModeRef = useRef(defaultEditingMode);
  useEffect(() => {
    defaultEditingModeRef.current = defaultEditingMode;
  }, [defaultEditingMode]);

  // Seed defaults *per tab*, not per item — the EditorTabMode store keys
  // by tab id, so opening the same note in a new tab is a fresh slate
  // even though `activeItemId` didn't change. Tracking by tab id also
  // means the user's mode picks survive a navigate-then-back inside the
  // same tab (the saved entry wins on re-focus). The set of tabs we've
  // seeded grows over the session; tab-close doesn't have to prune it
  // because re-using a tab id would also re-trigger the seed correctly.
  const seededTabsRef = useRef<Set<number>>(new Set());
  const settingsLoaded = editorSettings !== undefined;
  useEffect(() => {
    if (!settingsLoaded) return;
    if (activeTabId == null) return;
    if (seededTabsRef.current.has(activeTabId)) return;
    seededTabsRef.current.add(activeTabId);
    setViewMode(defaultViewModeRef.current);
    setEditingMode(defaultEditingModeRef.current);
  }, [activeTabId, settingsLoaded, setViewMode, setEditingMode]);

  // Find/replace state lives in the module-level `findStateStore` (see the
  // `useFindStore` hook above) so the bar is the same everywhere in the
  // workspace and survives EditorPane unmount/remount cycles — switching
  // notes, switching tabs, even briefly visiting Graph view and coming
  // back, all preserve the bar exactly as the user left it.

  // Wrap the current selection with `open`...`close`. If there is no
  // selection, places the caret between the two delimiters. Used by the
  // toggle-bold / italics / insert-link hotkey handlers AND by menu items
  // that don't have dedicated TipTap commands (math, table, callout, etc.).
  const wrapSelection = useCallback(
    (open: string, close: string) => {
      // Live mode — surface is a contentEditable owned by TipTap, so route
      // through its handle. `insertText` replaces the current selection (or
      // inserts at the caret) with the wrapped string; the markdown
      // round-trips through tiptap-markdown's serializer.
      if (editingMode === "live") {
        const live = liveEditorRef.current;
        if (!live) return;
        // `wrap` (not `insertText`) so the caret lands BETWEEN the
        // delimiters when there's no selection — otherwise "Add link"
        // would produce `[[]]|` and the user's next keystroke would land
        // outside the brackets.
        live.wrap(open, close);
        return;
      }
      // Source mode — the textarea path.
      const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
      if (!el || typeof el.setSelectionRange !== "function") return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      setDraft((prev) => {
        const selected = prev.slice(start, end);
        return prev.slice(0, start) + open + selected + close + prev.slice(end);
      });
      el.focus();
      const caretStart = start + open.length;
      const caretEnd = end + open.length;
      queueMicrotask(() => el.setSelectionRange(caretStart, caretEnd));
    },
    [editingMode],
  );

  // Insert a rendered template at the cursor. Live mode parses the markdown
  // through tiptap-markdown so headings/lists/tables render as proper nodes;
  // Source mode just splices the raw text into the textarea at the caret.
  // Both paths share the same token-substituted string.
  const insertTemplateAtCursor = useCallback(
    (raw: string) => {
      // Block insertion when there's no editable surface: empty/new tab,
      // non-markdown tab (canvas / base / etc.), or markdown in Reading
      // view. The picker still opens (see `templates:insert` handler) so
      // the user can browse the list, but committing surfaces a notice
      // instead of silently doing nothing.
      if (!activeItem) {
        dispatchNotice("Open a note before inserting a template.");
        return;
      }
      if (activeItem.kind !== "markdown") {
        dispatchNotice("Templates can only be inserted into markdown notes.");
        return;
      }
      if (isReading) {
        dispatchNotice("Switch to editing mode to insert a template.");
        return;
      }
      const substituted = applyTemplateTokens(raw, {
        dateFormat: templatesSettings?.date_format || "YYYY-MM-DD",
        timeFormat: templatesSettings?.time_format || "HH:mm",
        title: activeItem?.name ?? "",
      });
      if (editingMode === "live") {
        liveEditorRef.current?.insertMarkdown(substituted);
        setHasInsertedTemplate(true);
        return;
      }
      // Source mode: append to the end of the document instead of splicing
      // at the caret. Same reasoning as live mode (see `insertMarkdown` in
      // LivePreviewEditor) — guarantees each template lands as a separate
      // block so successive ```base``` fences don't get nested inside each
      // other. Caret moves to the new end so the user can keep typing
      // below the freshly-inserted template.
      const el = document.querySelector<HTMLTextAreaElement>(
        "[data-obs-editor]",
      );
      setDraft((prev) => {
        const sep = prev.length === 0 || prev.endsWith("\n") ? "" : "\n";
        return prev + sep + substituted;
      });
      if (el && typeof el.setSelectionRange === "function") {
        el.focus();
        queueMicrotask(() => {
          const end = el.value.length;
          el.setSelectionRange(end, end);
        });
      }
      setHasInsertedTemplate(true);
    },
    [editingMode, templatesSettings, activeItem, isReading, setDraft],
  );

  // ----- View-toggle helpers (driven by the editor right-click "View options"
  // submenu — the same toggles that live in Settings → Editor / Appearance,
  // surfaced inline so the user can flip them without opening Settings).
  //
  // Optimistic + PATCH: we mutate the SWR cache locally first so the
  // editor re-renders on the next tick (the checkmark flips), then send
  // the update to the backend in the background. SWR rolls back the
  // optimistic value on PATCH failure.
  const toggleReadableLineLength = useCallback(() => {
    if (!editorSettings) return;
    const next = !editorSettings.readable_line_length;
    void mutateEditorSettings(
      async () =>
        mutationFetcher<EditorSettings, Partial<EditorSettings>>(
          "/api/settings/editor",
          { arg: { readable_line_length: next } },
          "PATCH",
        ),
      {
        optimisticData: { ...editorSettings, readable_line_length: next },
        revalidate: false,
        rollbackOnError: true,
      },
    );
  }, [editorSettings, mutateEditorSettings]);

  const toggleLineNumbers = useCallback(() => {
    if (!editorSettings) return;
    const next = !editorSettings.line_numbers;
    void mutateEditorSettings(
      async () =>
        mutationFetcher<EditorSettings, Partial<EditorSettings>>(
          "/api/settings/editor",
          { arg: { line_numbers: next } },
          "PATCH",
        ),
      {
        optimisticData: { ...editorSettings, line_numbers: next },
        revalidate: false,
        rollbackOnError: true,
      },
    );
  }, [editorSettings, mutateEditorSettings]);

  const toggleInlineTitle = useCallback(() => {
    if (!appearance) return;
    const next = !appearance.inline_title;
    void mutateAppearance(
      async () =>
        mutationFetcher<AppearanceSettings, Partial<AppearanceSettings>>(
          "/api/settings/appearance",
          { arg: { inline_title: next } },
          "PATCH",
        ),
      {
        optimisticData: { ...appearance, inline_title: next },
        revalidate: false,
        rollbackOnError: true,
      },
    );
  }, [appearance, mutateAppearance]);

  // Insert a fresh ```base``` code-fence block at the document end.
  //
  // The fence body carries an explicit minimal Bases config — a single
  // Table view ordered by file.name — instead of relying on BasesView's
  // empty-source synthesis. Why: an empty fence body (opening fence
  // immediately followed by closing fence) doesn't always survive
  // markdown-it tokenization cleanly; with a content line between the
  // fences, the markdown parser unambiguously creates a `code_block`
  // node, BaseBlockNodeView mounts BasesView, and the user immediately
  // sees a populated table. The default view also gives the user
  // something concrete to edit via the Filter / Sort / Properties
  // popovers (which PATCH the YAML on commit).
  //
  // We append at doc end rather than splicing at the caret because the
  // table is a block-level surface and appending matches the rest of
  // the editor's block-insertion behavior.
  const insertBaseBlock = useCallback(() => {
    const payload =
      "\n\n```base\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n```\n\n";
    if (editingMode === "live") {
      liveEditorRef.current?.insertMarkdown(payload);
      return;
    }
    setDraft((prev) => {
      const sep = prev.length === 0 || prev.endsWith("\n") ? "" : "\n";
      return prev + sep + payload;
    });
  }, [editingMode]);

  // Format helpers — dispatch based on the active editing surface. In Live
  // mode the TipTap editor manipulates the ProseMirror document directly so
  // formatting renders visually; in Source mode we fall back to wrapSelection.
  const formatBold = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleBold();
    else wrapSelection("**", "**");
  }, [editingMode, wrapSelection]);
  const formatItalic = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleItalic();
    else wrapSelection("*", "*");
  }, [editingMode, wrapSelection]);
  const formatStrikethrough = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleStrike();
    else wrapSelection("~~", "~~");
  }, [editingMode, wrapSelection]);
  const formatHighlight = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleHighlight();
    else wrapSelection("==", "==");
  }, [editingMode, wrapSelection]);
  const formatInlineCode = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleInlineCode();
    else wrapSelection("`", "`");
  }, [editingMode, wrapSelection]);
  const formatClearFormatting = useCallback(() => {
    // Live: route through TipTap's `unsetAllMarks` + `clearNodes` chain.
    // Source: regex-strip the most common inline markdown wrappers from
    // the selected text (bold, italic, strike, highlight, inline code).
    // Block markers (`# `, `> `, `- `) are left alone — source-mode users
    // typically clear those by hand and an aggressive line strip would
    // delete content the user might still want.
    if (editingMode === "live") {
      liveEditorRef.current?.clearFormatting();
      return;
    }
    // Same lookup pattern as `wrapSelection` — the source textarea is the
    // single `[data-obs-editor]` node in the DOM.
    const ta = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
    if (!ta || typeof ta.setSelectionRange !== "function") return;
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    if (s === e) return;
    setDraft((prev) => {
      const slice = prev.slice(s, e);
      const stripped = slice
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/__(.+?)__/g, "$1")
        .replace(/\*(.+?)\*/g, "$1")
        .replace(/_(.+?)_/g, "$1")
        .replace(/~~(.+?)~~/g, "$1")
        .replace(/==(.+?)==/g, "$1")
        .replace(/`(.+?)`/g, "$1");
      // Re-select the cleaned range so the user can repeat the action or
      // keep editing without re-selecting. setDraft re-renders before
      // the microtask fires, so the textarea reflects the new value.
      queueMicrotask(() => {
        ta.focus();
        ta.setSelectionRange(s, s + stripped.length);
      });
      return prev.slice(0, s) + stripped + prev.slice(e);
    });
  }, [editingMode, setDraft]);
  const formatInlineMath = useCallback(() => {
    // Live: insert a real math atom that renders via KaTeX in place.
    // Source: just wrap with the raw `$…$` delimiters; the source mode
    // doesn't render markdown, so leaving the text as-is is correct.
    if (editingMode === "live") liveEditorRef.current?.insertInlineMath();
    else wrapSelection("$", "$");
  }, [editingMode, wrapSelection]);
  const formatHeading = useCallback(
    (level: 0 | 1 | 2 | 3 | 4 | 5 | 6) => {
      if (editingMode === "live") {
        liveEditorRef.current?.setHeading(level);
      } else {
        const prefix = level === 0 ? "" : "#".repeat(level) + " ";
        wrapSelection(prefix, "");
      }
    },
    [editingMode, wrapSelection],
  );
  // Source-mode list toggle helper: rewrites the current line(s)'s leading
  // list marker to the target one. Mirrors Live Preview's
  // collapse-to-caret + per-line scope so toggling Bullet list on a
  // single numbered item only converts THAT line — sibling list items
  // stay in their original format. Pass `target` as the new marker
  // (`- `, `1. `, or `- [ ] `).
  const applySourceListMarker = useCallback(
    (target: "bullet" | "numbered" | "task") => {
      const ta = document.querySelector<HTMLTextAreaElement>(
        "[data-obs-editor]",
      );
      if (!ta || typeof ta.setSelectionRange !== "function") return;
      const value = ta.value;
      // Collapse multi-line selections to the line at the caret start —
      // converting a whole numbered list to bullets just because the
      // selection spans it is the same UX trap Live mode used to hit.
      const caret = ta.selectionStart;
      const lineStart = value.lastIndexOf("\n", caret - 1) + 1;
      const lineEndRaw = value.indexOf("\n", caret);
      const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
      const line = value.slice(lineStart, lineEnd);
      // Capture the original numbered prefix (digit + period) so the
      // task-toggle on a numbered line can keep the same number rather
      // than collapsing the row to a bullet+checkbox.
      const numberedPrefix = line.match(/^\s*(\d+)\.\s/);
      // Strip any existing list marker (bullet / ordered / task /
      // numbered+task) at the line's leading whitespace, preserving the
      // indent so nested items keep their depth.
      const stripped = line.replace(
        /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+(?:\[[ xX]\]\s+)?)/,
        "$1",
      );
      // Detect the indent we should preserve.
      const indentMatch = stripped.match(/^(\s*)/);
      const indent = indentMatch?.[1] ?? "";
      const body = stripped.slice(indent.length);
      // Detect "already this marker" → toggle off (un-list, matches Live).
      // A numbered+task line (`8. [ ] foo`) counts as task — toggling task
      // again strips the checkbox but keeps the numbering.
      const wasBullet =
        /^\s*[-*+]\s/.test(line) && !/^\s*[-*+]\s+\[[ xX]\]/.test(line);
      const wasNumbered =
        /^\s*\d+\.\s/.test(line) && !/^\s*\d+\.\s+\[[ xX]\]/.test(line);
      const wasTask = /^\s*(?:[-*+]|\d+\.)\s+\[[ xX]\]\s/.test(line);
      const sameAsTarget =
        (target === "bullet" && wasBullet) ||
        (target === "numbered" && wasNumbered) ||
        (target === "task" && wasTask);
      let nextLine: string;
      if (sameAsTarget) {
        if (target === "task" && numberedPrefix) {
          // Numbered+task line → stripping the task should leave the
          // numbered marker intact (the body has already lost both prefixes
          // via the strip regex above, so re-add the number).
          nextLine = `${indent}${numberedPrefix[1]}. ${body}`;
        } else {
          nextLine = `${indent}${body}`; // toggled off → keep just the body
        }
      } else {
        let marker: string;
        if (target === "bullet") {
          marker = "- ";
        } else if (target === "numbered") {
          marker = "1. ";
        } else if (numberedPrefix && !wasTask) {
          // Task target on a numbered line → keep the original `N.` so
          // the user gets `8. [ ] body` instead of `- [ ] body`. Matches
          // the Live-mode behavior where toggling Task List on a numbered
          // item just prepends `[ ]` to the existing row.
          marker = `${numberedPrefix[1]}. [ ] `;
        } else {
          marker = "- [ ] ";
        }
        nextLine = `${indent}${marker}${body}`;
      }
      const before = value.slice(0, lineStart);
      const after = value.slice(lineEnd);
      const newValue = `${before}${nextLine}${after}`;
      setDraft(newValue);
      // Move the caret to the end of the rewritten line — feels natural
      // when the user keeps typing right after the toggle.
      const nextCaret = lineStart + nextLine.length;
      queueMicrotask(() => {
        ta.focus();
        ta.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [setDraft],
  );
  const formatBulletList = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleBulletList();
    else applySourceListMarker("bullet");
  }, [editingMode, applySourceListMarker]);
  const formatOrderedList = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleOrderedList();
    else applySourceListMarker("numbered");
  }, [editingMode, applySourceListMarker]);
  const formatTaskList = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleTaskList();
    else applySourceListMarker("task");
  }, [editingMode, applySourceListMarker]);
  const formatBlockquote = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleBlockquote();
    else wrapSelection("> ", "");
  }, [editingMode, wrapSelection]);
  const formatCodeBlock = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.toggleCodeBlock();
    else wrapSelection("```\n", "\n```");
  }, [editingMode, wrapSelection]);
  const formatHorizontalRule = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.insertHorizontalRule();
    else wrapSelection("\n---\n", "");
  }, [editingMode, wrapSelection]);
  // Insert a 2×2 table at the caret. In live mode TipTap's table extension
  // renders it as an interactive ProseMirror node (TableNodeView adds the
  // hover "+ Add column / + Add row" affordances). In source mode we drop
  // the equivalent markdown snippet so the user can keep editing raw.
  const formatTable = useCallback(() => {
    if (editingMode === "live") liveEditorRef.current?.insertTable(2, 2);
    else wrapSelection("\n|     |     |\n| --- | --- |\n|     |     |\n", "");
  }, [editingMode, wrapSelection]);
  // Insert a numbered footnote at the caret + append its `[^N]: ` definition
  // at the end of the document. `N` is the next number not already used in
  // the draft, so repeated inserts don't collide.
  const formatFootnote = useCallback(() => {
    const used = new Set<number>();
    const re = /\[\^(\d+)\]/g;
    let m: RegExpExecArray | null = re.exec(draft);
    while (m) {
      used.add(Number(m[1]));
      m = re.exec(draft);
    }
    let n = 1;
    while (used.has(n)) n++;
    const marker = `[^${n}]`;
    // Use a non-empty placeholder so the definition line keeps its leading
    // space after TipTap's markdown serializer (which trims trailing
    // whitespace on each line) round-trips it. A trailing space alone gets
    // stripped, turning `[^1]: ` into `[^1]:` — which GFM no longer
    // recognises as a footnote definition, so the reading view falls back to
    // plain text. Keeping a placeholder word fixes that and gives the user an
    // obvious spot to type over.
    const definition = `[^${n}]: footnote text`;

    if (editingMode === "live") {
      // Insert the inline marker via TipTap (preserves the caret around the
      // marker). The definition is appended by mutating the draft, which
      // triggers LivePreviewEditor's value-sync to re-render the document —
      // the caret then lands wherever TipTap drops it after setContent, which
      // is acceptable for footnote insertion.
      liveEditorRef.current?.insertText(marker);
      setDraft((prev) => {
        if (prev.includes(definition)) return prev;
        const trimmed = prev.replace(/\s+$/, "");
        return `${trimmed}\n\n${definition}`;
      });
      return;
    }
    // Source mode — textarea.
    const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
    if (!el || typeof el.setSelectionRange !== "function") return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setDraft((prev) => {
      const before = prev.slice(0, start);
      const after = prev.slice(end);
      const body = before + marker + after;
      if (body.includes(definition)) return body;
      const trimmed = body.replace(/\s+$/, "");
      return `${trimmed}\n\n${definition}`;
    });
    const caret = start + marker.length;
    el.focus();
    queueMicrotask(() => el.setSelectionRange(caret, caret));
  }, [draft, editingMode]);

  // Insert a block-level Obsidian callout (`> [!note] title\n> body`) at the
  // current caret. Unlike `wrapSelection`, this guarantees the marker lands at
  // the START of a line (markdown blockquotes ignore `> ` mid-line) and seeds
  // a body line + a trailing blank so the user can immediately type into the
  // title row, then Enter into the body row.
  const formatCallout = useCallback(() => {
    // Source mode — textarea path. Computes "where the current line starts"
    // so the `> ` prefix lands at column 0.
    if (editingMode !== "live") {
      const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
      if (!el || typeof el.setSelectionRange !== "function") return;
      const start = el.selectionStart;
      const lineStart = (() => {
        let i = start;
        while (i > 0 && draft[i - 1] !== "\n") i--;
        return i;
      })();
      // If the current line already has content, push the callout onto a new
      // line so we don't end up with `existing text> [!note] …` inline.
      const needsLeadingBreak = lineStart !== start;
      const template = `${needsLeadingBreak ? "\n" : ""}> [!note] \n> \n`;
      setDraft((prev) => prev.slice(0, start) + template + prev.slice(start));
      // Park the caret after `[!note] ` so the title-row is the next thing
      // the user types.
      const caret = start + template.indexOf("\n") - 1 + (needsLeadingBreak ? 0 : 0);
      el.focus();
      queueMicrotask(() => el.setSelectionRange(caret + 1, caret + 1));
      return;
    }
    // Live mode — TipTap doesn't understand Obsidian callout markup, so we
    // can't ask it for a blockquote node and put the marker inside. Instead,
    // mutate the draft directly; the LivePreviewEditor's value-sync rebuilds
    // the document with the new content. The cursor lands wherever TipTap
    // drops it after setContent, which is acceptable for a block insert.
    setDraft((prev) => {
      const trimmed = prev.replace(/\s+$/, "");
      const sep = trimmed.length === 0 ? "" : "\n\n";
      return `${trimmed}${sep}> [!note] \n> \n`;
    });
  }, [draft, editingMode]);

  // Click handler for the source-mode textarea: detects when the click lands
  // inside a `[^N]` reference and opens the inline definition editor next to
  // it. The textarea's `selectionStart` after the click is the click's index
  // in the string — we then look for any footnote ref whose range covers
  // that index.
  const handleSourceClick = useCallback(
    (e: React.MouseEvent<HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      // Wait one tick — selectionStart isn't updated until after the click
      // event has finished bubbling.
      queueMicrotask(() => {
        const pos = el.selectionStart;
        const re = /\[\^([^\]\n]+)\]/g;
        let m: RegExpExecArray | null = re.exec(draft);
        while (m) {
          const start = m.index;
          const end = start + m[0].length;
          if (pos >= start && pos <= end) {
            const label = m[1] ?? "";
            // Find the matching definition: `[^label]: ...` on its own line.
            const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const defRe = new RegExp(
              `^\\[\\^${escaped}\\]:\\s*([^\\n]*)`,
              "m",
            );
            const defMatch = draft.match(defRe);
            const initial = (defMatch?.[1] ?? "").trim();
            // Anchor the popup just below the clicked reference. Using the
            // mouse coords keeps it close even when wrapped text shifts the
            // reference around (vs. a textarea-based row calculation).
            setFootnoteEdit({
              label,
              initial,
              x: e.clientX,
              y: e.clientY + 18,
            });
            return;
          }
          m = re.exec(draft);
        }
      });
    },
    [draft],
  );

  // Persist a new footnote-definition text to the draft. Replaces the
  // existing `[^label]: ...` line if present, otherwise appends one at the
  // end of the document. Empty `text` is allowed — it just blanks the
  // definition (the line stays so the reference still resolves).
  const saveFootnoteDef = useCallback(
    (label: string, text: string) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const defRe = new RegExp(
        `^\\[\\^${escaped}\\]:[^\\n]*`,
        "m",
      );
      setDraft((prev) => {
        const replacement = `[^${label}]: ${text}`;
        if (defRe.test(prev)) {
          return prev.replace(defRe, replacement);
        }
        const trimmed = prev.replace(/\s+$/, "");
        return `${trimmed}\n\n${replacement}`;
      });
    },
    [],
  );

  const formatInsertLink = useCallback(() => {
    // Match Obsidian's "Add link" exactly: drop `[[]]` at the caret with
    // the cursor parked between the two closing brackets so the user can
    // start typing the target immediately and the WikilinkSuggestion
    // popup fires against the `[[` trigger.
    //
    // Routes through `insertText("[[]]", 2)` in live mode — the
    // `caretOffset: 2` puts the caret 2 chars into the inserted range,
    // landing between `[[` and `]]`. Source mode uses `wrapSelection`
    // (textarea has no popup but the wrap math is identical).
    //
    // History note: feat/bugs1/2/4 all carried the same bug — the case
    // comment promised "drop `[[]]` ... with the cursor between the
    // braces" but the implementation was `insertText("[[")` (no closing
    // brackets, caret stranded at end). The user had to type `]]` to
    // close, which made the popup's query "]]" — exactly the screenshot
    // QA flagged. This restores the documented intent.
    if (editingMode === "live") {
      liveEditorRef.current?.insertText("[[]]", 2);
    } else {
      wrapSelection("[[", "]]");
    }
  }, [editingMode, wrapSelection]);

  // "Add external link" — inserts `[selection]()` with the caret placed
  // inside the parens. Replaces the older `wrapSelection("[", "](url)")`
  // behavior, which left a literal `url` placeholder string in the note.
  const formatInsertExternalLink = useCallback(() => {
    if (editingMode === "live") {
      liveEditorRef.current?.insertExternalLink();
      return;
    }
    const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
    if (!el || typeof el.setSelectionRange !== "function") return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setDraft((prev) => {
      const selected = prev.slice(start, end);
      return prev.slice(0, start) + `[${selected}]()` + prev.slice(end);
    });
    el.focus();
    // Caret lands between the two parens: `[selection](|)`
    const selectedLength = end - start;
    const caret = start + 1 + selectedLength + 2;
    queueMicrotask(() => el.setSelectionRange(caret, caret));
  }, [editingMode]);

  // "Add link" — inserts `[[selection]]` with the caret placed inside the
  // closing brackets so the wikilink-autocomplete popup picks up the next
  // keystroke. Replaces the older `wrapSelection("[[", "]]")` which left
  // the caret AFTER `]]`, so the popup never saw the typed query.
  const formatInsertInternalLink = useCallback(() => {
    if (editingMode === "live") {
      liveEditorRef.current?.insertInternalLink();
      return;
    }
    const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
    if (!el || typeof el.setSelectionRange !== "function") return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    setDraft((prev) => {
      const selected = prev.slice(start, end);
      return prev.slice(0, start) + `[[${selected}]]` + prev.slice(end);
    });
    el.focus();
    const selectedLength = end - start;
    const caret = start + 2 + selectedLength;
    queueMicrotask(() => el.setSelectionRange(caret, caret));
  }, [editingMode]);

  // Compute every match index of `findQuery` in the live draft. The user
  // sees a `currentMatch + 1 / matches.length` chip in the find bar; nav
  // arrows cycle by index, wrapping at the ends.
  //
  // SCOPE: in Live / Reading modes we skip the frontmatter prefix —
  // those modes don't render frontmatter as searchable body text (it
  // lives in the Properties pane), so counting frontmatter hits would
  // inflate the chip past what the user sees highlighted in the body.
  // This matches real Obsidian, where find never matches frontmatter or
  // the inline title in the rendered views. Source mode exposes the
  // raw markdown including frontmatter, so it keeps the full-draft
  // search behavior.
  const matches = useMemo(() => {
    if (!findQuery) return [] as number[];
    const haystack = draft.toLowerCase();
    const needle = findQuery.toLowerCase();
    const out: number[] = [];
    const startOffset =
      editingMode === "source" ? 0 : frontmatterPrefixRef.current.length;
    let from = startOffset;
    while (from <= haystack.length) {
      const idx = haystack.indexOf(needle, from);
      if (idx === -1) break;
      out.push(idx);
      // Advance past this hit; `+1` guarantees progress even on empty match
      // edge cases (a zero-length needle would be impossible here since the
      // outer guard rejects empty queries, but we keep the safety).
      from = idx + Math.max(needle.length, 1);
    }
    return out;
  }, [draft, findQuery, editingMode]);
  const [matchIndex, setMatchIndex] = useState(0);

  // Reset to the first match whenever the query (or matches list) changes,
  // and select that match in the textarea.
  useEffect(() => {
    setMatchIndex(0);
  }, [findQuery]);

  // Paint the find highlights whenever query / matchIndex / findOpen change.
  // Three surfaces are possible:
  //   - Source mode  → <textarea[data-obs-editor]> (use setSelectionRange)
  //   - Live mode    → contentEditable div[data-obs-editor] (CSS Highlights)
  //   - Reading mode → article[data-obs-editor]            (CSS Highlights)
  // The CSS Custom Highlight API (Highlight + CSS.highlights, Chrome 105+/
  // Safari 17.2+/Firefox 140+) lets us color arbitrary DOM Ranges without
  // mutating the document — safe to use over ProseMirror's contentEditable.
  useEffect(() => {
    const clearHighlights = () => {
      if (typeof CSS !== "undefined" && CSS.highlights) {
        CSS.highlights.delete("obs-find-match");
        CSS.highlights.delete("obs-find-match-current");
      }
    };

    if (!findOpen || matches.length === 0 || !findQuery) {
      clearHighlights();
      return;
    }
    const idx = matchIndex % matches.length;
    const start = matches[idx];
    if (start == null) return;
    const el = document.querySelector<HTMLElement>("[data-obs-editor]");
    if (!el) return;

    // ----- Source mode (textarea) — native selection highlight -----
    if (el instanceof HTMLTextAreaElement) {
      clearHighlights();
      // Modern browsers persist a textarea's selection even when it isn't
      // focused, so we set the range directly — no .focus() call, which would
      // otherwise steal focus from the find input on every keystroke.
      el.setSelectionRange(start, start + findQuery.length);
      // Manually scroll the editor's scroll container so the matched line is
      // visible. The textarea auto-grows to fit its content (no internal
      // scrollbar), so the outer `[data-obs-editor-scroll]` div is what we
      // adjust.
      const scroller =
        (el.closest("[data-obs-editor-scroll]") as HTMLElement | null) ??
        (el.closest(".overflow-y-auto") as HTMLElement | null);
      if (scroller) {
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
        const linesBefore =
          draft.slice(0, start).match(/\n/g)?.length ?? 0;
        const taTop =
          el.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top +
          scroller.scrollTop;
        const lineTop = taTop + linesBefore * lineHeight;
        const inView =
          lineTop >= scroller.scrollTop &&
          lineTop + lineHeight <= scroller.scrollTop + scroller.clientHeight;
        if (!inView) {
          scroller.scrollTo({
            top: Math.max(0, lineTop - scroller.clientHeight / 3),
            behavior: "smooth",
          });
        }
      }
      return;
    }

    // ----- Live / Reading mode — CSS Custom Highlights for ALL matches -----
    if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight === "undefined") {
      return; // Feature-detection bail; older browsers just lose highlights.
    }
    const needle = findQuery.toLowerCase();
    const allRanges: Range[] = [];
    let currentRange: Range | null = null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let ordinal = 0;
    let node: Node | null = walker.nextNode();
    while (node) {
      const text = node.textContent ?? "";
      const lower = text.toLowerCase();
      let from = 0;
      while (true) {
        const i = lower.indexOf(needle, from);
        if (i === -1) break;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + needle.length);
        allRanges.push(range);
        if (ordinal === idx) currentRange = range;
        ordinal++;
        from = i + needle.length;
      }
      node = walker.nextNode();
    }
    if (allRanges.length === 0) {
      clearHighlights();
      return;
    }
    // Only paint the persistent all-matches highlight when the user
    // turned "Find all" on. By default we just highlight the current
    // match; the other ranges still exist in `allRanges` (so Up/Down
    // can navigate to them), they're just not visually painted.
    if (highlightAll) {
      CSS.highlights.set("obs-find-match", new Highlight(...allRanges));
    } else {
      CSS.highlights.delete("obs-find-match");
    }
    if (currentRange) {
      CSS.highlights.set("obs-find-match-current", new Highlight(currentRange));
      // Scroll the active match into view inside the editor's scroll
      // container. Centering it (clientHeight/3 offset) keeps a comfortable
      // amount of context above the hit.
      const scroller =
        (el.closest("[data-obs-editor-scroll]") as HTMLElement | null) ??
        (el.closest(".overflow-y-auto") as HTMLElement | null);
      if (scroller) {
        const rect = currentRange.getBoundingClientRect();
        const containerRect = scroller.getBoundingClientRect();
        if (rect.top < containerRect.top || rect.bottom > containerRect.bottom) {
          scroller.scrollTop +=
            rect.top - containerRect.top - scroller.clientHeight / 3;
        }
      }
    }
  }, [findOpen, matches, matchIndex, findQuery, highlightAll]);

  // Clear any DOM highlights when the find bar closes or the pane unmounts —
  // CSS.highlights is global, so a leaked Highlight would keep coloring text
  // even after the bar goes away.
  useEffect(() => {
    if (findOpen) return;
    if (typeof CSS !== "undefined" && CSS.highlights) {
      CSS.highlights.delete("obs-find-match");
      CSS.highlights.delete("obs-find-match-current");
    }
  }, [findOpen]);

  const findNext = useCallback(() => {
    if (matches.length === 0) return;
    setMatchIndex((i) => (i + 1) % matches.length);
  }, [matches.length]);

  const findPrev = useCallback(() => {
    if (matches.length === 0) return;
    setMatchIndex((i) => (i - 1 + matches.length) % matches.length);
  }, [matches.length]);

  // Replace just the currently-highlighted match with `replaceQuery`. After
  // the swap, point `matchIndex` at the SAME position so the next-match
  // navigation moves forward naturally (the new matches array recomputes
  // from the updated draft).
  const replaceOne = useCallback(() => {
    if (matches.length === 0 || !findQuery) return;
    const idx = matchIndex % matches.length;
    const start = matches[idx];
    if (start == null) return;
    setDraft((prev) =>
      prev.slice(0, start) + replaceQuery + prev.slice(start + findQuery.length),
    );
  }, [matches, matchIndex, findQuery, replaceQuery]);

  // Replace every occurrence in one shot. Using `split + join` keeps it
  // case-sensitive-equal to the matches we displayed (split uses literal
  // matching, not regex, so special characters in the query are safe).
  // For case-insensitive whole-file replace, we'd need to rebuild from
  // `matches` offsets — keeping it simple matches Obsidian's default.
  const replaceAll = useCallback(() => {
    if (!findQuery) return;
    setDraft((prev) => {
      // Use the case-insensitive `matches` list to do the swap; walk
      // backward so earlier offsets stay valid as we mutate the tail.
      let out = prev;
      for (let i = matches.length - 1; i >= 0; i--) {
        const start = matches[i];
        if (start == null) continue;
        out = out.slice(0, start) + replaceQuery + out.slice(start + findQuery.length);
      }
      return out;
    });
  }, [matches, findQuery, replaceQuery]);

  // Append a new blank-valued property to the note's frontmatter. If no
  // frontmatter block exists yet we create one at the top; otherwise we
  // splice a new `key: ` line in just before the closing `---`. Picks a
  // unique key by suffixing a counter when "property" is already taken.
  const addFileProperty = useCallback(() => {
    if (!isMarkdown) return;
    const id = activeItem?.id;
    if (id == null) return;
    // Defer the actual frontmatter mutation to the PropertiesPane's inline
    // `AddPropertyRow`. Dispatching `obs:add-file-property` causes:
    //   • PropertiesSlot to force the structured pane to render even when
    //     "Properties in document" is set to Hidden / Source
    //   • PropertiesPane to open the AddPropertyRow with the name input
    //     focused and the suggestion list visible
    //   • The PATCH (and hence the new frontmatter line) to land only after
    //     the user commits a real name — clicking outside cancels with no
    //     side-effects, and no placeholder "property" / "property 2" keys
    //     get written to disk.
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("obs:add-file-property", { detail: { itemId: id } }),
      );
    }
  }, [isMarkdown, activeItem]);

  // Editor-scoped hotkey listener. The global handler dispatches `obs:command`
  // for every matched hotkey; we react to the editor-specific ones here.
  // Gated by `isFocused` so a split workspace doesn't apply Ctrl+F / bold /
  // italic / etc. to every pane at once — only the focused leaf responds.
  useEffect(() => {
    if (!isFocused) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ commandId: string }>).detail;
      if (!detail) return;
      switch (detail.commandId) {
        case "markdown:toggle-preview":
          setViewMode((m) => (m === "reading" ? "editing" : "reading"));
          break;
        case "markdown:toggle-source": {
          // Source mode = raw markdown textarea. Only toggle back to Live
          // Preview when we're ACTUALLY rendering source (editing + source).
          // From Reading view (regardless of the stale `editingMode`), enter
          // Source. Without this gate, hitting the toggle from Reading view
          // could flip the underlying editing mode to Live instead of taking
          // the user into Source. Bug 78.
          const inSource = !isReading && editingMode === "source";
          if (inSource) {
            setEditingMode("live");
          } else {
            setViewMode("editing");
            setEditingMode("source");
          }
          break;
        }
        // Explicit mode-setter commands fired by the workspace status bar's
        // mode picker. Unlike `markdown:toggle-*`, these jump directly to
        // the chosen mode (no toggle semantics), so the user can pick from
        // the menu and land on the requested state regardless of where
        // they were.
        case "markdown:set-reading":
          setViewMode("reading");
          break;
        case "markdown:set-source":
          setViewMode("editing");
          setEditingMode("source");
          break;
        case "markdown:set-live":
          setViewMode("editing");
          setEditingMode("live");
          break;
        case "editor:toggle-bold":
          if (isMarkdown && !isReading) formatBold();
          break;
        case "editor:toggle-italics":
          if (isMarkdown && !isReading) formatItalic();
          break;
        case "editor:insert-link":
        case "editor:add-link":
          // Both ids map to the same handler — `editor:add-link` is fired by
          // the EditorContextMenu's "Add link" item, `editor:insert-link` is
          // the hotkey-bound command. Either way, drop `[[]]` at the caret
          // (or wrap the current selection) with the cursor between the
          // braces so the user can immediately type the link target.
          if (isMarkdown && !isReading) formatInsertLink();
          break;
        case "editor:add-external-link":
          if (isMarkdown && !isReading) formatInsertExternalLink();
          break;
        case "editor:open-search":
          if (isMarkdown && !isReading) setFindMode("find");
          break;
        case "editor:open-search-replace":
          if (isMarkdown && !isReading) setFindMode("replace");
          break;
        case "editor:save-now":
          // Explicit save (Ctrl+S / command palette "Save current file").
          // Autosave already runs on a debounce, so we just flush the
          // pending draft early — flushSave is a no-op if nothing's dirty.
          // Read through a ref because `flushSave` is declared further
          // down in this component, after this listener — a direct
          // reference would land in the TDZ. The focused-leaf gate above
          // ensures only one pane responds.
          void flushSaveRef.current?.();
          break;
        case "bookmarks:bookmark-current-view":
          if (activeItem) setModalOpen(true);
          break;
        case "backlinks:show-in-document":
          // Tab-menu "Backlinks in document" — toggle the per-tab override.
          // Both menus (tab right-click + editor more-menu) share the
          // same hook, so the checkmark on either side flips in lock-step.
          // Scroll into view only when toggling ON, and only for markdown
          // items (canvas / .base files have no body backlinks to show).
          if (isMarkdown && activeItem) {
            const willShow = !showBacklinksAtBottom;
            toggleBacklinksInDocument();
            if (willShow) {
              // Defer the scroll a tick so the freshly-mounted section
              // lands in the DOM before we measure it.
              queueMicrotask(() => {
                inlineBacklinksRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              });
            }
          }
          break;
        case "file:add-property":
          if (isMarkdown) addFileProperty();
          break;
        case "templates:insert": {
          // Open the picker regardless of the current tab state — the user
          // should always be able to *see* what templates exist. The actual
          // insertion is gated inside `insertTemplateAtCursor` so picking a
          // template on a new/empty tab silently surfaces a notice instead
          // of throwing.
          const folder = templatesSettings?.folder?.trim() ?? "";
          if (!folder) {
            // No folder configured → surface a top-right toast instead of
            // opening the picker with an empty list. Matches Obsidian's
            // "Failed to list templates. No template folder configured."
            // notice and gives the user a clearer signal that they need
            // to set the folder in Settings → Templates first.
            dispatchNotice(
              "Failed to list templates. No template folder configured.",
            );
            break;
          }
          setInsertTemplateOpen(true);
          break;
        }
        // Additional formatting commands — each reuses an existing
        // `format*` handler already used by the right-click menu, so the
        // hotkey just bridges the same path. All gated on markdown +
        // editing mode for parity with bold/italic.
        case "editor:toggle-strikethrough":
          if (isMarkdown && !isReading) formatStrikethrough();
          break;
        case "editor:toggle-highlight":
          if (isMarkdown && !isReading) formatHighlight();
          break;
        case "editor:toggle-numbered-list":
          if (isMarkdown && !isReading) formatOrderedList();
          break;
        case "editor:toggle-checklist":
          if (isMarkdown && !isReading) formatTaskList();
          break;
      }
    };
    window.addEventListener("obs:command", handler);
    return () => window.removeEventListener("obs:command", handler);
  }, [
    isFocused,
    isMarkdown,
    isReading,
    // `editingMode` is read by the `markdown:toggle-source` branch so the
    // hotkey decides between "toggle off" and "enter source" based on the
    // currently rendered mode. Without this dep the closure could fire the
    // toggle against stale state. Bug 78.
    editingMode,
    formatBold,
    formatItalic,
    formatInsertLink,
    formatStrikethrough,
    formatHighlight,
    formatOrderedList,
    formatTaskList,
    activeItem,
    addFileProperty,
    showBacklinksAtBottom,
    toggleBacklinksInDocument,
  ]);

  // Build the source-mode keystroke handler from settings. Re-created when
  // settings change so each keystroke reads the latest config; setDraft is a
  // stable React setState reference so the dep list stays small.
  const keyHandler = useMemo(
    () =>
      makeKeyHandler(
        {
          autoPairBrackets,
          autoPairMarkdown,
          smartLists,
          indentUsingTabs,
          indentVisualWidth,
        },
        setDraft,
      ),
    [
      autoPairBrackets,
      autoPairMarkdown,
      smartLists,
      indentUsingTabs,
      indentVisualWidth,
    ],
  );

  // Indentation guides — thin vertical lines at every indent column, drawn
  // as a background gradient so we don't need an overlay element. `1ch` is
  // the width of "0"; in the editor's sans-serif font this is a close
  // approximation of one tab-stop. We offset the pattern by `indentVisualWidth`
  // so the first guide lands at the first *indent stop* (column 4), not at
  // x=0 right next to the line-number gutter — otherwise it reads as a stray
  // vertical rule next to the gutter, not as an indent indicator.
  const guidesStyle: React.CSSProperties = indentationGuides
    ? {
        backgroundImage:
          "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px)",
        backgroundSize: `${indentVisualWidth}ch 100%`,
        backgroundRepeat: "repeat",
        backgroundPositionX: `${indentVisualWidth}ch`,
      }
    : {};

  // Single save routine used by both the debounced autosave and explicit
  // `flushSave` callers. Reads the latest draft via `draftRef` so it can
  // run from a stable callback without re-creating on every keystroke.
  const runSave = useCallback(async () => {
    if (activeItemId == null || !isMarkdown) return;
    if (loadedItemIdRef.current !== activeItemId) return;
    const snapshot = draftRef.current;
    if (snapshot === lastSavedRef.current) return;
    setSaving(true);
    try {
      await mutationFetcher<ItemDetail>(
        `/api/vault/items/${activeItemId}`,
        { arg: { content: snapshot } },
        "PATCH",
      );
      lastSavedRef.current = snapshot;
      // Tell sibling windows about the new content so a popup + main app
      // stay in lockstep without polling. Our own window's source id is
      // attached so we don't react to our own broadcast.
      postNoteSync({ type: "save", itemId: activeItemId, content: snapshot });
      // Don't full-revalidate items list — content isn't shown there.
      // Do revalidate the graph: `[[wiki]]` links inside the content drive
      // the graph's edges, and the server re-parses them on save.
      mutate("/api/graph");
      // Search results are SWR-cached by query URL (`/api/search?q=...`).
      // The cache doesn't know content changed under it, so the left-
      // sidebar Search panel keeps showing stale hits until it remounts
      // (which is why switching tabs "fixed" it). Invalidate every search
      // key so the panel refetches on next render — keeps results live as
      // the user types. Also nuke backlinks AND outgoing-links endpoints
      // since both depend on wikilinks inside the saved content. Without
      // the outgoing flush, replacing text in the editor leaves the right
      // sidebar's "Links / Unlinked mentions" view stale and made bug 8
      // (QA round 2) look like the replace had stripped wikilinks.
      mutate(
        (key) =>
          typeof key === "string" &&
          (key.startsWith("/api/search") ||
            key.startsWith("/api/backlinks") ||
            key.startsWith("/api/outgoing")),
      );
    } catch {
      // Keep the previous saved snapshot so isDirty stays accurate. If we
      // had set this to "" and the current draft is also "", isDirty would
      // collapse to false and the failure would silently look "clean".
    } finally {
      setSaving(false);
    }
  }, [activeItemId, isMarkdown, mutate]);

  // Force-run the autosave immediately, cancelling any pending debounced
  // run. Used when an external surface (e.g. "Search for selection" in
  // the right-click menu) needs the latest content to be persisted before
  // it queries the backend — otherwise just-typed text isn't searchable
  // until the 500ms debounce elapses.
  const flushSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await runSave();
  }, [runSave]);

  // Mirror of `flushSave` exposed to the obs:command listener above. The
  // listener is declared earlier in this component so it can't reference
  // `flushSave` directly without hitting the TDZ; instead it reads
  // `flushSaveRef.current` which we keep updated each render.
  const flushSaveRef = useRef(flushSave);
  useEffect(() => {
    flushSaveRef.current = flushSave;
  }, [flushSave]);

  // Debounced auto-save (500 ms). The `loadedItemIdRef` guard prevents the
  // race where draft still holds the previous tab's text after a switch.
  useEffect(() => {
    if (activeItemId == null || !isMarkdown) return;
    if (loadedItemIdRef.current !== activeItemId) return;
    if (draft === lastSavedRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void runSave();
    }, 500);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [draft, activeItemId, isMarkdown, runSave]);

  const handleBookmarkSave = async (payload: {
    title?: string;
    group_id?: number | null;
  }) => {
    if (!activeItem) return;
    if (existingBookmark) {
      await mutationFetcher(`/api/bookmarks/${existingBookmark.id}`, {
        arg: {
          title: payload.title ?? null,
          group_id: payload.group_id ?? null,
        },
        method: "PATCH",
      });
    } else {
      await mutationFetcher("/api/bookmarks", {
        arg: {
          vault_item_id: activeItem.id,
          title: payload.title,
          group_id: payload.group_id ?? null,
        },
      });
    }
    await mutate("/api/bookmarks");
  };

  const handleBookmarkRemove = async () => {
    if (bookmarksForItem.length === 0) return;
    await Promise.all(
      bookmarksForItem.map((b) =>
        mutationFetcher(`/api/bookmarks/${b.id}`, { method: "DELETE" }),
      ),
    );
    await mutate("/api/bookmarks");
  };

  // Delete current item — route through the shell's `file:delete` command so
  // the styled DeleteFileDialog (and its "Don't ask again" preference) drives
  // the confirmation. The shell handler does the DELETE, broadcasts the sync,
  // and prunes every tab pointing at the dead item.
  const handleDelete = useCallback(() => {
    if (!activeItem) return;
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("obs:command", { detail: { commandId: "file:delete" } }),
    );
  }, [activeItem]);

  const handleCopyPath = useCallback(async () => {
    if (!activeItem) return;
    if (typeof navigator === "undefined") return;
    await navigator.clipboard.writeText(activeItem.path);
  }, [activeItem]);

  // Inline title commit — fired by EditableHeading on Enter / blur. PATCHes
  // `name` directly (the same endpoint the RenameDialog uses), then refreshes
  // the items list + tells sibling windows. A 409 means a sibling with the
  // same name already exists; surface that as an inline popover beneath the
  // heading via `titleError` (auto-dismisses in 900ms — see EditableHeading)
  // rather than a native browser alert.
  const handleTitleCommit = useCallback(
    async (newName: string) => {
      if (!activeItem) return;
      if (newName === activeItem.name) return;
      // Length cap (Windows MAX_PATH headroom). Show the same inline
      // popover the 409 duplicate-name path uses so the user sees the
      // error right below the heading without an OS-level alert.
      if (isVaultNameTooLong(newName)) {
        setTitleError(NAME_TOO_LONG_MESSAGE);
        return;
      }
      // Same character-set restriction the RenameDialog enforces. Surface
      // the error inline via `titleError` so the user sees what's wrong
      // right under the H1 without needing an OS alert.
      const charErr = validateFileName(newName);
      if (charErr) {
        setTitleError(charErr);
        return;
      }
      try {
        await mutationFetcher(`/api/vault/items/${activeItem.id}`, {
          arg: { name: newName },
          method: "PATCH",
        });
        await mutate("/api/vault/items");
        // Refresh every active Bases query so any open table reflects the
        // new name immediately (matches the "+ New" popover's behavior).
        await mutate(
          (key) => Array.isArray(key) && key[0] === "bases-query",
          undefined,
          { revalidate: true },
        );
        postNoteSync({ type: "rename", itemId: activeItem.id });
        setTitleError(null);
      } catch (err) {
        const msg =
          err instanceof ApiError && err.status === 409
            ? "There's already a file with the same name"
            : (err as Error).message;
        setTitleError(msg);
      }
    },
    [activeItem, mutate],
  );
  const clearTitleError = useCallback(() => setTitleError(null), []);

  // Dispatch a shell-level command — same bus the tab right-click menu uses,
  // so wiring is "do whatever clicking that item in the tab menu does".
  // Pass `tabId` so split / close / pin route to the leaf owning *this*
  // editor's active tab, not whatever leaf happens to be focused at the
  // moment of dispatch (focus may not have propagated if the user clicked
  // straight into the more-menu).
  const fireCommand = useCallback(
    (commandId: string) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent("obs:command", {
          detail: { commandId, tabId: activeTabId ?? null },
        }),
      );
    },
    [activeTabId],
  );

  // Textarea selection text — prefers the snapshot captured during the most
  // recent right-click (see `ctxSelectionRef`), falling back to the live
  // selection. This makes Copy / Cut work even when the browser clears the
  // selection on right-click (macOS / Linux behavior).
  const readSelection = useCallback((): {
    el: HTMLTextAreaElement | null;
    start: number;
    end: number;
    selected: string;
  } => {
    const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
    if (!el || typeof el.setSelectionRange !== "function") {
      return { el: null, start: 0, end: 0, selected: "" };
    }
    const snap = ctxSelectionRef.current;
    const start = snap?.start ?? el.selectionStart;
    const end = snap?.end ?? el.selectionEnd;
    return { el, start, end, selected: el.value.slice(start, end) };
  }, []);

  const handleCut = useCallback(async () => {
    // Live mode — let TipTap own cut. Reading the selection through the
    // handle ensures we copy the right ProseMirror slice without going
    // through the DOM textarea.
    if (editingMode === "live") {
      const live = liveEditorRef.current;
      if (!live) return;
      const selected = live.getSelection();
      if (!selected) return;
      try {
        await navigator.clipboard.writeText(selected);
      } catch {
        // Clipboard may be blocked (insecure context); still delete the
        // selection so the visible result stays consistent.
      }
      live.insertText("");
      return;
    }
    const { el, start, end, selected } = readSelection();
    if (!el || start === end) return;
    if (typeof navigator !== "undefined") {
      try {
        await navigator.clipboard.writeText(selected);
      } catch {
        // Silent fallback when clipboard is blocked.
      }
    }
    setDraft((prev) => prev.slice(0, start) + prev.slice(end));
    queueMicrotask(() => {
      el.focus();
      el.setSelectionRange(start, start);
    });
  }, [editingMode, readSelection]);

  const handleCopy = useCallback(async () => {
    if (editingMode === "live") {
      const live = liveEditorRef.current;
      if (!live) return;
      const selected = live.getSelection();
      if (!selected) return;
      try {
        await navigator.clipboard.writeText(selected);
      } catch {
        // Silent fallback when clipboard is blocked.
      }
      return;
    }
    const { selected } = readSelection();
    if (!selected) return;
    if (typeof navigator === "undefined") return;
    try {
      await navigator.clipboard.writeText(selected);
    } catch {
      // Silent fallback.
    }
  }, [editingMode, readSelection]);

  const handlePaste = useCallback(
    async (asPlain: boolean) => {
      if (typeof navigator === "undefined") return;
      let text: string;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        return;
      }
      // `asPlain` is a UX hint — clipboard.readText already returns plain
      // text. We keep the variant for parity with Obsidian's menu so a
      // future rich-paste mode can branch here.
      void asPlain;
      if (editingMode === "live") {
        liveEditorRef.current?.insertText(text);
        return;
      }
      const { el, start, end } = readSelection();
      if (!el) return;
      setDraft((prev) => prev.slice(0, start) + text + prev.slice(end));
      const caret = start + text.length;
      queueMicrotask(() => {
        el.focus();
        el.setSelectionRange(caret, caret);
      });
    },
    [editingMode, readSelection],
  );

  const handleSelectAll = useCallback(() => {
    if (editingMode === "live") {
      // queueMicrotask lets the context menu finish closing first — without
      // this the menu's own focus management can swallow the selection right
      // after the selection is set.
      queueMicrotask(() => {
        const live = liveEditorRef.current;
        // Prefer the handle's `selectAll` when present (uses TipTap's
        // command chain so the editor's internal state stays in sync).
        // Fall back to the DOM Selection API for ProseMirror so the menu
        // works even if the handle factory hasn't re-run after an HMR.
        if (live && typeof live.selectAll === "function") {
          live.selectAll();
          return;
        }
        live?.focus();
        const el = document.querySelector<HTMLElement>("[data-obs-editor]");
        if (!el) return;
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        if (!sel) return;
        sel.removeAllRanges();
        sel.addRange(range);
      });
      return;
    }
    const el = document.querySelector<HTMLTextAreaElement>("[data-obs-editor]");
    if (!el || typeof el.setSelectionRange !== "function") return;
    // Same deferral for the textarea path so the menu unmounts before we
    // refocus + select; otherwise the menu's blur handler can clear it.
    queueMicrotask(() => {
      el.focus();
      el.setSelectionRange(0, el.value.length);
    });
  }, [editingMode]);

  // Shared right-click handler — runs in both Source and Live modes. Captures
  // the click position, snapshots the textarea selection (Source) or the
  // word under the pointer (Live), opens the custom menu, and kicks off an
  // async spellcheck lookup that prepends suggestions when it returns.
  const handleEditorContextMenu = useCallback(
    (e: React.MouseEvent, surface: "source" | "live") => {
      e.preventDefault();
      setCtxSuggestions([]);
      ctxWordRef.current = null;
      ctxHeadingRef.current = null;
      ctxTableRef.current = null;

      if (surface === "source") {
        const ta = e.currentTarget as HTMLTextAreaElement;
        ctxSelectionRef.current = {
          start: ta.selectionStart,
          end: ta.selectionEnd,
        };
        ctxSelectedTextRef.current = ta.value.slice(
          ta.selectionStart,
          ta.selectionEnd,
        );
        const pos = ta.selectionStart;
        const w = findWordAt(ta.value, pos);
        if (w) {
          ctxWordRef.current = {
            word: w.word,
            replace: (next: string) => {
              setDraft((prev) => prev.slice(0, w.start) + next + prev.slice(w.end));
            },
          };
        }
        // Detect a heading line at the caret and capture a replace that
        // edits ONLY the inline text after the `#` prefix, so the heading
        // level is preserved on rename.
        const lineStart = ta.value.lastIndexOf("\n", pos - 1) + 1;
        const lineEndRaw = ta.value.indexOf("\n", pos);
        const lineEnd = lineEndRaw === -1 ? ta.value.length : lineEndRaw;
        const line = ta.value.slice(lineStart, lineEnd);
        const hm = line.match(/^(#{1,6})(\s+)(.*)$/);
        if (hm) {
          const hashes = hm[1];
          const sep = hm[2];
          const textStart = lineStart + hashes.length + sep.length;
          ctxHeadingRef.current = {
            level: hashes.length,
            text: hm[3],
            replace: (next: string) => {
              setDraft(
                (prev) =>
                  prev.slice(0, textStart) + next + prev.slice(lineEnd),
              );
            },
          };
        }
      } else {
        // Read the existing selection FIRST. If the user already has text
        // highlighted (the Cut/Copy gate cares about this), preserve it —
        // calling `setSelectionAtCoords` here would collapse it to the
        // click point, leaving the gate to read an empty string and grey
        // out Cut/Copy even though the user clearly selected something.
        const existingSelection = liveEditorRef.current?.getSelection() ?? "";
        if (!existingSelection) {
          // No selection → move the caret to the right-click point so
          // block-level commands fired from the menu (Paragraph → Heading
          // 1/2/3, blockquote, list…) target the block the user right-
          // clicked on, not wherever the caret happened to sit before.
          liveEditorRef.current?.setSelectionAtCoords(e.clientX, e.clientY);
        }
        const hit = liveEditorRef.current?.getWordAtClick(e.clientX, e.clientY);
        if (hit) ctxWordRef.current = hit;
        const head = liveEditorRef.current?.getHeadingAtClick(
          e.clientX,
          e.clientY,
        );
        if (head) ctxHeadingRef.current = head;
        // Table-cell context — the selection has already been moved to the
        // click point above, so `getTableContext` resolves to the cell the
        // user right-clicked. Null when the click lands outside any table.
        ctxTableRef.current =
          liveEditorRef.current?.getTableContext() ?? null;
        // ProseMirror positions don't index into the markdown `draft`
        // string, so we leave the range ref null but still capture the
        // selected TEXT — it's enough for the Cut/Copy enable gate (and
        // handleCopy / handleCut already read the selection via the live
        // editor handle, not from this ref).
        ctxSelectionRef.current = null;
        ctxSelectedTextRef.current = existingSelection;
      }

      setCtxMenu({ x: e.clientX, y: e.clientY });

      const hit = ctxWordRef.current;
      if (!hit) return;
      // Fire-and-forget — menu opens immediately at click point; suggestions
      // arrive a frame later and the menu re-renders.
      getSpellchecker()
        .then((sc) => {
          if (sc.correct(hit.word)) return;
          setCtxSuggestions(sc.suggest(hit.word).slice(0, 5));
        })
        .catch(() => {
          // Dictionary load failures fall through silently.
        });
    },
    [],
  );

  // Right-click menu — mirrors Obsidian's editor context menu layout from
  // the reference screenshot. Bold / Italic / Strikethrough / Highlight /
  // Inline code route through the format helpers above so they work in
  // both Live (visual) and Source (markdown) modes. Stubs for the items
  // upstream main has no consumer for yet (Search-for, Extract, Comment,
  // Clear formatting, Footnote, New base, Rename/Bookmark/Extract heading).
  const ctxMenuItems: ContextMenuItem[] = useMemo(() => {
    // `selected` here = the actual highlighted text at right-click time —
    // works for both surfaces (source snapshot + live editor selection).
    // The Source-mode-specific `ctxSelectionRef` still holds positions for
    // edits that splice into `draft`; it's unused here, just kept for the
    // Source-mode `readSelection()` path used by Cut/Copy handlers below.
    const selected = ctxSelectedTextRef.current;
    const hasSelection = selected.length > 0;
    const truncated =
      selected.length > 24 ? selected.slice(0, 24) + "…" : selected;

    // Heading info — captured at right-click time by `handleEditorContextMenu`
    // for whichever surface (Source or Live) the click landed on. Used for
    // both the Paragraph submenu's heading checkmarks AND the Rename-this-
    // heading menu entry below.
    const heading = ctxHeadingRef.current;
    const headingLevel = heading?.level ?? 0;

    // Spellcheck suggestions for the word under the right-click pointer.
    // Empty in the common case (word is correct or no word under cursor).
    const word = ctxWordRef.current;
    const suggestionItems: ContextMenuItem[] =
      word && ctxSuggestions.length > 0
        ? [
            ...ctxSuggestions.map<ContextMenuItem>((s) => ({
              kind: "item",
              label: s,
              onSelect: () => word.replace(s),
            })),
            { kind: "separator" },
          ]
        : [];

    // Table row/column items — when the right-click lands inside a table
    // cell, Obsidian REPLACES the normal editor menu with a slim 4-item
    // table menu (Row / Column / Sort A→Z / Sort Z→A). We mirror that by
    // returning early below when `tableCtx` is non-null.
    const tableCtx = ctxTableRef.current;
    const tableMenu: ContextMenuItem[] | null = tableCtx
      ? [
          {
            kind: "item",
            label: "Row",
            submenu: [
              {
                kind: "item",
                label: "Add row above",
                onSelect: () => tableCtx.addRowAbove(),
              },
              {
                kind: "item",
                label: "Add row below",
                onSelect: () => tableCtx.addRowBelow(),
              },
              { kind: "separator" },
              {
                kind: "item",
                label: "Move row up",
                disabled: tableCtx.rowIndex === 0,
                onSelect: () => tableCtx.moveRowUp(),
              },
              {
                kind: "item",
                label: "Move row down",
                disabled: tableCtx.rowIndex >= tableCtx.rowCount - 1,
                onSelect: () => tableCtx.moveRowDown(),
              },
              { kind: "separator" },
              {
                kind: "item",
                label: "Duplicate row",
                onSelect: () => tableCtx.duplicateRow(),
              },
              {
                kind: "item",
                label: "Delete row",
                onSelect: () => tableCtx.deleteRow(),
              },
            ],
          },
          {
            kind: "item",
            label: "Column",
            submenu: [
              {
                kind: "item",
                label: "Add column to the left",
                onSelect: () => tableCtx.addColumnLeft(),
              },
              {
                kind: "item",
                label: "Add column to the right",
                onSelect: () => tableCtx.addColumnRight(),
              },
              { kind: "separator" },
              {
                kind: "item",
                label: "Move column left",
                disabled: tableCtx.colIndex === 0,
                onSelect: () => tableCtx.moveColumnLeft(),
              },
              {
                kind: "item",
                label: "Move column right",
                disabled: tableCtx.colIndex >= tableCtx.colCount - 1,
                onSelect: () => tableCtx.moveColumnRight(),
              },
              { kind: "separator" },
              {
                kind: "item",
                label: "Align left",
                checked: tableCtx.currentAlign === "left",
                onSelect: () => tableCtx.alignColumn("left"),
              },
              {
                kind: "item",
                label: "Align center",
                checked: tableCtx.currentAlign === "center",
                onSelect: () => tableCtx.alignColumn("center"),
              },
              {
                kind: "item",
                label: "Align right",
                checked: tableCtx.currentAlign === "right",
                onSelect: () => tableCtx.alignColumn("right"),
              },
              { kind: "separator" },
              {
                kind: "item",
                label: "Duplicate column",
                onSelect: () => tableCtx.duplicateColumn(),
              },
              {
                kind: "item",
                label: "Delete column",
                onSelect: () => tableCtx.deleteColumn(),
              },
            ],
          },
          {
            kind: "item",
            label: "Sort by column (A to Z)",
            onSelect: () => tableCtx.sortByColumn("asc"),
          },
          {
            kind: "item",
            label: "Sort by column (Z to A)",
            onSelect: () => tableCtx.sortByColumn("desc"),
          },
        ]
      : null;

    // Inside a table cell WITHOUT a selection → REPLACE the menu entirely
    // with the slim 4-item table menu. With a selection, fall through to
    // the normal text menu (Format / Cut / Copy / etc.) so the user can
    // act on the highlighted text — mirrors Obsidian's behavior.
    if (tableMenu && !hasSelection) return tableMenu;

    return [
      ...suggestionItems,
      {
        kind: "item",
        label: "Add link",
        icon: LinkIcon,
        onSelect: () => formatInsertInternalLink(),
      },
      {
        kind: "item",
        label: "Add external link",
        icon: ExternalLink,
        // Stubbed until external-link insertion is wired. Drop `disabled`
        // and restore `onSelect: formatInsertExternalLink` when implementing.
        disabled: true,
      },
      { kind: "separator" },
      {
        kind: "item",
        label: hasSelection
          ? `Search for "${truncated}"`
          : "Search for selection",
        icon: SearchIcon,
        disabled: !hasSelection,
        onSelect: () => {
          // Snap the highlighted text in at click time. The ref is what
          // we captured at right-click; passing it via the obs:command
          // bus lets ObsidianApp drive the left-sidebar Search panel.
          //
          // Flush the pending autosave first — the backend search reads
          // saved content, so just-typed text wouldn't be findable
          // otherwise (would have to wait for the 500ms debounce). Fire-
          // and-forget the promise: dispatch the command AFTER the save
          // round-trips so results include what the user just typed.
          const q = ctxSelectedTextRef.current.trim();
          if (!q || typeof window === "undefined") return;
          void flushSave().then(() => {
            window.dispatchEvent(
              new CustomEvent("obs:command", {
                detail: { commandId: "search:query", query: q },
              }),
            );
          });
        },
      },
      {
        kind: "item",
        label: "Extract current selection…",
        icon: GitBranch,
        // Always disabled — no implementation yet, kept as a visual stub
        // so the menu layout still mirrors Obsidian's reference. Drop the
        // `disabled` flag and add an `onSelect` when wiring.
        disabled: true,
      },
      { kind: "separator" },
      (() => {
        // Per-mark active state — drives the checkmark on Bold / Italic /
        // Strikethrough / Highlight / Code in the Format submenu so the menu
        // mirrors what's actually applied to the right-clicked selection
        // (matches Obsidian's reference UX).
        //
        // Live mode: read directly off the ProseMirror selection via the
        //   handle.
        // Source mode: scan the markdown around the captured selection
        //   range for the matching delimiter pair.
        const liveActive = (mark: string): boolean =>
          editingMode === "live"
            ? (liveEditorRef.current?.isMarkActive(mark) ?? false)
            : false;
        const sourceWrapped = (open: string, close: string): boolean => {
          if (editingMode !== "source") return false;
          const range = ctxSelectionRef.current;
          if (!range) return false;
          const { start, end } = range;
          if (start === end) return false;
          return (
            draft.slice(start - open.length, start) === open &&
            draft.slice(end, end + close.length) === close
          );
        };
        const boldActive = liveActive("bold") || sourceWrapped("**", "**");
        const italicActive =
          liveActive("italic") ||
          sourceWrapped("*", "*") ||
          sourceWrapped("_", "_");
        const strikeActive = liveActive("strike") || sourceWrapped("~~", "~~");
        const highlightActive =
          liveActive("highlight") || sourceWrapped("==", "==");
        const codeActive = liveActive("code") || sourceWrapped("`", "`");
        // Math has two surface forms in Live mode (rendered atom + raw
        // `$src$` text); the editor handle's `isMathActive` covers both.
        // In Source mode, fall back to a `$..$` wrap check on the selection.
        const mathActive =
          editingMode === "live"
            ? (liveEditorRef.current?.isMathActive() ?? false)
            : sourceWrapped("$", "$");
        return {
          kind: "item" as const,
          label: "Format",
          icon: TypeIcon,
          submenu: [
            { kind: "item" as const, label: "Bold", icon: Bold, shortcut: "Ctrl+B", checked: boldActive, onSelect: formatBold },
            { kind: "item" as const, label: "Italic", icon: Italic, shortcut: "Ctrl+I", checked: italicActive, onSelect: formatItalic },
            { kind: "item" as const, label: "Strikethrough", icon: Strikethrough, checked: strikeActive, onSelect: formatStrikethrough },
            { kind: "item" as const, label: "Highlight", icon: Highlighter, checked: highlightActive, onSelect: formatHighlight },
            { kind: "separator" as const },
            { kind: "item" as const, label: "Code", icon: Code, checked: codeActive, onSelect: formatInlineCode },
            {
              kind: "item" as const,
              label: "Math",
              icon: Sigma,
              checked: mathActive,
              onSelect: formatInlineMath,
            },
            {
              kind: "item" as const,
              label: "Comment",
              icon: MessageSquare,
              onSelect: () => wrapSelection("%%", "%%"),
            },
            { kind: "separator" as const },
            {
              kind: "item" as const,
              label: "Clear formatting",
              icon: RemoveFormatting,
              onSelect: formatClearFormatting,
            },
          ],
        };
      })(),
      {
        kind: "item",
        label: "Paragraph",
        icon: Pilcrow,
        submenu: [
          { kind: "item", label: "Bullet list", icon: List, onSelect: formatBulletList },
          { kind: "item", label: "Numbered list", icon: ListOrdered, onSelect: formatOrderedList },
          { kind: "item", label: "Task list", icon: ListChecks, onSelect: formatTaskList },
          { kind: "separator" },
          { kind: "item", label: "Heading 1", icon: Heading1, checked: headingLevel === 1, onSelect: () => formatHeading(1) },
          { kind: "item", label: "Heading 2", icon: Heading2, checked: headingLevel === 2, onSelect: () => formatHeading(2) },
          { kind: "item", label: "Heading 3", icon: Heading3, checked: headingLevel === 3, onSelect: () => formatHeading(3) },
          { kind: "item", label: "Heading 4", icon: Heading4, checked: headingLevel === 4, onSelect: () => formatHeading(4) },
          { kind: "item", label: "Heading 5", icon: Heading5, checked: headingLevel === 5, onSelect: () => formatHeading(5) },
          { kind: "item", label: "Heading 6", icon: Heading6, checked: headingLevel === 6, onSelect: () => formatHeading(6) },
          { kind: "item", label: "Body", icon: AlignLeft, checked: headingLevel === 0, onSelect: () => formatHeading(0) },
          { kind: "separator" },
          { kind: "item", label: "Quote", icon: Quote, disabled: true },
        ],
      },
      {
        kind: "item",
        label: "Insert",
        icon: PlusIcon,
        submenu: [
          { kind: "item", label: "Footnote", icon: SquareAsterisk, disabled: true },
          {
            kind: "item",
            label: "Table",
            icon: TableIcon,
            onSelect: formatTable,
          },
          {
            kind: "item",
            label: "Callout",
            icon: MessageCircleWarning,
            disabled: true,
          },
          {
            kind: "item",
            label: "Horizontal rule",
            icon: Minus,
            onSelect: formatHorizontalRule,
          },
          { kind: "separator" },
          { kind: "item", label: "Code block", icon: Code, onSelect: formatCodeBlock },
          {
            kind: "item",
            label: "Math block",
            icon: Sigma,
            disabled: true,
          },
          {
            kind: "item",
            label: "New base",
            icon: Database,
            onSelect: insertBaseBlock,
          },
        ],
      },
      { kind: "separator" },
      // Cut / Copy require a non-empty selection — `disabled: !hasSelection`
      // greys them out and short-circuits the click handler so right-
      // clicking with nothing highlighted doesn't silently no-op (or
      // worse, cut/copy a stale snapshot). Matches Obsidian / VSCode.
      {
        kind: "item",
        label: "Cut",
        icon: Scissors,
        shortcut: "Ctrl+X",
        disabled: !hasSelection,
        onSelect: () => void handleCut(),
      },
      {
        kind: "item",
        label: "Copy",
        icon: CopyIcon,
        shortcut: "Ctrl+C",
        disabled: !hasSelection,
        onSelect: () => void handleCopy(),
      },
      {
        kind: "item",
        label: "Paste",
        icon: ClipboardPaste,
        shortcut: "Ctrl+V",
        onSelect: () => void handlePaste(false),
      },
      {
        kind: "item",
        label: "Paste as plain text",
        icon: ClipboardType,
        onSelect: () => void handlePaste(true),
      },
      {
        kind: "item",
        label: "Select all",
        icon: ListChecks,
        shortcut: "Ctrl+A",
        onSelect: handleSelectAll,
      },
    ];
  }, [
    draft,
    editingMode,
    ctxSuggestions,
    flushSave,
    insertBaseBlock,
    wrapSelection,
    handleCut,
    handleCopy,
    handlePaste,
    handleSelectAll,
    formatInsertExternalLink,
    formatInsertInternalLink,
    formatBold,
    formatItalic,
    formatStrikethrough,
    formatHighlight,
    formatInlineCode,
    formatHeading,
    formatBulletList,
    formatOrderedList,
    formatTaskList,
    formatBlockquote,
    formatCodeBlock,
    formatHorizontalRule,
    formatTable,
    formatFootnote,
    formatCallout,
  ]);

  // Items in the "More options" dropdown — mirror Obsidian's full menu so
  // the layout is recognizable. Items without a real consumer on main are
  // marked `disabled` (matches the same "saves only / no consumer yet"
  // pattern used elsewhere in this codebase).
  // `.base` tabs render a Bases table view that doesn't expose markdown-
  // editor surfaces — Backlinks-in-document, Reading view, Source mode,
  // Merge / Add file property / Export to PDF, and Find / Replace all
  // become no-ops or nonsense there. Build the menu in two arms so the
  // markdown branch stays byte-identical and the base branch matches
  // Obsidian's `.base` "..." menu (see the user's reference screenshot).
  const isBase = activeItem?.kind === "base";
  const moreMenuItems: MenuItem[] = !activeItem
    ? // Empty / "New tab" placeholder. Real Obsidian still shows the
      // three-dot menu here, scoped to the only actions that make
      // sense without a backing file: split the pane horizontally or
      // vertically. File-bound items (Rename, Bookmark, Find, …) all
      // reference a vault item that doesn't exist yet, so they're
      // omitted. Open-in-new-window is also surfaced so the user can
      // pop the empty tab out. (Matches QA round-2 bug 49.)
      [
        {
          kind: "item",
          label: "Split right",
          icon: SplitRightIcon,
          onSelect: () => fireCommand("workspace:split-vertical"),
        },
        {
          kind: "item",
          label: "Split down",
          icon: SplitDownIcon,
          onSelect: () => fireCommand("workspace:split-horizontal"),
        },
      ]
    : isCanvas
      // Canvas tabs use a stripped-down menu that matches Obsidian's actual
      // Canvas right-click menu. Items like Reading view, Source mode,
      // Backlinks-in-document, Find/Replace, Add-file-property, and
      // Merge-entire-file aren't meaningful for a canvas surface, so we
      // omit them entirely here.
      ? [
          {
            kind: "item",
            label: "Split right",
            icon: SplitRightIcon,
            onSelect: () => fireCommand("workspace:split-vertical"),
          },
          {
            kind: "item",
            label: "Split down",
            icon: SplitDownIcon,
            onSelect: () => fireCommand("workspace:split-horizontal"),
          },
          {
            kind: "item",
            label: "Open in new window",
            icon: PictureInPicture2,
            onSelect: () => fireCommand("workspace:open-in-new-window"),
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "Rename…",
            icon: PenLine,
            onSelect: () => fireCommand("workspace:edit-file-title"),
          },
          {
            kind: "item",
            label: "Move file to…",
            icon: FolderTree,
            onSelect: () => fireCommand("file:move"),
          },
          {
            kind: "item",
            // Flip label to "Edit bookmark" when the current note already has
            // a bookmark — same affordance the tab right-click and FileList
            // context menus show. The modal already opens in edit mode in
            // that case (it reads `existingBookmark`), so the label is the
            // only thing that needs to track the state.
            label: isBookmarked ? "Edit bookmark" : "Bookmark…",
            icon: BookmarkIcon,
            onSelect: () => setModalOpen(true),
          },
          { kind: "separator" },
          { kind: "item", label: "Export as image", icon: FileDown, disabled: true },
          { kind: "separator" },
          {
            kind: "item",
            label: "Copy path",
            icon: ClipboardAppIcon,
            disabled: true,
          },
          { kind: "separator" },
          { kind: "item", label: "Open version history", icon: History, disabled: true },
          { kind: "item", label: "Open linked view", icon: LinkAppIcon, disabled: true },
          { kind: "separator" },
          { kind: "item", label: "Open in default app", icon: ArrowUpRight, disabled: true },
          { kind: "item", label: "Reveal in Finder", icon: ArrowUpRight, disabled: true },
          { kind: "item", label: "Reveal file in navigation", icon: Folder, disabled: true },
          { kind: "separator" },
          {
            kind: "item",
            label: "Delete file",
            icon: Trash2,
            danger: true,
            onSelect: () => void handleDelete(),
          },
        ]
    : isBase
      ? [
          {
            kind: "item",
            label: "Split right",
            icon: SplitRightIcon,
            onSelect: () => fireCommand("workspace:split-vertical"),
          },
          {
            kind: "item",
            label: "Split down",
            icon: SplitDownIcon,
            onSelect: () => fireCommand("workspace:split-horizontal"),
          },
          {
            kind: "item",
            label: "Open in new window",
            icon: PictureInPicture2,
            onSelect: () => fireCommand("workspace:open-in-new-window"),
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "Rename…",
            icon: PenLine,
            onSelect: () => fireCommand("workspace:edit-file-title"),
          },
          {
            kind: "item",
            label: "Move file to…",
            icon: FolderTree,
            onSelect: () => fireCommand("file:move"),
          },
          {
            kind: "item",
            // Flip label to "Edit bookmark" when the current note already has
            // a bookmark — same affordance the tab right-click and FileList
            // context menus show. The modal already opens in edit mode in
            // that case (it reads `existingBookmark`), so the label is the
            // only thing that needs to track the state.
            label: isBookmarked ? "Edit bookmark" : "Bookmark…",
            icon: BookmarkIcon,
            onSelect: () => setModalOpen(true),
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "Copy path",
            icon: ClipboardAppIcon,
            disabled: true,
          },
          { kind: "separator" },
          { kind: "item", label: "Open version history", icon: History, disabled: true },
          { kind: "item", label: "Open linked view", icon: LinkAppIcon, disabled: true },
          { kind: "separator" },
          { kind: "item", label: "Open in default app", icon: ArrowUpRight, disabled: true },
          { kind: "item", label: "Show in system explorer", icon: ArrowUpRight, disabled: true },
          { kind: "item", label: "Reveal file in navigation", icon: Folder, disabled: true },
          { kind: "separator" },
          {
            kind: "item",
            label: "Delete file",
            icon: Trash2,
            danger: true,
            onSelect: () => void handleDelete(),
          },
        ]
      : [
        {
          kind: "item",
          label: "Backlinks in document",
          icon: BacklinksIcon,
          // Toggle the per-tab override. `checked` mirrors the merged
          // visibility (global setting OR per-tab override), so the tab
          // right-click menu and this more-menu always agree.
          checked: showBacklinksAtBottom,
          disabled: !isMarkdown,
          onSelect: () => {
            if (!isMarkdown) return;
            const willShow = !showBacklinksAtBottom;
            toggleBacklinksInDocument();
            if (willShow) {
              queueMicrotask(() => {
                inlineBacklinksRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              });
            }
          },
        },
        {
          kind: "item",
          label: "Reading view",
          icon: BookOpenIcon,
          checked: isReading,
          // Toggle off → back to editing when already in reading; otherwise
          // enter reading. Matches Obsidian where re-clicking a checked item
          // dismisses it instead of being a no-op.
          onSelect: () =>
            setViewMode((m) => (m === "reading" ? "editing" : "reading")),
        },
        // "Source mode" is hidden while in Reading view — switching the
        // editing sub-mode is meaningless when the editor surface isn't
        // visible. Re-appears as soon as the user flips back to editing.
        ...(!isReading
          ? ([
              {
                kind: "item",
                label: "Source mode",
                icon: Code2,
                checked: editingMode === "source",
                onSelect: () => {
                  setEditingMode((m) => (m === "source" ? "live" : "source"));
                },
              },
            ] as MenuItem[])
          : []),
        { kind: "separator" },
        // Shell-level commands — dispatched via the `obs:command` bus so the
        // same handler that runs for the tab right-click menu also runs here.
        {
          kind: "item",
          label: "Split right",
          icon: SplitRightIcon,
          onSelect: () => fireCommand("workspace:split-vertical"),
        },
        {
          kind: "item",
          label: "Split down",
          icon: SplitDownIcon,
          onSelect: () => fireCommand("workspace:split-horizontal"),
        },
        {
          kind: "item",
          label: "Open in new window",
          icon: PictureInPicture2,
          onSelect: () => fireCommand("workspace:open-in-new-window"),
        },
        // "Move to new window" intentionally omitted — real Obsidian's
        // three-dot editor menu doesn't include it (only the tab right-
        // click menu does). Keeping the surfaces aligned with the
        // reference UI.
        { kind: "separator" },
        {
          kind: "item",
          label: "Rename…",
          icon: PenLine,
          onSelect: () => fireCommand("workspace:edit-file-title"),
        },
        {
          kind: "item",
          label: "Move file to…",
          icon: FolderTree,
          onSelect: () => fireCommand("file:move"),
        },
        {
          kind: "item",
          label: isBookmarked ? "Edit bookmark" : "Bookmark…",
          icon: BookmarkIcon,
          onSelect: () => setModalOpen(true),
        },
        {
          kind: "item",
          label: "Merge entire file with…",
          icon: GitMerge,
          onSelect: () => fireCommand("file:merge"),
        },
        {
          kind: "item",
          label: "Add file property",
          icon: CirclePlus,
          disabled: !isMarkdown,
          onSelect: () => addFileProperty(),
        },
        { kind: "item", label: "Export to PDF…", icon: FileDown, disabled: true },
        { kind: "separator" },
        {
          kind: "item",
          label: "Find…",
          icon: FileSearch,
          onSelect: () => setFindMode("find"),
          disabled: !isMarkdown || isReading,
        },
        {
          kind: "item",
          label: "Replace…",
          icon: FileSearch,
          onSelect: () => setFindMode("replace"),
          disabled: !isMarkdown || isReading,
        },
        { kind: "separator" },
        {
          kind: "item",
          label: "Copy path",
          icon: ClipboardAppIcon,
          disabled: true,
        },
        { kind: "separator" },
        { kind: "item", label: "Open version history", icon: History, disabled: true },
        { kind: "item", label: "Open linked view", icon: LinkAppIcon, disabled: true },
        { kind: "separator" },
        { kind: "item", label: "Open in default app", icon: ArrowUpRight, disabled: true },
        { kind: "item", label: "Show in system explorer", icon: ArrowUpRight, disabled: true },
        { kind: "item", label: "Reveal file in navigation", icon: Folder, disabled: true },
        { kind: "separator" },
        {
          kind: "item",
          label: "Delete file",
          icon: Trash2,
          danger: true,
          onSelect: () => void handleDelete(),
        },
      ];

  const isDirty = draft !== lastSavedRef.current;

  // Backlinks count shown in the status bar. Same SWR key the BacklinksPanel
  // uses so we don't duplicate the request — when the user opens the right
  // sidebar, the cache is already warm. Skip the fetch entirely for empty
  // tabs / non-markdown items so we don't spam the endpoint with 404s.
  const backlinksKey =
    activeItem && activeItem.kind === "markdown"
      ? `/api/backlinks/${activeItem.id}/grouped`
      : null;
  const { data: backlinkGroups } = useSWR<BacklinkGroup[]>(backlinksKey, fetcher);
  const backlinkCount = useMemo(
    () =>
      (backlinkGroups ?? []).reduce(
        (acc, group) => acc + group.mentions.length,
        0,
      ),
    [backlinkGroups],
  );

  // The footer now lives at workspace level (WorkspaceStatusBar). This
  // EditorPane only broadcasts mode state when it owns the focus, so the
  // shared bar can mirror the current pane's mode picker. Single source of
  // truth for the real editor mode stays here. Bugs 12 + 13 in QA.
  useEffect(() => {
    if (!isFocused) return;
    window.dispatchEvent(
      new CustomEvent("obs:focused-mode-changed", {
        detail: {
          viewMode,
          editingMode,
          showStatusBar,
        },
      }),
    );
  }, [isFocused, viewMode, editingMode, showStatusBar]);

  return (
    <div className="flex-1 flex flex-col bg-obs-bg min-w-0 min-h-0 overflow-hidden">
      {/* Top bar — fixed 40px to match the per-pane ribbon and Obsidian's
          view header. `shrink-0` keeps the toolbar visible even when the
          pane is squeezed by deeply nested splits (bug 163). */}
      <div className="h-[40px] shrink-0 flex items-center px-2">
        <button
          className={navBtn}
          aria-label="Back"
          title="Back"
          onClick={onBack}
          disabled={!canBack}
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={navBtn}
          aria-label="Forward"
          title="Forward"
          onClick={onForward}
          disabled={!canForward}
        >
          <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
        </button>

        {/* Top-bar breadcrumb. `min-w-0` lets `truncate` actually clip the
            text inside the flex row — without it, the flex child refuses to
            shrink below its content width and long titles overflow the bar
            (sometimes off-screen). Click swaps the file-name portion for an
            inline `<input>` that PATCHes through `handleTitleCommit` on
            Enter/blur. The folder prefix (when present) stays static — only
            the file name is editable here, just like Obsidian. */}
        {isEmptyTab ? (
          <div
            className="flex-1 min-w-0 text-center text-[12.5px] text-obs-textMuted select-none truncate"
            title={breadcrumbTitle}
          >
            {breadcrumbTitle}
          </div>
        ) : (
          <div className="flex-1 min-w-0 mx-2 flex items-center justify-center gap-1 text-[12.5px] text-obs-textMuted">
            {breadcrumbFolder ? (
              <span className="truncate shrink min-w-0" title={breadcrumbFolder}>
                {breadcrumbFolder} /
              </span>
            ) : null}
            {editingBreadcrumb ? (
              <input
                ref={breadcrumbInputRef}
                value={breadcrumbDraft}
                onChange={(e) => {
                  setBreadcrumbDraft(e.target.value);
                  if (titleError) clearTitleError();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const next = breadcrumbDraft.trim();
                    setEditingBreadcrumb(false);
                    if (next && activeItem && next !== activeItem.name) {
                      void handleTitleCommit(next);
                    }
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setEditingBreadcrumb(false);
                    clearTitleError();
                  }
                }}
                onBlur={() => {
                  const next = breadcrumbDraft.trim();
                  setEditingBreadcrumb(false);
                  if (next && activeItem && next !== activeItem.name) {
                    void handleTitleCommit(next);
                  }
                }}
                aria-label="Rename file"
                className="min-w-0 max-w-full bg-obs-bg border border-obs-accent/60 rounded px-2 py-0.5 text-[12.5px] text-obs-textNormal outline-none focus:ring-1 focus:ring-obs-accent/60"
                style={{ width: `${Math.max(breadcrumbDraft.length, 8) + 2}ch` }}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!activeItem) return;
                  setBreadcrumbDraft(activeItem.name);
                  clearTitleError();
                  setEditingBreadcrumb(true);
                  queueMicrotask(() => {
                    const el = breadcrumbInputRef.current;
                    if (!el) return;
                    el.focus();
                    // Park the cursor at the end of the existing name rather
                    // than selecting it — matches Obsidian; the user can
                    // delete from there or click to reposition.
                    const end = el.value.length;
                    el.setSelectionRange(end, end);
                  });
                }}
                title={`${displayName}\nClick to rename`}
                className="truncate min-w-0 rounded px-2 py-0.5 hover:bg-white/[0.06] hover:text-obs-textNormal cursor-text"
              >
                {displayName}
              </button>
            )}
            {titleError && editingBreadcrumb ? (
              <span
                role="alert"
                className="absolute top-[42px] left-1/2 -translate-x-1/2 mt-1 px-2 py-1 bg-obs-red text-white text-[11.5px] rounded shadow z-10"
              >
                {titleError}
              </span>
            ) : null}
          </div>
        )}

        {isBookmarked ? (
          <button
            onClick={() => setModalOpen(true)}
            aria-label="Bookmarked"
            title="Bookmarked"
            className={`${navBtn} !text-obs-accent hover:!text-obs-accent`}
          >
            <Bookmark className="w-4 h-4" strokeWidth={1.5} fill="currentColor" />
          </button>
        ) : null}
        {/* Reading-view toggle — markdown-only. Hidden for canvas
            (no reading distinction) AND for `.base` files: a base
            tab renders a query-driven table, not editable prose,
            so there's no "edit" surface to switch into. The full
            three-way mode picker (Reading / Source / Live Preview)
            lives in the footer pencil — this top-right button stays
            as a one-click toggle between reading and editing. */}
        {isMarkdown ? (
          <button
            onClick={() => setViewMode(isReading ? "editing" : "reading")}
            aria-label={isReading ? "Current view: reading" : "Current view: editing"}
            title={
              isReading
                ? "Current view: reading\nClick to edit\nCtrl+Click to open to the right"
                : "Current view: editing\nClick to read\nCtrl+Click to open to the right"
            }
            className={navBtnActive}
          >
            {isReading ? (
              <Pencil className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <BookOpen className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>
        ) : null}
        {/* More-options menu — shown on every tab kind, including the
            empty / "New tab" placeholder. Real Obsidian renders a
            stripped-down three-dot menu there too (just `Split right` /
            `Split down` — QA round-2 bug 49). The `moreMenuItems`
            builder picks the appropriate item set based on
            `activeItem?.kind`; render only when there's at least one
            item so we don't show a button that opens an empty menu. */}
        {moreMenuItems.length > 0 ? (
          <div className="relative">
            <button
              aria-label="More options"
              title="More options"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((v) => !v)}
              className={navBtn}
            >
              <MoreHorizontal className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <Menu
              open={moreMenuOpen}
              onClose={() => setMoreMenuOpen(false)}
              items={moreMenuItems}
              width={260}
            />
          </div>
        ) : null}
      </div>

      {/* In-file find / replace overlay. Triggered by `editor:open-search`
          (Ctrl+F) or `editor:open-search-replace`. The editor itself stays
          interactive while the bar is open. */}
      {findOpen ? (
        <FindBar
          mode={findMode === "replace" ? "replace" : "find"}
          query={findQuery}
          replaceValue={replaceQuery}
          totalMatches={matches.length}
          currentMatch={
            matches.length === 0 ? 0 : (matchIndex % matches.length) + 1
          }
          highlightAll={highlightAll}
          onToggleHighlightAll={() => setHighlightAll((v) => !v)}
          onQueryChange={setFindQuery}
          onReplaceChange={setReplaceQuery}
          onNext={findNext}
          onPrev={findPrev}
          onReplaceOne={replaceOne}
          onReplaceAll={replaceAll}
          onToggleMode={() =>
            setFindMode((m) => (m === "replace" ? "find" : "replace"))
          }
          onClose={() => {
            setFindMode("closed");
            setFindQuery("");
            setReplaceQuery("");
            // Reset "Find all" so the next open (find OR replace) starts
            // at the default "current-match only" state. Without this,
            // a stale toggle from the previous session would leak into
            // the next one — confusing because the user expects the
            // bar to behave the same every time they open it.
            setHighlightAll(false);
          }}
          onReplaceFocus={() => {
            // Match Obsidian: focusing the Replace input deselects the
            // current match in the document so the user isn't left
            // staring at a stale highlight they can't navigate from
            // the replace input. Match navigation state (matchIndex)
            // is untouched — pressing Enter still replaces the right hit.
            const editor = document.querySelector<HTMLElement>("[data-obs-editor]");
            if (editor instanceof HTMLTextAreaElement) {
              // Source mode: collapse the native textarea selection.
              const caret = editor.selectionStart ?? 0;
              editor.setSelectionRange(caret, caret);
            }
            if (typeof CSS !== "undefined" && CSS.highlights) {
              // Live / reading mode: drop the CSS Custom Highlights.
              CSS.highlights.delete("obs-find-match");
              CSS.highlights.delete("obs-find-match-current");
            }
          }}
        />
      ) : null}

      {/* Content — Editor settings:
            - readable_line_length → toggles the centered max-width
            - rtl                 → switches reading + editing to right-to-left
            - properties_in_document=Hidden → strips YAML frontmatter from reading view
            - inline_title         → gates the H1 title above the content
            - line_numbers         → renders a gutter beside the textarea
            - indentation_guides   → background gradient under the textarea
            - auto_pair / smart_lists / indent → handled by the key handler
       */}
      {/* Force LTR — matches the pre-merge feat/graphs orientation. The `rtl`
          editor-setting now drives `dir` on the textarea only, not the whole
          editor pane, so titles and chrome always read left-to-right. */}
      <div
        ref={editorScrollRef}
        className="flex-1 overflow-y-auto"
        data-obs-editor-scroll
        dir="ltr"
      >
        {isEmptyTab ? (
          <div className="h-full w-full flex flex-col items-center justify-center gap-3 text-obs-accent text-[14px]">
            <button
              onClick={() => fireCommand("file:create-new-file")}
              className="hover:underline"
            >
              Create new note (Ctrl + N)
            </button>
            <button
              onClick={() => fireCommand("file:open-quick-switcher")}
              className="hover:underline"
            >
              Go to file (Ctrl + O)
            </button>
            <button onClick={onCloseActiveTab} className="hover:underline">
              Close
            </button>
          </div>
        ) : activeItem?.kind === "base" ? (
          // .base files render as a live Bases table view, not a text editor.
          // Unlike markdown notes, base files do NOT get a big `text-[34px]`
          // inline title — the file name already shows in the top-bar
          // breadcrumb, and a duplicate heading above the Bases table makes
          // the layout look broken (and pushes the table down for no reason).
          // Matches desktop Obsidian: base tabs go straight from breadcrumb
          // → optional frontmatter properties → table.
          //
          // Bases tables get the full pane width AND height — the table
          // is a data grid, not prose, so the readable-line-length cap
          // that suits body text actively hurts here (cramped columns,
          // lots of empty gutter), and the deep `pt-14 pb-20` margins
          // leave huge dead zones above and below the rows. Render
          // edge-to-edge horizontally and use `h-full flex flex-col` so
          // the table fills the pane vertically — frontmatter properties
          // (if any) sit at the top, the BasesView grows to fill the
          // remaining height, and the column header / rows align with
          // the pane's bottom edge instead of stopping mid-screen.
          <div className="h-full flex flex-col px-4 pt-2 pb-2">
            {/* `.base` files are pure YAML configs — the file IS the bases
                schema, not metadata above a body. Prepending a `---` block
                via the properties endpoint would split the YAML into two
                documents and `bases_write._load` would silently drop the
                bases body on the next save. So we pass `itemId={undefined}`
                here: any frontmatter the file already contains still
                renders read-only, but the "+ Add property" / inline-edit
                affordances are hidden (matches Obsidian's behavior — no
                Properties pane on .base files). */}
            <PropertiesSlot
              mode={propertiesMode}
              properties={parsed.properties}
              itemId={undefined}
              frontmatterRaw={frontmatterPrefixRef.current}
            />
            {/* `flex-1 min-h-0` lets BasesView claim every remaining
                vertical pixel after the optional Properties block at top.
                Without `min-h-0` the implicit `min-height: auto` on flex
                items would refuse to shrink below the BasesView's
                intrinsic content height — fine when there are few rows,
                but it cancels the flex sizing the moment the row set is
                tall. */}
            <div className="flex-1 min-h-0 flex flex-col">
              <BasesView
                source={parsed.body || ""}
                title={displayName}
                itemId={activeItem?.id}
                expectedUpdatedAt={detail?.updated_at ?? null}
              />
            </div>
          </div>
        ) : activeItem?.kind === "canvas" ? (
          // Canvas surface — owns its own pan/zoom + persistence loop.
          // Mounted with `key` so switching between canvas tabs forces a
          // fresh load instead of carrying over the previous file's state.
          //
          // Matches Obsidian: canvases never render the inline-title H1
          // above the surface. The file name only appears in the top-bar
          // breadcrumb (where right-click/click already drive rename and
          // the standard tab-context-menu actions), so a contenteditable
          // H1 here would just leak the macOS system menu (Cut/Copy/Paste/
          // Look up) on right-click instead of an Obsidian-style menu.
          <div className="h-full flex flex-col">
            <div className="flex-1 min-h-0">
              <CanvasView key={activeItem.id} itemId={activeItem.id} />
            </div>
          </div>
        ) : !isMarkdown ? (
          // folder placeholder — viewers for these aren't built yet.
          <div
            className={`${readableLineLength ? "max-w-[760px] mx-auto" : ""} px-12 pt-14 pb-20`}
          >
            {inlineTitle ? (
              <EditableHeading
                value={displayName}
                onCommit={(next) => void handleTitleCommit(next)}
                error={titleError}
                onErrorClear={clearTitleError}
                validate={validateFileName}
                className="text-[34px] leading-tight font-extrabold text-obs-textNormal tracking-tight outline-none cursor-text"
              />
            ) : null}
            <p className="mt-6 text-[13px] text-obs-textFaint italic">
              {activeItem?.kind.toUpperCase()} files don&apos;t have a text editor view.
            </p>
          </div>
        ) : isReading ? (
          <div
            className={`${readableLineLength ? "max-w-[760px] mx-auto" : ""} px-12 pt-14 pb-20`}
          >
            {inlineTitle ? (
              <EditableHeading
                value={displayName}
                onCommit={(next) => void handleTitleCommit(next)}
                error={titleError}
                onErrorClear={clearTitleError}
                validate={validateFileName}
                className="text-[34px] leading-tight font-extrabold text-obs-textNormal tracking-tight mb-6 outline-none cursor-text"
              />
            ) : null}
            <PropertiesSlot
              mode={effectivePropertiesMode}
              properties={parsed.properties}
              itemId={activeItem?.id}
              frontmatterRaw={frontmatterPrefixRef.current}
              hideAdd
            />
            <article
              data-obs-editor="true"
              className="prose prose-invert max-w-none text-obs-textNormal leading-relaxed [&_a]:text-obs-accent [&_code]:bg-white/[0.06] [&_code]:px-1 [&_code]:rounded [&_h1]:text-[28px] [&_h2]:text-[22px] [&_h3]:text-[18px] [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
              style={{ fontSize: `${fontSize}px` }}
            >
              <ReactMarkdown
                // remarkMath parses `$…$` (inline) and `$$…$$` (block)
                // into AST math nodes; rehypeKatex transforms those into
                // KaTeX-rendered HTML at view time. Same pipeline real
                // Obsidian's Reading mode uses.
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeKatex]}
                components={{
                  // Paragraphs: first lift `![[X]]` embeds (block-level so we
                  // render as a fragment), then resolve `[[X]]` wikilinks
                  // inline, then highlight `#tag` chips.
                  p({ children, ...props }) {
                    const withEmbeds = renderWithEmbeds(children, items);
                    if (withEmbeds !== null) return <>{withEmbeds}</>;
                    const withWiki = renderWithWikilinks(children) ?? children;
                    const withTags = renderWithTags(withWiki) ?? withWiki;
                    const withHl = renderWithHighlights(withTags) ?? withTags;
                    return <p {...props}>{withHl}</p>;
                  },
                  // List items and table cells run through the same pipeline.
                  li({ children, ...props }) {
                    const withWiki = renderWithWikilinks(children) ?? children;
                    const withTags = renderWithTags(withWiki) ?? withWiki;
                    const withHl = renderWithHighlights(withTags) ?? withTags;
                    return <li {...props}>{withHl}</li>;
                  },
                  td({ children, ...props }) {
                    const withWiki = renderWithWikilinks(children) ?? children;
                    const withTags = renderWithTags(withWiki) ?? withWiki;
                    const withHl = renderWithHighlights(withTags) ?? withTags;
                    return <td {...props}>{withHl}</td>;
                  },
                  // Obsidian callout syntax (`> [!NOTE] title\n> body`) lives
                  // inside a standard blockquote. The custom renderer peeks at
                  // the first paragraph and swaps to a styled callout box when
                  // the marker is present; ordinary blockquotes fall through.
                  blockquote: CalloutBlockquote,
                  // Global guard: any anchor in a rendered note becomes inert
                  // for external URLs. We render those as plain spans (with a
                  // muted-accent underline so the source intent is still
                  // visible) instead of clickable <a>, so a click never
                  // navigates the browser off-origin. Internal anchors
                  // (`#section`, relative) pass through unchanged.
                  a({ href, children, ...rest }) {
                    if (isExternalUrl(href)) {
                      return (
                        <span
                          className="text-obs-accent/70 underline decoration-dotted cursor-default"
                          title="External link disabled in this app"
                        >
                          {children}
                        </span>
                      );
                    }
                    return (
                      <a href={href} {...rest}>
                        {children}
                      </a>
                    );
                  },
                  // Inline Bases blocks: ```base YAML ``` fences render as a
                  // live read-only BasesView, not a code block. The `pre`
                  // override skips its own wrapper for base blocks so the
                  // BasesView renders as a top-level div (valid HTML —
                  // can't nest <div> inside <pre>). Multiple ```base```
                  // fences in one note render as independent tables; each
                  // BasesView owns its own filter/sort state and SWR cache.
                  pre({ children, ...rest }) {
                    if (isValidElement(children)) {
                      const codeChild = children as React.ReactElement<{
                        className?: string;
                      }>;
                      if (codeChild.props.className?.includes("language-base")) {
                        return <>{children}</>;
                      }
                    }
                    return <pre {...rest}>{children}</pre>;
                  },
                  code({ className, children, ...props }) {
                    const match = /language-(\w+)/.exec(className ?? "");
                    if (match?.[1] === "base") {
                      const source =
                        typeof children === "string"
                          ? children
                          : Array.isArray(children)
                            ? children.join("")
                            : String(children ?? "");
                      return (
                        <div className="my-4 not-prose">
                          <BasesView source={source.replace(/\n$/, "")} />
                        </div>
                      );
                    }
                    return (
                      <code className={className} {...props}>
                        {children}
                      </code>
                    );
                  },
                }}
              >
                {htmlTablesToGfm(
                  unescapeObsidianSyntax(stripObsidianComments(parsed.body)),
                )}
              </ReactMarkdown>
            </article>
            {showInlineBacklinks && activeItem ? (
              <div ref={inlineBacklinksRef}>
                <InDocumentBacklinks itemId={activeItem.id} />
              </div>
            ) : null}
          </div>
        ) : editingMode === "live" ? (
          // Live Preview wrapper grows to its natural content height (no
          // `h-full`) so the in-document backlinks can sit INSIDE the same
          // container, directly below the editor body. With `h-full` the
          // wrapper was viewport-tall while the contentEditable could
          // overflow beyond it — that's what made the backlinks visually
          // overlap with the note text. Now the outer
          // `data-obs-editor-scroll` does all the scrolling cleanly.
          <div className="flex flex-col">
            {(inlineTitle || effectivePropertiesMode !== "Hidden") ? (
              <div
                className={`${readableLineLength ? "max-w-[760px] mx-auto w-full" : ""} px-12 pt-14`}
              >
                {inlineTitle ? (
                  // EditableHeading replaces a plain <h1> so the user can
                  // rename the note by editing the inline title (Enter
                  // commits via handleTitleCommit → PATCH name).
                  <EditableHeading
                    value={displayName}
                    onCommit={(next) => void handleTitleCommit(next)}
                    error={titleError}
                    onErrorClear={clearTitleError}
                validate={validateFileName}
                    className="text-[34px] leading-tight font-extrabold text-obs-textNormal tracking-tight mb-4 outline-none cursor-text"
                  />
                ) : null}
                <PropertiesSlot
                  mode={effectivePropertiesMode}
                  properties={parsed.properties}
                  itemId={activeItem?.id}
                  frontmatterRaw={frontmatterPrefixRef.current}
                  hideAdd
                />
              </div>
            ) : null}
            <LivePreviewEditor
              ref={liveEditorRef}
              value={parsed.body}
              onChange={(newBody) => setDraft(frontmatterPrefixRef.current + newBody)}
              onPlainTextChange={(text) => {
                if (activeItemId != null) {
                  notePlainTextStore.set(activeItemId, text);
                }
              }}
              fontSize={fontSize}
              spellcheck={spellcheck}
              spellcheckLang={spellcheckLang}
              readableLineLength={readableLineLength}
              rtl={rtl}
              lineNumbers={lineNumbers}
              indentationGuides={indentationGuides}
              indentVisualWidth={indentVisualWidth}
              strictLineBreaks={strictLineBreaks}
              convertPastedHtml={convertPastedHtml}
              foldHeading={foldHeading}
              foldIndent={foldIndent}
              // Title is rendered by EditorPane above the Properties pane to
              // match Obsidian's Title → Properties → Body order; pass false
              // here so the editor doesn't render a second title.
              inlineTitle={false}
              displayName={displayName}
              onContextMenu={(e) => handleEditorContextMenu(e, "live")}
              items={items}
              useWikilinks={useWikilinks}
              autoPairBrackets={autoPairBrackets}
              autoPairMarkdown={autoPairMarkdown}
              smartLists={smartLists}
              indentUsingTabs={indentUsingTabs}
            />
            {showInlineBacklinks && activeItem ? (
              <div
                ref={inlineBacklinksRef}
                className={`${readableLineLength ? "max-w-[760px] mx-auto w-full" : ""} px-12 pb-20`}
              >
                <InDocumentBacklinks itemId={activeItem.id} />
              </div>
            ) : null}
          </div>
        ) : (
          // Source mode — same shape as Live Preview: drop `h-full` so the
          // wrapper grows to its natural content height. The textarea has
          // its own auto-grow effect (it sets `height = scrollHeight` on
          // every value change — see SourceTextarea), so removing `h-full`
          // doesn't shrink the editing area; it just lets the backlinks
          // section sit below without overlapping. Bottom padding shrunk to
          // match the live-mode wrapper (no `pb-20`) so the Linked mentions
          // block sits directly under the textarea — the extra padding was
          // pushing them well past where the original Obsidian places them
          // (bug 51 in QA).
          <div
            className={`${readableLineLength ? "max-w-[760px] mx-auto" : ""} px-12 pt-14 pb-4`}
          >
            {inlineTitle ? (
              <EditableHeading
                value={displayName}
                onCommit={(next) => void handleTitleCommit(next)}
                error={titleError}
                onErrorClear={clearTitleError}
                validate={validateFileName}
                className="text-[34px] leading-tight font-extrabold text-obs-textNormal tracking-tight mb-6 outline-none cursor-text"
              />
            ) : null}
            <SourceTextarea
              value={draft}
              onChange={setDraft}
              spellcheck={spellcheck}
              spellcheckLang={spellcheckLang}
              fontSize={fontSize}
              lineNumbers={lineNumbers}
              indentVisualWidth={indentVisualWidth}
              guidesStyle={guidesStyle}
              keyHandler={keyHandler}
              rtl={rtl}
              foldHeading={foldHeading}
              foldIndent={foldIndent}
              vimKeyBindings={vimKeyBindings}
              convertPastedHtml={convertPastedHtml}
              // Find-overlay state — empty query short-circuits to no overlay.
              findQuery={findOpen ? findQuery : ""}
              currentMatchStart={
                findOpen && matches.length > 0
                  ? matches[matchIndex % matches.length] ?? null
                  : null
              }
              onContextMenu={(e) => handleEditorContextMenu(e, "source")}
              onClick={handleSourceClick}
            />
            {showInlineBacklinks && activeItem ? (
              <div ref={inlineBacklinksRef}>
                <InDocumentBacklinks itemId={activeItem.id} />
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Status bar moved to WorkspaceStatusBar — see ObsidianApp. */}


      {/* Custom right-click menu — replaces the browser's native menu while
          right-clicking inside the editor. Spellcheck suggestions appear at
          the top when nspell flags the word under the pointer. */}
      {ctxMenu ? (
        <ContextMenu
          open
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenuItems}
          onClose={() => {
            setCtxMenu(null);
            ctxSelectionRef.current = null;
            ctxWordRef.current = null;
            setCtxSuggestions([]);
          }}
        />
      ) : null}

      {/* View-options popover, opened by double-clicking in the editor's
          gutter (only when a template was inserted this session — see the
          dblclick listener above). Unlike `ContextMenu`, this popover
          stays open across toggle clicks so the user can flip several
          settings in one visit. Dismisses on outside mousedown / Escape. */}
      {templateOptionsMenu ? (
        <TemplateViewOptionsPopover
          x={templateOptionsMenu.x}
          y={templateOptionsMenu.y}
          readableLineLength={readableLineLength}
          lineNumbers={lineNumbers}
          inlineTitle={inlineTitle}
          onToggleReadableLineLength={toggleReadableLineLength}
          onToggleLineNumbers={toggleLineNumbers}
          onToggleInlineTitle={toggleInlineTitle}
          onClose={() => setTemplateOptionsMenu(null)}
        />
      ) : null}

      <BookmarkModal
        open={modalOpen}
        item={activeItem}
        groups={groups}
        existing={existingBookmark}
        onClose={() => setModalOpen(false)}
        onSave={handleBookmarkSave}
        onRemove={existingBookmark ? handleBookmarkRemove : undefined}
      />

      <InsertTemplateModal
        open={insertTemplateOpen}
        folder={templatesSettings?.folder ?? ""}
        onClose={() => setInsertTemplateOpen(false)}
        onPick={(raw) => {
          // Flip the flag here (in addition to inside
          // `insertTemplateAtCursor`) so it's set whenever the user picks
          // a template from the modal — independent of the insertion
          // path's guards (kind/reading mode/etc.). This is what enables
          // the double-click view-options popover.
          setHasInsertedTemplate(true);
          insertTemplateAtCursor(raw);
        }}
      />

      {/* Heading rename modal — fed by the right-click Rename this heading
          menu item. The dialog already handles trim / no-op / submit-on-Enter
          so we just translate its `onSubmit(newName)` into the captured
          surface-specific replace callback. */}
      <RenameDialog
        open={headingRename != null}
        initialName={headingRename?.text ?? ""}
        error={null}
        onClose={() => setHeadingRename(null)}
        onSubmit={(next) => {
          const target = headingRename;
          if (!target) return;
          // Collapse newlines so a paste accident can't split the heading
          // across lines (which would silently change the document shape).
          const cleaned = next.replace(/[\r\n]+/g, " ").trim();
          if (cleaned && cleaned !== target.text) target.replace(cleaned);
          setHeadingRename(null);
        }}
      />

      {/* Inline footnote-definition editor — pops up next to a `[^N]` ref
          when the user clicks it in source mode. Saves the typed text back
          into the matching `[^N]: …` line at the bottom of the document. */}
      <FootnotePopup
        open={footnoteEdit != null}
        label={footnoteEdit?.label ?? ""}
        initial={footnoteEdit?.initial ?? ""}
        x={footnoteEdit?.x ?? 0}
        y={footnoteEdit?.y ?? 0}
        onClose={() => setFootnoteEdit(null)}
        onSave={(text) => {
          if (footnoteEdit) saveFootnoteDef(footnoteEdit.label, text);
        }}
      />
    </div>
  );
}

interface SourceTextareaProps {
  value: string;
  onChange: (next: string) => void;
  spellcheck: boolean;
  spellcheckLang: string;
  fontSize: number;
  lineNumbers: boolean;
  indentVisualWidth: number;
  guidesStyle: React.CSSProperties;
  keyHandler: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /**
   * Active find query — when non-empty, every occurrence in `value` is
   * painted with an accent-tinted overlay behind the textarea text. Empty
   * string disables the overlay (cheap exit so we don't render a sibling
   * `<pre>` for every keystroke when Find isn't open).
   */
  findQuery: string;
  /**
   * Character offset (into `value`) of the currently-focused match. The
   * overlay uses this to paint the active hit with a stronger accent tint
   * than the rest, mirroring the live-preview behavior.
   */
  currentMatchStart: number | null;
  /** Display setting → flips the textarea (and its gutter) to right-to-left. */
  rtl: boolean;
  /** Display setting → renders a clickable chevron next to heading lines. */
  foldHeading: boolean;
  /** Display setting → renders a clickable chevron next to indented blocks. */
  foldIndent: boolean;
  /**
   * Advanced setting → reserved for a future modal-editor binding. Currently
   * forwarded so the textarea can show a small "VIM" indicator and stay
   * out of the way until the codemirror-vim dep ships.
   */
  vimKeyBindings: boolean;
  /**
   * Advanced setting → when false, paste HTML clipboard content as-is
   * (raw HTML lands in the textarea). When true, the existing turndown
   * helper converts HTML → Markdown on paste.
   */
  convertPastedHtml: boolean;
  onContextMenu?: (e: React.MouseEvent<HTMLTextAreaElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLTextAreaElement>) => void;
}

// In-file find / replace overlay shown above the editor when Ctrl+F
// (editor:open-search) or the Replace menu item fires. Layout mirrors the
// Obsidian reference: a wide rounded input box per row, navigation +
// utility icons OUTSIDE the box. Enter advances to next match; Shift+Enter
// goes back; Escape closes.
interface FindBarProps {
  mode: "find" | "replace";
  query: string;
  replaceValue: string;
  totalMatches: number;
  currentMatch: number;
  /** "Find all" toggle state — true paints every match, false only the
   *  current one. Tooltip stays "Find all" in both states; the visual
   *  pressed-state on the button tells the user which mode is active. */
  highlightAll: boolean;
  onToggleHighlightAll: () => void;
  onQueryChange: (q: string) => void;
  onReplaceChange: (v: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onToggleMode: () => void;
  onClose: () => void;
  /** Fired when the Replace input gains focus. Obsidian deselects the
   *  current-match highlight on the document at that point so the user
   *  isn't staring at a selection they can't interact with. */
  onReplaceFocus?: () => void;
}

// Reusable wide input box that wraps a search icon + input + an optional
// count chip. Matches the rounded translucent style from the reference.
function FindInputBox({
  inputRef,
  placeholder,
  ariaLabel,
  value,
  showSearchIcon,
  countChip,
  onChange,
  onKeyDown,
  onFocus,
}: {
  inputRef?: React.RefObject<HTMLInputElement | null>;
  placeholder?: string;
  ariaLabel: string;
  value: string;
  showSearchIcon: boolean;
  countChip?: React.ReactNode;
  onChange: (v: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: () => void;
}) {
  return (
    <div className="flex-1 flex items-center gap-2 px-3 h-9 rounded-md border border-white/10 bg-transparent focus-within:border-obs-accent/60">
      {showSearchIcon ? (
        <SearchIcon
          className="w-4 h-4 text-obs-textFaint shrink-0"
          strokeWidth={1.75}
        />
      ) : null}
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="flex-1 bg-transparent text-obs-textNormal text-[13.5px] outline-none placeholder:text-obs-textFaint"
      />
      {countChip}
    </div>
  );
}

// Square icon button used by the find/replace overlay. Matches the muted-
// hover look of the editor's nav buttons.
function IconButton({
  onClick,
  ariaLabel,
  title,
  disabled,
  children,
  "aria-pressed": ariaPressed,
}: {
  onClick?: () => void;
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  children: React.ReactNode;
  /** Optional — set when the button is a toggle so screen readers
   *  announce the on/off state. */
  "aria-pressed"?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      title={title}
      className={[
        "w-8 h-8 flex items-center justify-center rounded text-obs-textFaint",
        "hover:text-obs-textNormal hover:bg-white/[0.067]",
        "disabled:opacity-40 disabled:cursor-not-allowed",
        // Visual feedback when the button is in the "pressed" state of
        // an aria-pressed toggle (matches the find bar's "Find all" on).
        ariaPressed ? "text-obs-textNormal bg-white/[0.06]" : "",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

function FindBar({
  mode,
  query,
  replaceValue,
  totalMatches,
  currentMatch,
  highlightAll,
  onToggleHighlightAll,
  onQueryChange,
  onReplaceChange,
  onNext,
  onPrev,
  onReplaceOne,
  onReplaceAll,
  onToggleMode,
  onClose,
  onReplaceFocus,
}: FindBarProps) {
  const queryRef = useRef<HTMLInputElement | null>(null);
  // Click-outside dismissal removed per spec — the bar should persist
  // across note switches, tab switches, and any click outside its own
  // chrome. The user explicitly closes it via the X button or Escape;
  // outside clicks (clicking the editor body, the file sidebar, etc.)
  // are no longer treated as a dismiss signal.
  const barRef = useRef<HTMLDivElement>(null);

  // Auto-focus + select on open so the user can type immediately. Run via
  // setTimeout(0) to let the textarea blur first.
  useEffect(() => {
    const id = window.setTimeout(() => {
      queryRef.current?.focus();
      queryRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  return (
    // Outer wrapper is transparent and just positions the bar. The visible
    // grey "strip" is the inner div, which spans only the content width
    // (so the dark band doesn't bleed across the whole editor area).
    <div className="px-4 pt-2 pb-2 flex justify-center shrink-0">
      <div
        ref={barRef}
        className="max-w-[720px] w-full px-3 py-2 rounded-md border border-white/[0.06] bg-obs-bgSecondary flex flex-col gap-2"
      >
      {/* Row 1 — search */}
      <div className="flex items-center gap-1">
        <FindInputBox
          inputRef={queryRef}
          ariaLabel="Find in file"
          value={query}
          showSearchIcon
          onChange={onQueryChange}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          countChip={
            query ? (
              <span className="text-[12px] text-obs-textFaint shrink-0 tabular-nums">
                {currentMatch}/{totalMatches}
              </span>
            ) : null
          }
        />
        {/* Nav arrows stay enabled-LOOKING even with zero matches —
            clicks safely no-op via `findPrev` / `findNext`'s internal
            `if (matches.length === 0) return` guards. The reference UI
            shows them at full opacity on first open; previously dimming
            them while no query was typed made the bar feel inert. */}
        <IconButton
          ariaLabel="Previous match"
          title="Previous match (Shift+Enter)"
          onClick={onPrev}
        >
          <ChevronUp className="w-4 h-4" strokeWidth={1.75} />
        </IconButton>
        <IconButton
          ariaLabel="Next match"
          title="Next match (Enter)"
          onClick={onNext}
        >
          <ChevronDown className="w-4 h-4" strokeWidth={1.75} />
        </IconButton>
        <IconButton
          // "Find all" toggle. Default state is OFF — only the current
          // match is highlighted, matching a normal find flow. Clicking
          // turns ON the persistent multi-match highlight; clicking
          // again turns it OFF (back to current-only).
          //
          // Tooltip stays "Find all" in both states; the pressed-state
          // styling on the button (via aria-pressed) is what tells the
          // user whether multi-highlight is currently engaged.
          //
          // Replace-mode is reached via `editor:open-search-replace`,
          // not from this button.
          ariaLabel="Find all"
          title="Find all"
          onClick={onToggleHighlightAll}
          aria-pressed={highlightAll}
        >
          <ReplaceIcon className="w-4 h-4" strokeWidth={1.75} />
        </IconButton>
        <IconButton
          ariaLabel="Close find"
          title="Close (Esc)"
          onClick={onClose}
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </IconButton>
      </div>

      {/* Row 2 — replace (only in replace mode) */}
      {mode === "replace" ? (
        <div className="flex items-center gap-1">
          <FindInputBox
            ariaLabel="Replace with"
            value={replaceValue}
            showSearchIcon={false}
            onChange={onReplaceChange}
            onFocus={onReplaceFocus}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) onReplaceAll();
                else onReplaceOne();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          {/* Same approach as the row-1 nav arrows: leave the Replace
              buttons LOOKING enabled at all times — `replaceOne` and
              `replaceAll` both early-return when there's no query or no
              matches, so clicks are safe no-ops until the user types a
              find query. Matches the reference UI, where the bar feels
              live from the moment it opens. */}
          <IconButton
            ariaLabel="Replace current match"
            title="Replace current match (Enter)"
            onClick={onReplaceOne}
          >
            <ReplaceIcon className="w-4 h-4" strokeWidth={1.75} />
          </IconButton>
          <IconButton
            ariaLabel="Replace all"
            title="Replace all (Shift+Enter)"
            onClick={onReplaceAll}
          >
            {/* Stacked replace icons evoke "all" — same lucide icon, doubled */}
            <span className="inline-flex items-center -space-x-1">
              <ReplaceIcon className="w-3.5 h-3.5" strokeWidth={1.75} />
              <ReplaceIcon className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </IconButton>
          {/* Spacer keeps Row 2's buttons aligned with Row 1's icon set even
              though Row 1 has one more (close X). Matches the reference. */}
          <div className="w-8 h-8 shrink-0" />
        </div>
      ) : null}
      </div>
    </div>
  );
}

// True when the line should be treated as a paragraph for round-trip
// purposes — i.e. the markdown parser expects a blank line before/after
// it to keep it as its own block. Headings, list items, blockquotes,
// fenced/indented code, and the empty string are all excluded so the
// normalize step never turns a tight list into a loose one or splits a
// code block.
function isParagraphLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed === "") return false;
  if (/^#{1,6}\s/.test(trimmed)) return false; // heading
  if (/^[-*+]\s/.test(trimmed)) return false; // bullet list
  if (/^\d+\.\s/.test(trimmed)) return false; // numbered list
  if (/^>\s?/.test(trimmed)) return false; // blockquote
  if (/^```/.test(trimmed)) return false; // code fence
  if (/^[ \t]/.test(line)) return false; // indent (code / nested)
  return true;
}

// Insert a blank line between every pair of consecutive paragraph-like
// lines so the markdown round-trip through tiptap-markdown sees them as
// separate `<p>` blocks. Idempotent — re-running on already-normalized
// content is a no-op (the blank line between two paragraphs is itself
// not a paragraph line, so the rule doesn't re-fire).
function normalizeParagraphBreaks(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    if (
      i < lines.length - 1 &&
      isParagraphLine(lines[i]) &&
      isParagraphLine(lines[i + 1])
    ) {
      out.push("");
    }
  }
  return out;
}

/**
 * Source-mode editing surface. Wraps a single <textarea> so we can layer in:
 *   - auto-grow (height = scrollHeight on value change)
 *   - line-numbers gutter (one number per "\n"-delimited row)
 *   - indentation guides (CSS background gradient, see guidesStyle)
 *   - settings-driven spellcheck + lang attribute + font size + tab-size
 *
 * Settings flow in via props; nothing here knows about SWR.
 */
function SourceTextarea({
  value: rawValue,
  onChange,
  spellcheck,
  spellcheckLang,
  fontSize,
  lineNumbers,
  indentVisualWidth,
  guidesStyle,
  keyHandler,
  rtl,
  foldHeading,
  foldIndent,
  vimKeyBindings,
  convertPastedHtml,
  findQuery,
  currentMatchStart,
  onContextMenu,
  onClick,
}: SourceTextareaProps) {
  // Strip the defensive `\*`, `\~`, `\=` escapes that prosemirror-markdown
  // injects on save. In our model the `**`, `~~`, `==` chars ARE the
  // formatting syntax (kept as raw text + decorated by
  // InlineFormattingMarkers), so the backslashes are noise the user
  // shouldn't see in Source mode. Edits flow back through onChange with
  // the cleaned text, so the file converges to unescaped after any save.
  const value = useMemo(
    () => rawValue.replace(/\\([*~=`])/g, "$1"),
    [rawValue],
  );
  const ref = useRef<HTMLTextAreaElement>(null);
  // Lines the user has collapsed via the gutter chevron. We address fold
  // ranges by their *starting* line index. The actual hidden content is
  // wrapped between `<!--obs:fold-start-->` / `<!--obs:fold-end-->` markers
  // that survive round-tripping through the markdown serializer.
  const [foldedStarts, setFoldedStarts] = useState<Set<number>>(() => new Set());

  // Auto-grow: textarea height follows scrollHeight so the outer container
  // controls scrolling, not the textarea itself.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  // Line-level breakdown — computed once per change so the gutter, fold
  // chevrons, and fold action all share the same indexing.
  const lines = useMemo(() => value.split("\n"), [value]);
  const showGutter = lineNumbers || foldHeading || foldIndent;

  // For each line, capture its type — heading level (1-6), indent width, or
  // 0/0 for plain. Used by the gutter to decide whether to paint a chevron.
  const lineMeta = useMemo(
    () =>
      lines.map((line) => {
        const headingMatch = /^(#{1,6})\s+/.exec(line);
        const headingLevel = headingMatch ? headingMatch[1].length : 0;
        const indentMatch = /^[ \t]+/.exec(line);
        const indent = indentMatch ? indentMatch[0].length : 0;
        return { headingLevel, indent };
      }),
    [lines],
  );

  // Toggle the fold state for a given line index. We track *which* starts
  // are folded; the actual hiding is done by the textarea wrapping
  // calculation below (folded ranges are stripped from the displayed value).
  const toggleFold = (lineIndex: number) => {
    setFoldedStarts((prev) => {
      const next = new Set(prev);
      if (next.has(lineIndex)) next.delete(lineIndex);
      else next.add(lineIndex);
      return next;
    });
  };

  // HTML-paste behavior — when `convert_pasted_html` is off, the textarea
  // already pastes plain text by default (browsers only put HTML on the
  // clipboard for rich-text contenteditable surfaces). When on, the
  // existing turndown-equivalent path inside the right-click Paste handler
  // is responsible. Either way we just need to surface the setting as a
  // marker for the EditorPane-level paste pipeline to query.
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!convertPastedHtml) return; // let the browser drop HTML and keep plain
    const html = e.clipboardData.getData("text/html");
    if (!html) return; // no rich content — default plain-text paste is fine
    const plain = e.clipboardData.getData("text/plain");
    // Source mode trusts the clipboard's plain-text payload when it's
    // present: that's where the markdown source lives (Live Preview's
    // tiptap-markdown `transformCopiedText` puts e.g. `## heading` on the
    // plain side and `<h2>heading</h2>` on the HTML side). Naïvely
    // stripping the HTML tags below would erase markdown markers — `##`
    // gone, `**bold**` gone, list bullets gone. Falling through to the
    // browser's default paste keeps the plain text verbatim. We only run
    // the HTML→text fallback when there's no plain text at all (rare).
    if (plain.trim()) return;
    // Cheap turndown — convert common block boundaries to newlines, then read
    // plain text content from parsed DOM instead of regex-stripping HTML.
    // Power users still get the right-click "Paste as Markdown" for a fuller
    // conversion; this just makes the basic flow not lose paragraph breaks.
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.body.querySelectorAll("br").forEach((node) => {
      node.replaceWith(doc.createTextNode("\n"));
    });
    doc.body.querySelectorAll("p").forEach((node) => {
      node.appendChild(doc.createTextNode("\n\n"));
    });
    doc.body.querySelectorAll("div").forEach((node) => {
      node.appendChild(doc.createTextNode("\n"));
    });
    const text = (doc.body.textContent ?? "").replace(/\u00a0/g, " ");
    if (text.trim() === plain.trim()) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = el.value.slice(0, start) + text + el.value.slice(end);
    onChange(next);
    // Restore caret after React re-renders.
    window.setTimeout(() => {
      el.selectionStart = el.selectionEnd = start + text.length;
    }, 0);
  };

  // Pre-compute, for each line, the nearest non-blank line above and
  // below. A blank line is treated as a "paragraph separator" only when
  // BOTH surrounding non-blank lines are plain paragraphs — that's the
  // `\n\n` markdown requires between paragraphs and what we want hidden
  // from the source-mode textarea so the line count matches live preview.
  // Blanks between a paragraph and a block-type line (list, heading,
  // blockquote, code fence) are PRESERVED in the display so the user can
  // see and edit them; without that preservation the splice-back would
  // drop the separator and markdown-it would parse `text\n- item` as a
  // list-continuation of the paragraph, collapsing everything into one
  // block on the next live-preview round-trip.
  const nearestContentBefore: number[] = new Array(lines.length).fill(-1);
  {
    let last = -1;
    for (let i = 0; i < lines.length; i++) {
      nearestContentBefore[i] = last;
      if (lines[i].trim() !== "") last = i;
    }
  }
  const nearestContentAfter: number[] = new Array(lines.length).fill(-1);
  {
    let next = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
      nearestContentAfter[i] = next;
      if (lines[i].trim() !== "") next = i;
    }
  }
  const blockTypeForLine = (line: string): string => {
    const trimmed = line.trim();
    if (trimmed === "") return "blank";
    if (/^#{1,6}\s/.test(trimmed)) return "heading";
    if (/^[-*+]\s+\[[ xX]\]\s/.test(trimmed)) return "task-bullet";
    if (/^\d+\.\s+\[[ xX]\]\s/.test(trimmed)) return "task-ordered";
    if (/^[-*+]\s/.test(trimmed)) return "bullet";
    if (/^\d+\.\s/.test(trimmed)) return "ordered";
    if (/^>\s?/.test(trimmed)) return "blockquote";
    if (/^```/.test(trimmed)) return "code-fence";
    if (/^[ \t]/.test(line)) return "indented";
    return "paragraph";
  };
  const isParagraphSeparator = (i: number): boolean => {
    if (lines[i].trim() !== "") return false;
    const prev = nearestContentBefore[i];
    const next = nearestContentAfter[i];
    if (prev < 0 || next < 0) return false;
    // Only hide the blank when both sides are plain paragraphs. Any
    // cross-block-type transition (paragraph↔list, paragraph↔heading, …)
    // KEEPS the blank visible so the markdown round-trip can still
    // recognize the boundary.
    return (
      blockTypeForLine(lines[prev]) === "paragraph" &&
      blockTypeForLine(lines[next]) === "paragraph"
    );
  };

  // Compute the displayed text by stripping folded ranges + paragraph
  // separators. A folded heading hides every following line until a
  // heading at the same level or shallower; a folded indent hides every
  // following line indented deeper.
  const displayedLines: string[] = [];
  const displayedToOriginal: number[] = []; // maps displayed-line idx → original
  for (let i = 0; i < lines.length; i++) {
    if (!foldedStarts.has(i)) {
      if (isParagraphSeparator(i)) continue;
      displayedLines.push(lines[i]);
      displayedToOriginal.push(i);
      continue;
    }
    // This line is a fold root — push it (visible), then skip its children.
    displayedLines.push(lines[i]);
    displayedToOriginal.push(i);
    const meta = lineMeta[i];
    let j = i + 1;
    while (j < lines.length) {
      const m = lineMeta[j];
      const stillInsideHeadingFold =
        meta.headingLevel > 0 &&
        (m.headingLevel === 0 || m.headingLevel > meta.headingLevel);
      const stillInsideIndentFold =
        meta.headingLevel === 0 && meta.indent > 0 && m.indent > meta.indent;
      if (stillInsideHeadingFold || stillInsideIndentFold) j++;
      else break;
    }
    i = j - 1;
  }

  const textareaValue = displayedLines.join("\n");
  // ALWAYS splice through (no passthrough): when separators are hidden
  // from display, the textarea's lines correspond to a subset of the
  // underlying `value` lines, so we have to map each edit back through
  // `displayedToOriginal`. We also normalize the result so consecutive
  // paragraph-like lines have a blank separator between them — without
  // this, every Enter the user presses in source mode produces a single
  // `\n` (soft break) instead of `\n\n` (paragraph break), and the round
  // trip back to live preview collapses everything into a single
  // paragraph because hardBreak is disabled in the schema.
  const handleChange = (next: string) => {
    const editedLines = next.split("\n");
    const newOriginal = [...lines];
    let collapsed = false;
    for (let k = 0; k < displayedToOriginal.length; k++) {
      const origIdx = displayedToOriginal[k];
      if (editedLines[k] === undefined) {
        // User deleted past the fold — fall back to flat replace.
        collapsed = true;
        break;
      }
      newOriginal[origIdx] = editedLines[k];
    }
    // Extra new lines appended at the end of the displayed view become
    // new lines at the end of the original.
    if (!collapsed && editedLines.length > displayedToOriginal.length) {
      const tail = editedLines.slice(displayedToOriginal.length);
      newOriginal.push(...tail);
    }
    if (collapsed) {
      setFoldedStarts(new Set()); // surrender — restore everything
      onChange(next);
      return;
    }
    // Normalize: ensure every pair of consecutive PARAGRAPH-LIKE lines
    // (not headings / lists / blockquotes / code) has a blank separator.
    // This is what keeps source mode → live preview round-trips intact:
    // the markdown serializer needs `\n\n` to recognize separate
    // paragraphs. Idempotent — re-running on already-normalized content
    // adds nothing.
    onChange(normalizeParagraphBreaks(newOriginal).join("\n"));
  };

  // Find-bar highlight overlay — paints accent-colored marks behind the
  // textarea text at every occurrence of `findQuery`. Only the *current*
  // hit (driven by `currentMatchStart`) uses the strong accent tint; the
  // rest get the faint tint so the user can see the full match landscape
  // without losing track of where they are. The overlay is purely visual
  // (`pointer-events: none`) and uses the exact same font / size / wrap /
  // line-height as the textarea so each `<mark>` lines up perfectly with
  // its glyph underneath. Folds disable the overlay because the displayed
  // text positions no longer match `value`'s positions.
  const showFindOverlay =
    findQuery.length > 0 && foldedStarts.size === 0;
  const overlaySegments = useMemo(() => {
    if (!showFindOverlay) return null;
    const out: Array<{ text: string; match: boolean; isCurrent: boolean }> = [];
    const needle = findQuery.toLowerCase();
    const haystack = textareaValue.toLowerCase();
    let pos = 0;
    while (pos <= textareaValue.length) {
      const i = haystack.indexOf(needle, pos);
      if (i === -1) {
        if (pos < textareaValue.length) {
          out.push({ text: textareaValue.slice(pos), match: false, isCurrent: false });
        }
        break;
      }
      if (i > pos) {
        out.push({ text: textareaValue.slice(pos, i), match: false, isCurrent: false });
      }
      out.push({
        text: textareaValue.slice(i, i + needle.length),
        match: true,
        isCurrent: i === currentMatchStart,
      });
      pos = i + needle.length;
    }
    return out;
  }, [showFindOverlay, textareaValue, findQuery, currentMatchStart]);

  // Both the gutter and the textarea use Tailwind's `leading-[1.7]` class
  // (line-height: 1.7, unitless). Keeping line-height in the *class* — not
  // inline — means the textarea's computed line-height stays in sync with
  // the gutter container's even after browser sub-pixel rounding, which is
  // how tharun1's gutter alignment stayed pixel-perfect with no offset.
  const textareaSharedStyle: React.CSSProperties = {
    fontSize: `${fontSize}px`,
    tabSize: indentVisualWidth,
  };

  const textareaElement = (
    <textarea
      ref={ref}
      value={textareaValue}
      onChange={(e) => handleChange(e.target.value)}
      onKeyDown={keyHandler}
      onPaste={onPaste}
      onContextMenu={onContextMenu}
      onClick={onClick}
      spellCheck={spellcheck}
      lang={spellcheckLang}
      dir={rtl ? "rtl" : "ltr"}
      data-obs-editor="true"
      data-obs-vim={vimKeyBindings ? "true" : undefined}
      style={{
        ...textareaSharedStyle,
        ...guidesStyle,
      }}
      // `block` removes the inline-block baseline gap that pushes content
      // down by a few px below the textarea's own descender — invisible
      // with a single textarea, but throws gutter alignment off because
      // the textarea ends up sitting lower than the gutter rows.
      className="block w-full min-h-[60vh] resize-none bg-transparent outline-none border-none leading-[1.7] text-obs-textNormal placeholder:text-obs-textFaint font-sans"
    />
  );

  // Only wrap the textarea in a relative container when we actually need
  // to overlay the find highlights. Skipping the wrapper otherwise keeps
  // the textarea as a direct flex-item with no implicit baseline gap.
  const textarea = showFindOverlay && overlaySegments ? (
    <div className="relative w-full">
      <pre
        aria-hidden
        className="absolute inset-0 m-0 font-sans leading-[1.7] pointer-events-none whitespace-pre-wrap break-words"
        style={{
          ...textareaSharedStyle,
          color: "transparent",
        }}
      >
        {overlaySegments.map((seg, i) =>
          seg.match && seg.isCurrent ? (
            // Only the *current* match is painted — matches Obsidian's
            // find-bar behaviour where typing in the query highlights one
            // hit at a time and arrow nav steps through the rest. The
            // count chip (e.g. "1 / 2") still tells the user there are
            // more matches; the visual stays uncluttered.
            <mark
              key={i}
              style={{
                color: "transparent",
                backgroundColor:
                  "color-mix(in srgb, var(--obs-accent) 30%, transparent)",
                outline: "1.5px solid var(--obs-accent)",
                borderRadius: "2px",
              }}
            >
              {seg.text}
            </mark>
          ) : (
            <span key={i}>{seg.text}</span>
          ),
        )}
      </pre>
      {textareaElement}
    </div>
  ) : (
    textareaElement
  );

  if (!showGutter) {
    return vimKeyBindings ? (
      <div className="relative">
        {textarea}
        <VimBadge />
      </div>
    ) : (
      textarea
    );
  }

  // Both the gutter and the textarea now use Tailwind's `leading-[1.7]`
  // class so their computed line-heights stay in lockstep — same approach
  // that worked in tharun1. For chevron absolute-positioning we still need
  // the pixel value, derived from the actual computed line-height (1.7 *
  // fontSize). No `Math.round` here: keeping the float matches the
  // browser's own line-box arithmetic.
  const lineHeightPx = fontSize * 1.7;

  return (
    <div
      className={`flex ${rtl ? "flex-row-reverse" : ""} gap-3 items-start relative`}
    >
      {/* Gutter: numbers render as PLAIN TEXT in stacked divs that share
          the textarea's `leading-[1.7]` line-box. Chevrons are layered on
          top as absolutely-positioned buttons — keeping them out of the
          flow guarantees they can't push the number off its row. */}
      <div
        className="select-none text-obs-textFaint font-sans leading-[1.7] tabular-nums shrink-0 relative"
        style={{
          fontSize: `${fontSize}px`,
          minWidth: foldHeading || foldIndent ? "3.5ch" : "2ch",
          paddingRight: foldHeading || foldIndent ? `${lineHeightPx}px` : 0,
        }}
      >
        {/* Stack of right-aligned numbers. A non-breaking space stands in
            when line numbers are off so each row still reserves a 1-line
            slot for the chevron overlay to anchor to. */}
        {displayedToOriginal.map((origIdx, displayIdx) => (
          <div key={origIdx} className="text-right" aria-hidden>
            {lineNumbers ? displayIdx + 1 : " "}
          </div>
        ))}
        {/* Chevron overlay — one button per foldable row, vertically
            centered against the row's line-box via top = displayIdx *
            lineHeight + (lineHeight - chevronSize) / 2. Sits in the
            right-padding gutter reserved above. */}
        {(foldHeading || foldIndent) &&
          displayedToOriginal.map((origIdx, displayIdx) => {
            const meta = lineMeta[origIdx];
            const canFoldHeading = foldHeading && meta.headingLevel > 0;
            const canFoldIndent =
              foldIndent &&
              meta.headingLevel === 0 &&
              meta.indent > 0 &&
              origIdx + 1 < lineMeta.length &&
              lineMeta[origIdx + 1].indent > meta.indent;
            if (!canFoldHeading && !canFoldIndent) return null;
            const isFolded = foldedStarts.has(origIdx);
            const chevronTop = displayIdx * lineHeightPx + (lineHeightPx - 12) / 2;
            return (
              <button
                key={`fold-${origIdx}`}
                type="button"
                onClick={() => toggleFold(origIdx)}
                aria-label={isFolded ? "Unfold" : "Fold"}
                title={isFolded ? "Unfold" : "Fold"}
                className="absolute right-1 w-3 h-3 flex items-center justify-center text-obs-textFaint hover:text-obs-textNormal"
                style={{ top: `${chevronTop}px` }}
              >
                {isFolded ? (
                  <ChevronRightIcon className="w-3 h-3" strokeWidth={2} />
                ) : (
                  <ChevronDown className="w-3 h-3" strokeWidth={2} />
                )}
              </button>
            );
          })}
      </div>
      <div className="flex-1 min-w-0">{textarea}</div>
      {vimKeyBindings ? <VimBadge /> : null}
    </div>
  );
}

/**
 * Small floating chip shown when "Vim key bindings" is enabled in Editor
 * settings. The codemirror-vim integration isn't bundled yet — this badge
 * tells the user the setting was honored but the keybindings themselves
 * are pending. Keeping the visual feedback now avoids the "did my toggle
 * do anything?" question while the dep is still missing.
 */
function VimBadge() {
  return (
    <div
      className="absolute right-2 bottom-2 px-2 py-0.5 rounded text-[10px] uppercase tracking-wider font-semibold text-obs-textFaint bg-white/[0.04] border border-white/[0.06]"
      title="Vim key bindings are enabled in Editor settings — bindings will land in a follow-up"
    >
      VIM
    </div>
  );
}

/**
 * Floating popover shown when the user double-clicks the editor gutter
 * after inserting a template. Holds the three Obsidian-style view
 * toggles. Stays open across toggle clicks (unlike `ContextMenu`, which
 * dismisses on every select), so the user can flip multiple settings in
 * one visit. Dismisses on outside mousedown / Escape.
 */
function TemplateViewOptionsPopover({
  x,
  y,
  readableLineLength,
  lineNumbers,
  inlineTitle,
  onToggleReadableLineLength,
  onToggleLineNumbers,
  onToggleInlineTitle,
  onClose,
}: {
  x: number;
  y: number;
  readableLineLength: boolean;
  lineNumbers: boolean;
  inlineTitle: boolean;
  onToggleReadableLineLength: () => void;
  onToggleLineNumbers: () => void;
  onToggleInlineTitle: () => void;
  onClose: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // mousedown (not click) so the listener fires before any click
    // handler under the cursor, matching every other dismiss-on-outside
    // popover in this codebase.
    const onDown = (e: MouseEvent) => {
      if (!popRef.current) return;
      if (!popRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const rows: Array<{ label: string; checked: boolean; onToggle: () => void }> = [
    {
      label: "Readable line length",
      checked: readableLineLength,
      onToggle: onToggleReadableLineLength,
    },
    { label: "Line numbers", checked: lineNumbers, onToggle: onToggleLineNumbers },
    { label: "Inline title", checked: inlineTitle, onToggle: onToggleInlineTitle },
  ];

  return (
    <div
      ref={popRef}
      role="menu"
      aria-label="View options"
      className="fixed z-50 rounded-md bg-obs-bgAlt border border-black/40 shadow-lg py-1 text-[12.5px]"
      style={{ left: x, top: y, width: 220 }}
    >
      {rows.map((r) => (
        <button
          key={r.label}
          type="button"
          role="menuitemcheckbox"
          aria-checked={r.checked}
          // mousedown-preventDefault keeps the popover's outside-click
          // listener from firing on the popover's own buttons; otherwise
          // the popover would close the instant the user clicks a row.
          onMouseDown={(e) => e.preventDefault()}
          onClick={r.onToggle}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-obs-textNormal hover:bg-white/[0.04]"
        >
          <span className="flex-1 truncate">{r.label}</span>
          {r.checked ? (
            <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          ) : (
            <span className="w-3.5 h-3.5 shrink-0" />
          )}
        </button>
      ))}
    </div>
  );
}

