"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";

import { fetcher } from "@/lib/fetcher";
import type { VaultItem } from "./types";

type Props = {
  open: boolean;
  itemId: number | null;
  /** Currently-selected parent path — excluded from the list so we can't "move to current". */
  currentParentPath: string;
  onClose: () => void;
  /** Move into an existing folder (path "" means vault root). */
  onMove: (targetParentPath: string) => Promise<void> | void;
  /** Create the typed folder path and then move into it. Shift+Enter. */
  onCreateAndMove: (newFolderPath: string) => Promise<void> | void;
};

// Modal counterpart to QuickSwitcher but for picking a destination folder
// when the user invokes "Move file to…" from a tab dropdown / file context
// menu. Lists every folder in the vault (plus a "/" root option), supports
// fuzzy filtering by typing, ↑↓ navigation, Enter to move, Shift+Enter to
// create a new folder at the typed path and move into it.
export function MoveFileModal({
  open,
  itemId,
  currentParentPath,
  onClose,
  onMove,
  onCreateAndMove,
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
  }, [open, itemId]);

  // Build the candidate folder list. We include every folder in the vault as
  // its full path, plus a synthetic "/" entry for the vault root. The item's
  // current parent is filtered out (moving "to here" is a no-op) and — if the
  // item itself is a folder — itself and its descendants are filtered out so
  // the user can't move a folder into itself.
  const folderPaths = useMemo<string[]>(() => {
    if (!items) return [];
    const self = itemId != null ? items.find((i) => i.id === itemId) ?? null : null;
    const selfPath = self?.path ?? "";
    const selfIsFolder = self?.kind === "folder";
    const raw = items
      .filter((i) => i.kind === "folder")
      .map((i) => i.path)
      .filter((p) => {
        if (!selfIsFolder) return true;
        // Block moving a folder into itself or any of its descendants.
        return p !== selfPath && !p.startsWith(selfPath + "/");
      });
    // Always keep "/" (vault root) in the list — Obsidian shows it even when
    // the file is already at root. Filter out the current parent only for
    // non-root folders so the "move to here" no-op isn't offered for them.
    return ["", ...raw].filter((p) => p === "" || p !== currentParentPath);
  }, [items, itemId, currentParentPath]);

  // Filter on the typed query (substring match, case-insensitive). The empty
  // string represents the vault root which we render as "/", so a query of
  // "/" matches it explicitly.
  const filtered = useMemo<string[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return folderPaths;
    return folderPaths.filter((p) => {
      const display = p === "" ? "/" : p;
      return display.toLowerCase().includes(q);
    });
  }, [folderPaths, query]);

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

  const submitMove = async () => {
    const target = filtered[highlight];
    if (target === undefined) return;
    await onMove(target);
    onClose();
  };

  const submitCreateAndMove = async () => {
    const path = query.trim().replace(/^\/+/, "").replace(/\/+$/, "");
    if (!path) return;
    await onCreateAndMove(path);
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
      if (e.shiftKey && query.trim()) {
        await submitCreateAndMove();
      } else if (filtered.length > 0) {
        await submitMove();
      } else if (query.trim()) {
        // No matches but the user typed something — treat as create-and-move.
        await submitCreateAndMove();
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
      <div className="absolute left-1/2 -translate-x-1/2 top-16 w-[640px] max-w-[90vw] bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center px-4 py-3 border-b border-white/[0.06] gap-2">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a folder"
            aria-label="Move to folder"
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
              {query.trim()
                ? "Press shift+enter to create"
                : "No folders yet."}
            </div>
          ) : (
            filtered.map((path, idx) => {
              const display = path === "" ? "/" : path;
              const isActive = idx === highlight;
              return (
                <button
                  key={path === "" ? "__root__" : path}
                  data-idx={idx}
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={async () => {
                    await onMove(path);
                    onClose();
                  }}
                  className={`w-full text-left px-4 py-2 text-[13.5px] ${
                    isActive
                      ? "bg-white/[0.067] text-obs-textNormal"
                      : "text-obs-textMuted"
                  }`}
                >
                  {display}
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
            <Kbd>↵</Kbd> to move
          </span>
          <span>
            <Kbd>shift ↵</Kbd> to create
          </span>
          <span>
            <Kbd>esc</Kbd> to dismiss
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
