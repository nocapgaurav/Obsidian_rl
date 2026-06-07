"use client";

// Inline "+ New" popover. Opens anchored under the toolbar button, eagerly
// creates a fresh markdown note in the vault, applies the view's filter
// defaults + column stubs (so the row matches the active filter and shows
// editable property cells for every visible column), and embeds the
// existing PropertiesPane for inline editing.
//
// Lifecycle:
//   open=true  → POST /vault/items, PATCH /properties with defaults,
//                store the created item, render the editing surface
//   close      → popover disappears, note stays in the vault (Obsidian
//                eager-create semantics — empty notes can be deleted from
//                the file list)
//   expand     → close popover + onOpenItem(created) switches to the tab
//
// Title commits on Enter / blur via PATCH /vault/items/{id} with `name`.
// Properties live-save via the embedded PropertiesPane (auto-PATCH per edit).

import { Maximize2 } from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import useSWR, { useSWRConfig } from "swr";

import { ApiError, fetcher, mutationFetcher } from "@/lib/fetcher";
import { validateFileName } from "@/lib/fileNameValidation";
import { parseFrontmatter } from "@/lib/frontmatter";
import { cn } from "@/lib/utils";
import type { BasePropertyType } from "@/lib/bases";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { PropertiesPane } from "../PropertiesPane";

import { computePopoverPlacement, useScrollLock } from "./useFloatingPosition";

type ItemDetail = VaultItem & { content: string | null };

export interface ColumnStub {
  /** Bare property key (no `note.` prefix) — what backend writes. */
  key: string;
  /** Type used to pick a sensible empty value. */
  type: BasePropertyType;
}

export interface NewRecordPopoverProps {
  open: boolean;
  anchorRect: { left: number; top: number; bottom: number } | null;
  /** Filter-derived defaults (e.g. `{categories: ["[[Albums]]"]}`). These
   *  win over column stubs — the new note must satisfy the active filter. */
  filterDefaults: Record<string, unknown>;
  /** Bare keys + types for every visible column except `file.*` virtuals.
   *  Empty values are chosen per type so PropertiesPane renders the right
   *  control (chips for list, "Empty" placeholder for text/number/date). */
  columnStubs: ColumnStub[];
  /** Folder the new record should be created inside. Derived from a
   *  "file is in folder/X" filter clause via `deriveFileLocationDefault`
   *  so the row satisfies the active filter and shows up in the table
   *  immediately. Empty string = vault root. */
  parentPath?: string;
  onClose: () => void;
  onOpenItem: (item: VaultItem) => void;
}

function emptyValueFor(type: BasePropertyType): unknown {
  switch (type) {
    case "list":
      return [];
    case "checkbox":
      return false;
    default:
      // text / number / date — null produces `key:` (no value) in YAML, which
      // PropertiesPane renders as a muted "Empty" placeholder.
      return null;
  }
}

export function NewRecordPopover({
  open,
  anchorRect,
  filterDefaults,
  columnStubs,
  parentPath = "",
  onClose,
  onOpenItem,
}: NewRecordPopoverProps) {
  const [item, setItem] = useState<VaultItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  // Inline error bubble under the title input (e.g. duplicate name). Auto-
  // dismisses after 900ms — matches the editor pane's behavior.
  const [titleError, setTitleError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const createGuardRef = useRef(false);
  // Set while a title PATCH is in flight. The click-outside handler and the
  // input's onBlur both call commitTitle, and without this guard a single
  // outside click can fire two parallel PATCHes (the second one races on
  // the stale name and 409s).
  const commitInFlightRef = useRef(false);
  const { mutate } = useSWRConfig();

  // Helper: refresh every active Bases query so the surrounding table re-
  // renders with the new/updated row. Called after create, rename, and on
  // every detail change (which covers inline property edits).
  const refreshBasesQuery = useCallback(() => {
    void mutate(
      (key) => Array.isArray(key) && key[0] === "bases-query",
      undefined,
      { revalidate: true },
    );
  }, [mutate]);

  // Build the full defaults dict from filter + stubs. Filter values take
  // precedence; stubs only fill in keys the filter didn't already set.
  const defaultsPayload = useMemo(() => {
    const out: Record<string, unknown> = { ...filterDefaults };
    for (const { key, type } of columnStubs) {
      if (key in out) continue;
      out[key] = emptyValueFor(type);
    }
    return out;
  }, [filterDefaults, columnStubs]);

  // Eager creation: on first open of the popover, POST the item then PATCH
  // the stub defaults. The guard ref prevents a double-create if React's
  // StrictMode fires the effect twice in dev.
  useEffect(() => {
    if (!open) return;
    if (item || creating || createGuardRef.current) return;
    createGuardRef.current = true;
    setCreating(true);
    void (async () => {
      try {
        const created = await mutationFetcher<VaultItem>("/api/vault/items", {
          arg: { kind: "markdown", name: "Untitled", parent_path: parentPath },
        });
        if (Object.keys(defaultsPayload).length > 0) {
          await mutationFetcher(
            `/api/vault/items/${created.id}/properties`,
            {
              arg: { set: defaultsPayload },
              method: "PATCH",
            },
          );
        }
        // Refresh vault list (new item appears in file tree) and every base
        // query (so the new row shows up in the surrounding table immediately
        // — no reload required).
        await mutate("/api/vault/items");
        refreshBasesQuery();
        setItem(created);
        setTitleDraft(created.name);
        // Focus + select the title so user can rename immediately.
        queueMicrotask(() => {
          titleInputRef.current?.focus();
          titleInputRef.current?.select();
        });
      } catch (e) {
        setCreateError((e as Error)?.message ?? "Failed to create note");
      } finally {
        setCreating(false);
      }
    })();
  }, [open, item, creating, defaultsPayload, parentPath, mutate, refreshBasesQuery]);

  // Reset on close so reopening creates a fresh note rather than re-showing
  // the previous one.
  useEffect(() => {
    if (!open) {
      setItem(null);
      setTitleDraft("");
      setCreateError(null);
      setTitleError(null);
      createGuardRef.current = false;
    }
  }, [open]);

  // Auto-dismiss the inline title-error bubble after 900ms so it doesn't
  // linger after the user moves on. Cleared early when the user starts
  // typing a correction (see onChange below).
  useEffect(() => {
    if (!titleError) return;
    const id = window.setTimeout(() => setTitleError(null), 900);
    return () => window.clearTimeout(id);
  }, [titleError]);


  // Pull the live note detail so PropertiesPane has fresh content (it
  // re-renders whenever a property edit revalidates this cache key).
  const { data: detail } = useSWR<ItemDetail>(
    item ? `/api/vault/items/${item.id}` : null,
    fetcher,
  );
  const parsed = useMemo(
    () => parseFrontmatter(detail?.content),
    [detail?.content],
  );

  // Whenever the open note's stored state changes (rename, property edit
  // committed via PropertiesPane), refresh the surrounding table so the
  // user sees the change without needing to reload. The ref guard prevents
  // a redundant refetch when SWR re-emits the same `updated_at`.
  const lastSeenUpdatedAtRef = useRef<string | null>(null);
  useEffect(() => {
    if (!detail?.updated_at) return;
    if (lastSeenUpdatedAtRef.current === detail.updated_at) return;
    lastSeenUpdatedAtRef.current = detail.updated_at;
    refreshBasesQuery();
  }, [detail?.updated_at, refreshBasesQuery]);

  // Vault items list — read from the shared SWR cache (the shell fetches
  // this on mount, so this useSWR call reuses the cache and triggers no
  // extra request). Used to surface the "There's already a file with the
  // same name" bubble on EVERY keystroke instead of only after a failed
  // PATCH returns 409.
  const { data: allItems } = useSWR<VaultItem[]>("/api/vault/items", fetcher);

  // Live title validation. Computed on every render so the bubble pops
  // the moment the user types a forbidden char OR a name that collides
  // with a sibling — and disappears the moment they fix it.
  //
  //   1. Forbidden chars (`* " \ / < > : | ?`) — same rule as the rest
  //      of the rename surfaces (RenameDialog, EditableHeading, FileList).
  //   2. Sibling collision — case-insensitive match against any other
  //      item in the same `parent_path`. Mirrors the backend's 409
  //      condition so the user sees it without waiting for a network
  //      round-trip.
  //
  // Empty drafts skip the check — they're handled by commitTitle's
  // "revert to current name" branch and don't warrant a scary red bubble
  // while the user is mid-edit.
  const liveTitleError = useMemo(() => {
    const trimmed = titleDraft.trim();
    if (!trimmed) return null;
    const charErr = validateFileName(titleDraft);
    if (charErr) return charErr;
    if (item && allItems) {
      const parent = item.parent_path ?? "";
      const lower = trimmed.toLowerCase();
      // Skip our own row (its name is the OLD value while the user is
      // editing the input). Matching against ourselves would produce a
      // false-positive duplicate-name error.
      const collision = allItems.some(
        (i) =>
          i.id !== item.id &&
          (i.parent_path ?? "") === parent &&
          i.name.toLowerCase() === lower,
      );
      if (collision) return "There's already a file with the same name";
    }
    return null;
  }, [titleDraft, item, allItems]);

  // Live error wins over server error — the live one always reflects the
  // current draft, while `titleError` may be stale (e.g. a duplicate-name
  // 409 from a previous attempt the user has since edited).
  const displayedTitleError = liveTitleError ?? titleError;

  const commitTitle = useCallback(async () => {
    if (!item) return;
    // De-dup the click-outside + onBlur double-fire. Without this, a click
    // outside the popover triggers (a) the popover's mousedown handler
    // (which now calls commitTitle so the rename lands before unmount) and
    // (b) the input's onBlur (focus loss). Both would race the same PATCH.
    if (commitInFlightRef.current) return;
    const next = titleDraft.trim();
    if (!next || next === item.name) {
      setTitleDraft(item.name);
      return;
    }
    // Block commit on any live-validation failure (forbidden chars OR
    // sibling-name collision). The bubble is already on screen via
    // `liveTitleError` so the user can fix it inline; we just refuse to
    // send the PATCH instead of waiting for the backend to 409.
    if (liveTitleError) return;
    commitInFlightRef.current = true;
    try {
      const updated = await mutationFetcher<VaultItem>(
        `/api/vault/items/${item.id}`,
        { arg: { name: next }, method: "PATCH" },
      );
      await mutate("/api/vault/items");
      await mutate(`/api/vault/items/${item.id}`);
      // Refresh the table so the renamed row shows the new name without
      // requiring a reload.
      refreshBasesQuery();
      setItem(updated);
      setTitleDraft(updated.name);
      setTitleError(null);
    } catch (e) {
      // Duplicate name: surface the canonical red bubble — auto-dismisses
      // in 900ms (see effect above). Other errors: same bubble with the
      // server message. The input stays focused so the user can correct
      // and retry without re-clicking the title.
      const msg =
        e instanceof ApiError && e.status === 409
          ? "There's already a file with the same name"
          : (e as Error)?.message ?? "Rename failed";
      setTitleError(msg);
      // Keep the user's draft so they can fix the conflict in place rather
      // than retyping from scratch. Re-focus next tick.
      queueMicrotask(() => titleInputRef.current?.focus());
    } finally {
      commitInFlightRef.current = false;
    }
  }, [item, titleDraft, liveTitleError, mutate, refreshBasesQuery]);

  // Outside-click is captured by a transparent backdrop sibling.
  // Backdrop click dismisses — and commits any pending title rename
  // before closing. Real Obsidian treats "click away" as a confirm.
  const handleClose = useCallback(() => {
    void commitTitle();
    onClose();
  }, [commitTitle, onClose]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") handleClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, handleClose]);

  // Click-outside dismissal. The comment above references a backdrop
  // sibling that doesn't actually exist in this JSX, so without this
  // listener the popover stayed open forever unless the user hit Esc.
  // Native document listener (not React) so it isn't blocked by the
  // popover root's `onMouseDown={isolate}` stopPropagation. Routes
  // through handleClose so the pending title rename commits before
  // close.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!containerRef.current) return;
      if (containerRef.current.contains(e.target as Node)) return;
      handleClose();
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, handleClose]);

  useScrollLock(open, containerRef);

  function onTitleKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      // Invalid draft (forbidden chars OR duplicate-name): revert the
      // input to the previous saved name and surface the error in the
      // bubble. Matches the EditableHeading pattern — pressing Enter on
      // a rejected name doesn't leave the input stuck with the bad text,
      // it rolls back to the source of truth so the user sees their
      // attempt didn't take. The bubble persists briefly via the 900ms
      // titleError auto-dismiss timer.
      if (liveTitleError && item) {
        setTitleError(liveTitleError);
        setTitleDraft(item.name);
        e.currentTarget.blur();
        return;
      }
      void commitTitle();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (item) setTitleDraft(item.name);
      e.currentTarget.blur();
    }
  }

  if (!open || !anchorRect) return null;

  // Viewport-aware clamp — same pattern as FilterPopover. Auto-flips
  // above the trigger when there isn't enough room below. Width caps at
  // 560 on wide screens and shrinks to (viewport - 16) on narrow ones.
  const W =
    typeof window !== "undefined" ? window.innerWidth : 1200;
  const popoverWidth = Math.min(560, W - 16);
  const placement = computePopoverPlacement(anchorRect, popoverWidth, {
    estimatedHeight: containerRef.current?.offsetHeight ?? 440,
  });

  const style: React.CSSProperties = {
    position: "fixed",
    left: placement.left,
    top: placement.top,
    zIndex: 60,
    width: "min(560px, calc(100vw - 16px))",
    maxHeight: `${placement.maxHeight}px`,
    overflowY: "auto",
  };

  // Portal so the popover escapes any ancestor `transform` (canvas pan/
  // zoom wrapper) that would otherwise claim the containing block for
  // its `position: fixed` and scale it inside the canvas world.
  if (typeof document === "undefined") return null;
  // Isolate the popover from the React tree above it. The portal moves
  // the DOM to document.body, but React synthetic events still bubble
  // through the React parent chain — which in a canvas embed includes
  // the NodeCard / CanvasView, whose mousedown handlers start a drag /
  // clear selection / steal focus when an event slips past
  // FileBody's interactive-element filter. Stopping mouse + click
  // here keeps every popover gesture local to the popover itself.
  // Native document listeners (click-outside, scroll lock) bubble at
  // the DOM level and are unaffected by these synthetic-event stops.
  const isolate = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div
      ref={containerRef}
      data-bases-popover="new-record"
      style={style}
      className={cn(
        "rounded-md border border-black/40",
        "bg-[#262626] shadow-[0_10px_30px_rgba(0,0,0,0.5)]",
        "text-[13px] text-[color:var(--obs-text,#dcddde)]",
      )}
      onMouseDown={isolate}
      onMouseUp={isolate}
      onClick={isolate}
      onDoubleClick={isolate}
      onPointerDown={isolate}
      onKeyDown={isolate}
      onWheel={isolate}
    >
      {/* ── Title row ─────────────────────────────────────────── */}
      <div className="relative flex items-center gap-2 border-b border-white/[0.04] px-4 pt-4 pb-2">
        <input
          ref={titleInputRef}
          type="text"
          value={titleDraft}
          onChange={(e) => {
            setTitleDraft(e.target.value);
            // Dismiss the duplicate-name bubble as soon as the user starts
            // editing — the displayed error is about the old draft, not
            // what they're typing now. The forbidden-char bubble is driven
            // by `liveTitleError` (computed from the draft) so it tracks
            // the new input automatically.
            if (titleError) setTitleError(null);
          }}
          onFocus={() => {
            if (titleError) setTitleError(null);
          }}
          onBlur={() => void commitTitle()}
          onKeyDown={onTitleKey}
          disabled={!item}
          placeholder={creating ? "Creating…" : "Untitled"}
          aria-invalid={displayedTitleError != null}
          className={cn(
            "flex-1 bg-transparent text-[20px] font-semibold outline-none",
            "text-[color:var(--obs-text,#dcddde)] placeholder:text-[color:var(--obs-text-faint,#666)]",
            "selection:bg-[color:var(--obs-accent,#8b5cf6)]/40",
            "disabled:opacity-60",
          )}
        />
        <button
          type="button"
          onClick={() => {
            if (item) onOpenItem(item);
            onClose();
          }}
          disabled={!item}
          aria-label="Open in editor"
          title="Open in editor"
          className={cn(
            "rounded p-1 text-[color:var(--obs-text-faint,#888)]",
            "hover:bg-white/[0.06] hover:text-[color:var(--obs-text,#dcddde)]",
            "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent",
          )}
        >
          <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
        </button>
        {displayedTitleError ? (
          // Red bubble with an upward arrow — matches EditableHeading's
          // duplicate-name styling. `pointer-events-none` so it never
          // intercepts clicks on the title input beneath. Source is
          // `displayedTitleError` (live forbidden-char check first, then
          // server-side errors like duplicate name).
          <div
            role="alert"
            className="absolute left-4 top-full z-50 mt-1 select-none pointer-events-none"
          >
            <div
              className="ml-3 h-0 w-0"
              style={{
                borderLeft: "6px solid transparent",
                borderRight: "6px solid transparent",
                borderBottom: "6px solid var(--obs-red, #e54b4b)",
              }}
            />
            <div className="whitespace-nowrap rounded-md bg-obs-red px-3 py-1.5 text-[13px] font-semibold text-white shadow-lg">
              {displayedTitleError}
            </div>
          </div>
        ) : null}
      </div>

      {/* ── Body: PropertiesPane (or loading / error state) ─────── */}
      <div className="px-4 py-3">
        {createError ? (
          <div className="rounded border border-red-400/30 bg-red-400/5 px-2 py-1.5 text-[12px] text-red-300">
            {createError}
          </div>
        ) : item ? (
          <PropertiesPane
            properties={parsed.properties}
            itemId={item.id}
          />
        ) : (
          <div className="text-[12px] text-[color:var(--obs-text-faint,#888)] italic">
            Creating…
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
