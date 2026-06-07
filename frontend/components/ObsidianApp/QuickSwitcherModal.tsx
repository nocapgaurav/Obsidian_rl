"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import type {
  QuickSwitcherSettings,
} from "@/components/SettingsModal/Types";
import type { VaultItem } from "./types";

type Props = {
  open: boolean;
  onClose: () => void;
  onOpenItem: (itemId: number) => void;
  onOpenItemInNewTab?: (itemId: number) => void;
  onCreate: (name: string) => Promise<void> | void;
};

export function QuickSwitcherModal({
  open,
  onClose,
  onOpenItem,
  onOpenItemInNewTab,
  onCreate,
}: Props) {
  const { data: items } = useSWR<VaultItem[]>(open ? "/api/vault/items" : null, fetcher);
  // Quick switcher settings: drives filter behavior and the create-new flow.
  // `show_existing_only` hides the "Press shift+enter to create" hint; when
  // true, Shift+Enter is a no-op (we still allow opening existing items).
  // `show_attachments` includes canvas/base/etc. when true; when false, only
  // markdown items pass through.
  const { data: qsSettings } = useSWR<QuickSwitcherSettings>(
    open ? "/api/settings/quick-switcher" : null,
    fetcher,
  );
  const showExistingOnly = qsSettings?.show_existing_only ?? false;
  const showAttachments = qsSettings?.show_attachments ?? false;
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlight(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = query.trim().toLowerCase();
    const base = items.filter((i) => {
      if (i.kind === "folder") return false;
      // "Show attachments" off → only markdown notes. Canvas / base files are
      // treated as attachment-like artifacts here.
      if (!showAttachments && i.kind !== "markdown") return false;
      return true;
    });
    if (!q) return base.slice(0, 50);
    return base
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) || i.path.toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [items, query, showAttachments]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${highlight}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlight, open]);

  if (!open) return null;

  const create = async () => {
    const name = query.trim();
    if (!name) return;
    await onCreate(name);
    onClose();
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      // "Show existing only" suppresses the create-new flow entirely so the
      // switcher acts as a pure picker.
      if (e.shiftKey && query.trim() && !showExistingOnly) {
        await create();
        return;
      }
      const hit = filtered[highlight];
      if (hit) {
        // Ctrl+Alt+Enter → open to the right (treated as new tab, since we
        // don't have split-pane yet). Ctrl+Enter → open in new tab.
        if ((e.ctrlKey || e.metaKey) && onOpenItemInNewTab) {
          onOpenItemInNewTab(hit.id);
        } else {
          onOpenItem(hit.id);
        }
        onClose();
      } else if (query.trim() && !showExistingOnly) {
        await create();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute left-1/2 -translate-x-1/2 top-12 w-[640px] max-w-[90vw] bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center px-4 py-3 border-b border-white/[0.06] gap-2">
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Find or create a note..."
            className="flex-1 bg-transparent outline-none text-[14px] text-obs-textNormal placeholder:text-obs-textFaint"
          />
          <button
            // First click clears the typed query (and refocuses the
            // input so the user can keep typing); only when the input
            // is already empty does a second click dismiss the modal.
            // Matches Obsidian's Quick switcher behaviour and the
            // standard "X inside a search field clears, doesn't close"
            // pattern.
            onClick={() => {
              if (query.length > 0) {
                setQuery("");
                setHighlight(0);
                inputRef.current?.focus();
              } else {
                onClose();
              }
            }}
            aria-label={query.length > 0 ? "Clear" : "Close"}
            className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </div>
        <div ref={listRef} className="max-h-[400px] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-2 text-[13px] text-obs-textFaint italic">
              {query.trim() && !showExistingOnly
                ? "Press shift+enter to create"
                : "No notes yet."}
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                data-idx={idx}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => {
                  onOpenItem(item.id);
                  onClose();
                }}
                className={`w-full text-left px-4 py-1.5 text-[13px] ${
                  idx === highlight
                    ? "bg-white/[0.067] text-obs-textNormal"
                    : "text-obs-textMuted"
                }`}
              >
                {item.kind === "markdown" ? item.name : `${item.name}.${item.kind}`}
              </button>
            ))
          )}
        </div>
        <Footer showCreateHint={!showExistingOnly} />
      </div>
    </div>
  );
}

function Footer({ showCreateHint }: { showCreateHint: boolean }) {
  // Mirrors Obsidian's quick switcher footer hint row — including the
  // "open to the right" affordance. The create hint hides when Quick
  // Switcher → "Show existing only" is on.
  return (
    <div className="border-t border-white/[0.06] px-4 py-2 text-[11px] text-obs-textFaint flex gap-4 flex-wrap">
      <span><Kbd>↑↓</Kbd> to navigate</span>
      <span><Kbd>↵</Kbd> to open</span>
      <span><Kbd>ctrl ↵</Kbd> to open in new tab</span>
      <span><Kbd>ctrl alt ↵</Kbd> to open to the right</span>
      {showCreateHint ? (
        <span><Kbd>shift ↵</Kbd> to create</span>
      ) : null}
      <span><Kbd>esc</Kbd> to dismiss</span>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-obs-textNormal bg-white/[0.06] rounded px-1 py-0.5 mr-0.5">
      {children}
    </span>
  );
}
