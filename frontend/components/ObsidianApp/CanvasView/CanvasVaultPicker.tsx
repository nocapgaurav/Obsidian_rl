"use client";

import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import type { VaultItem } from "@/components/ObsidianApp/types";

// Picker mode dictates which kinds of vault items show up in the search:
//   - "note":  markdown + canvas (the embedding flow most users expect)
//   - "media": every non-folder item in the vault. The picker is a
//              universal search — canvases get embedded as media, every
//              other kind drops in as its natural file embed. This
//              matches Obsidian, where the media picker also returns
//              .base / .canvas alongside images.
export type PickerMode = "note" | "media";

type Props = {
  mode: PickerMode;
  onClose: () => void;
  onPick: (item: VaultItem) => void;
};

// Vault picker modal used by the canvas bottom toolbar. Modelled on
// QuickSwitcherModal — same shape (search + arrow-key list + footer hints),
// but returns the selected item to the caller instead of opening a tab.
// Candidate for upstreaming once the canvas matures.
export function CanvasVaultPicker({ mode, onClose, onPick }: Props) {
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // Portal mount guard — `document.body` only exists on the client. We
  // render via portal so wheel events inside the modal don't bubble up
  // through the canvas wrap (whose native wheel listener would otherwise
  // preventDefault and block the list scroll).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const filtered = useMemo(() => {
    if (!items) return [] as VaultItem[];
    const q = query.trim().toLowerCase();
    const base = items.filter((i) => {
      if (i.kind === "folder") return false;
      // Media mode is a universal picker — accept everything else.
      if (mode === "media") return true;
      // Note mode keeps the narrower default — markdown + canvas.
      return i.kind === "markdown" || i.kind === "canvas";
    });
    if (!q) return base.slice(0, 50);
    return base
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.path.toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [items, query, mode]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-idx="${highlight}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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
      const hit = filtered[highlight];
      if (hit) {
        onPick(hit);
        onClose();
      }
    }
  };

  const placeholder =
    mode === "media" ? "Search media in vault..." : "Search notes in vault...";

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === "media" ? "Insert media" : "Insert note"}
        className="absolute left-1/2 -translate-x-1/2 top-12 w-[640px] max-w-[90vw] bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center px-4 py-3 border-b border-white/[0.06] gap-2">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="flex-1 bg-transparent outline-none text-[14px] text-obs-textNormal placeholder:text-obs-textFaint"
          />
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </div>
        <div ref={listRef} className="max-h-[400px] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-2 text-[13px] text-obs-textFaint italic">
              {mode === "media"
                ? "No media files in the vault."
                : "No notes match."}
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                data-idx={idx}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => {
                  onPick(item);
                  onClose();
                }}
                className={`w-full text-left px-4 py-1.5 text-[13px] ${
                  idx === highlight
                    ? "bg-white/[0.067] text-obs-textNormal"
                    : "text-obs-textMuted"
                }`}
              >
                {item.kind === "markdown" ? item.name : item.path}
              </button>
            ))
          )}
        </div>
        <div className="border-t border-white/[0.06] px-4 py-2 text-[11px] text-obs-textFaint flex gap-4 flex-wrap">
          <span>
            <Kbd>↑↓</Kbd> to navigate
          </span>
          <span>
            <Kbd>↵</Kbd> to insert
          </span>
          <span>
            <Kbd>esc</Kbd> to dismiss
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-obs-textNormal bg-white/[0.06] rounded px-1 py-0.5 mr-0.5">
      {children}
    </span>
  );
}
