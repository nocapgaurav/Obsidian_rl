"use client";

import { useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import { useClickOutside } from "@/hooks/useClickOutside";
import { ContextMenu, type ContextMenuItem } from "../ContextMenu";

// Shared button styling for the toolbar icon row at the top of each pane.
// Sized to match Obsidian: 32px button containers holding 18px icons with
// generous gaps so the toolbar reads as a comfortable cluster rather than
// crammed micro-icons.
// Tailwind's `disabled:` variants only apply while the native `disabled`
// attribute is set, so it's safe to bake them into the base classes — buttons
// without `disabled` are unaffected.
export const railBtn =
  "w-8 h-8 flex items-center justify-center rounded text-obs-textMuted hover:text-obs-textNormal hover:bg-white/[0.067] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-obs-textMuted";
export const railBtnActive =
  "w-8 h-8 flex items-center justify-center rounded text-obs-textNormal bg-white/[0.067] disabled:opacity-50 disabled:cursor-not-allowed";

export function PanelToolbar({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-[42px] flex items-center justify-center gap-1.5 px-2">
      {children}
    </div>
  );
}

/**
 * Shared empty-state messaging for every right-sidebar pane. Two variants:
 * - `centered` — whole pane is empty (Tags / Outline). Centers the message
 *   in the available space.
 * - `indented` — only a section is empty inside an otherwise populated pane
 *   (Backlinks "Linked mentions" / Outgoing "Links"). The message sits
 *   slightly indented under the section header.
 */
export function EmptyState({
  children,
  variant = "centered",
}: {
  children: React.ReactNode;
  variant?: "centered" | "indented";
}) {
  if (variant === "indented") {
    return (
      <p className="text-[12.5px] text-obs-textFaint italic pl-2 py-1">
        {children}
      </p>
    );
  }
  return (
    <p className="text-[12.5px] text-obs-textFaint italic text-center pt-10">
      {children}
    </p>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder = "Search...",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);

  // Modern async Clipboard API with a legacy execCommand fallback so the
  // search input's right-click menu works in browsers that haven't moved on
  // (Firefox without permissions, non-secure contexts).
  const runCmd = async (cmd: "cut" | "copy" | "paste") => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    try {
      if (cmd === "copy") {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(input.value);
          return;
        }
      } else if (cmd === "cut") {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(input.value);
          onChange("");
          return;
        }
      } else if (cmd === "paste") {
        if (navigator.clipboard?.readText) {
          const text = await navigator.clipboard.readText();
          onChange(input.value + text);
          return;
        }
      }
      document.execCommand(cmd);
    } catch {
      // Permission denied — user can fall back to Ctrl+C/V.
    }
  };

  const items: ContextMenuItem[] = [
    { kind: "item", label: "Cut", shortcut: "Ctrl+X", onSelect: () => void runCmd("cut") },
    { kind: "item", label: "Copy", shortcut: "Ctrl+C", onSelect: () => void runCmd("copy") },
    { kind: "item", label: "Paste", shortcut: "Ctrl+V", onSelect: () => void runCmd("paste") },
    { kind: "item", label: "Paste as text", shortcut: "Ctrl+Shift+V", onSelect: () => void runCmd("paste") },
  ];

  return (
    <div className="px-2 py-2">
      <div className="flex items-center h-[30px] bg-obs-bg border border-white/[0.06] focus-within:border-obs-accent rounded-md px-2 gap-1.5">
        <Search className="w-3.5 h-3.5 text-obs-textFaint shrink-0" strokeWidth={1.5} />
        <input
          ref={inputRef}
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onContextMenu={(e) => {
            e.preventDefault();
            setCtx({ x: e.clientX, y: e.clientY });
          }}
          placeholder={placeholder}
          className="flex-1 bg-transparent outline-none text-[13px] text-obs-textNormal placeholder:text-obs-textFaint"
        />
      </div>
      <ContextMenu
        open={ctx !== null}
        x={ctx?.x ?? 0}
        y={ctx?.y ?? 0}
        items={items}
        onClose={() => setCtx(null)}
        width={200}
      />
    </div>
  );
}

export type FileSortKey =
  | "name-asc"
  | "name-desc"
  | "updated-desc"
  | "updated-asc"
  | "created-desc"
  | "created-asc";

// SearchResult rows don't carry timestamps, so for Backlinks/Outgoing we only
// expose the name sorts we can actually implement.
export const NAME_SORT_OPTIONS: { key: FileSortKey; label: string }[] = [
  { key: "name-asc", label: "File name (A to Z)" },
  { key: "name-desc", label: "File name (Z to A)" },
];

export function SortDropdown<T extends string>({
  open,
  onClose,
  options,
  value,
  onPick,
  triggerRef,
}: {
  open: boolean;
  onClose: () => void;
  options: { key: T; label: string }[];
  value: T;
  onPick: (key: T) => void;
  /** Optional trigger button ref. When provided, mousedowns on the trigger
   *  are NOT treated as "outside" — without this the trigger's toggle
   *  fights useClickOutside (the dropdown closes on capture mousedown,
   *  then the trigger's bubble-phase click reopens it). QA bug 20. */
  triggerRef?: React.RefObject<HTMLElement | null>;
}) {
  const ref = useClickOutside<HTMLDivElement>(open, onClose, triggerRef);
  if (!open) return null;
  return (
    <div
      ref={ref}
      className="absolute z-30 right-0 top-full mt-1 w-[240px] rounded-md bg-obs-bgAlt border border-black/40 shadow-lg py-1 text-[12.5px]"
    >
      {options.map((o, idx) => (
        <button
          key={o.key}
          onClick={() => {
            onPick(o.key);
            onClose();
          }}
          className={`w-full flex items-center pl-2 pr-3 py-1.5 text-left hover:bg-white/[0.04] ${
            value === o.key ? "text-obs-textNormal" : "text-obs-textMuted"
          } ${idx === 1 || idx === 3 ? "border-b border-white/[0.06] mb-1 pb-1.5" : ""}`}
        >
          <span className="w-4 h-4 mr-1 flex items-center justify-center">
            {value === o.key ? <Check className="w-3.5 h-3.5" strokeWidth={2} /> : null}
          </span>
          {o.label}
        </button>
      ))}
    </div>
  );
}
