"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";

import { fetcher } from "@/lib/fetcher";
import type { VaultItem } from "./types";

type Props = {
  open: boolean;
  /** The file being merged FROM — excluded from the destination list. */
  sourceItemId: number | null;
  onClose: () => void;
  /** Append the source's content into this destination, then delete the source. */
  onMerge: (destItemId: number) => Promise<void> | void;
};

// Destination picker for "Merge entire file with…". Lists every markdown file
// in the vault (the only kind that holds editable text), excluding the source.
// Layout mirrors MoveFileModal: search box + scrollable list + keyboard nav,
// plus a clarifying hint that the source file will be deleted after the merge.
export function MergeFileModal({
  open,
  sourceItemId,
  onClose,
  onMerge,
}: Props) {
  const { data: items } = useSWR<VaultItem[]>(
    open ? "/api/vault/items" : null,
    fetcher,
  );
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlight(0);
    }
  }, [open, sourceItemId]);

  const candidates = useMemo<VaultItem[]>(() => {
    if (!items) return [];
    return items.filter(
      (i) => i.kind === "markdown" && i.id !== sourceItemId,
    );
  }, [items, sourceItemId]);

  const filtered = useMemo<VaultItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.path.toLowerCase().includes(q),
    );
  }, [candidates, query]);

  useEffect(() => {
    setHighlight(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-idx="${highlight}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [highlight, open]);

  if (!open) return null;

  const submit = async () => {
    const dest = filtered[highlight];
    if (!dest) return;
    await onMerge(dest.id);
    onClose();
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      await submit();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute left-1/2 -translate-x-1/2 top-16 w-[640px] max-w-[90vw] bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center px-4 py-3 border-b border-white/[0.06] gap-2">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Merge into note…"
            aria-label="Merge into file"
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
              No notes to merge into.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isActive = idx === highlight;
              return (
                <button
                  key={item.id}
                  data-idx={idx}
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={async () => {
                    await onMerge(item.id);
                    onClose();
                  }}
                  className={`w-full text-left px-4 py-2 text-[13.5px] ${
                    isActive
                      ? "bg-white/[0.067] text-obs-textNormal"
                      : "text-obs-textMuted"
                  }`}
                >
                  <div>{item.name}</div>
                  {item.parent_path ? (
                    <div className="text-[11.5px] text-obs-textFaint">
                      {item.parent_path}
                    </div>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
        <div className="border-t border-white/[0.06] px-4 py-2 text-[11px] text-obs-textFaint flex gap-4 justify-center flex-wrap">
          <span>
            <Kbd>↑↓</Kbd> to navigate
          </span>
          <span>
            <Kbd>↵</Kbd> to merge
          </span>
          <span>
            <Kbd>esc</Kbd> to dismiss
          </span>
          <span className="text-obs-red/80">
            Source file will be deleted after merge.
          </span>
        </div>
      </div>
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
