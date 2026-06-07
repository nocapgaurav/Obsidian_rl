"use client";

import type { ReactNode } from "react";
import { useCallback, useRef, useState } from "react";
import { ClipboardPaste, Copy, FileText, Scissors } from "lucide-react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/ContextMenu";

interface Props {
  children: ReactNode;
  /** The editable target this menu acts on. Accepts contenteditable hosts
   *  (e.g. an H1 with `contentEditable`) and native form controls
   *  (`<textarea>` / `<input>`). Needed so Cut/Copy/Paste can restore focus
   *  + selection after the menu closes — Radix moves focus to the menu,
   *  which collapses selections inside the target. */
  targetRef: React.RefObject<HTMLElement | null>;
}

const truncate = (text: string, max = 24): string => {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max)}…` : single;
};

const SHORTCUT_CLS =
  "ml-auto pl-6 text-[11px] tracking-wider text-obs-textFaint";
const ICON_CLS = "w-3.5 h-3.5 mr-2 text-obs-textMuted";

type FormTarget = HTMLTextAreaElement | HTMLInputElement;
const isFormTarget = (el: Element | null): el is FormTarget =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;

/**
 * Custom right-click menu for editable text surfaces (inline-title H1 and
 * canvas card textareas / inputs). Replaces the bloated macOS / Chrome
 * system menu (Look Up, Translate, Search with Google, Writing Tools,
 * Spelling/Grammar, Inspect Element, AutoFill, Services, …) with a tight
 * five-item Obsidian-themed surface that exposes only the clipboard
 * actions we actually want. "Look up" is rendered for shape parity with
 * the reference but always disabled (no web equivalent on contenteditable
 * / form inputs).
 */
export function TitleContextMenu({ children, targetRef }: Props) {
  const [selectionText, setSelectionText] = useState("");
  // Saved selection state, keyed by editable kind. We snapshot on menu
  // open because the act of opening the menu moves focus away from the
  // target — for contenteditable this collapses the Range, and for form
  // controls we re-apply selectionStart/End on restore so execCommand has
  // the same range to act on.
  const savedRangeRef = useRef<Range | null>(null);
  const savedFormRangeRef = useRef<{ start: number; end: number } | null>(
    null,
  );

  const captureSelection = useCallback(() => {
    const target = targetRef.current;
    savedRangeRef.current = null;
    savedFormRangeRef.current = null;
    if (!target || typeof window === "undefined") {
      setSelectionText("");
      return;
    }
    if (isFormTarget(target)) {
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      if (start !== end) {
        savedFormRangeRef.current = { start, end };
        setSelectionText(target.value.slice(start, end));
      } else {
        setSelectionText("");
      }
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      setSelectionText("");
      return;
    }
    const range = sel.getRangeAt(0);
    // Reject selections that don't actually live inside our target — the
    // "Look up" label would otherwise lie about what's selected.
    if (!target.contains(range.commonAncestorContainer)) {
      setSelectionText("");
      return;
    }
    savedRangeRef.current = range.cloneRange();
    setSelectionText(sel.toString());
  }, [targetRef]);

  const restoreSelection = useCallback(() => {
    const target = targetRef.current;
    if (!target) return;
    target.focus();
    if (isFormTarget(target)) {
      const r = savedFormRangeRef.current;
      if (r) target.setSelectionRange(r.start, r.end);
      return;
    }
    if (typeof window === "undefined") return;
    const range = savedRangeRef.current;
    if (!range) return;
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(range);
  }, [targetRef]);

  const doCut = useCallback(() => {
    restoreSelection();
    try {
      document.execCommand("cut");
    } catch {
      /* execCommand is best-effort under restricted clipboard policies */
    }
  }, [restoreSelection]);

  const doCopy = useCallback(() => {
    restoreSelection();
    try {
      document.execCommand("copy");
    } catch {
      /* see doCut */
    }
  }, [restoreSelection]);

  // execCommand("paste") is blocked in Chrome — use the async clipboard
  // API and re-insert via execCommand("insertText") so the change still
  // routes through the target's native input pipeline (onInput / onChange
  // both fire on contenteditable, textarea, and input).
  const doPaste = useCallback(async () => {
    restoreSelection();
    try {
      const text = await navigator.clipboard.readText();
      if (text) document.execCommand("insertText", false, text);
    } catch {
      /* clipboard permission denied */
    }
  }, [restoreSelection]);

  // Paste-as-text is identical to Paste for these targets — clipboard
  // HTML is already stripped by the H1's onPaste and by textarea/input
  // semantics. Kept as a distinct entry to mirror the system menu 1:1.
  const doPasteAsText = doPaste;

  const lookupLabel = truncate(selectionText || "");
  const hasSelection = selectionText.length > 0;

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) captureSelection();
      }}
    >
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-[240px]">
        {/* Look Up is always disabled — web apps can't trigger the macOS
            dictionary, and we don't want to leak the system entry. Kept
            rendered so the menu shape matches the reference. */}
        <ContextMenuItem
          disabled
          onSelect={() => {
            /* disabled — no-op */
          }}
        >
          Look up “{lookupLabel}”
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem disabled={!hasSelection} onSelect={doCut}>
          <Scissors className={ICON_CLS} strokeWidth={1.5} />
          Cut
          <span className={SHORTCUT_CLS}>⌘X</span>
        </ContextMenuItem>
        <ContextMenuItem disabled={!hasSelection} onSelect={doCopy}>
          <Copy className={ICON_CLS} strokeWidth={1.5} />
          Copy
          <span className={SHORTCUT_CLS}>⌘C</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void doPaste()}>
          <ClipboardPaste className={ICON_CLS} strokeWidth={1.5} />
          Paste
          <span className={SHORTCUT_CLS}>⌘V</span>
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void doPasteAsText()}>
          <FileText className={ICON_CLS} strokeWidth={1.5} />
          Paste as text
          <span className={SHORTCUT_CLS}>⇧⌘V</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
