"use client";

import { useEffect, useRef, useState } from "react";
import {
  ClipboardCopy,
  Eye,
  FolderTree,
  MoreHorizontal,
  Pencil,
  X,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { DISABLED_STYLE } from "@/lib/disabled";
import type { Vault } from "@/hooks/useVaults";

interface VaultRowProps {
  vault: Vault;
  onActivate: () => Promise<unknown>;
  onRename: (newName: string) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  canRemove: boolean;
}

// One row in the left column of the manager modal. Shows name + path and a
// 3-dot menu. Clicking the body of an inactive row activates that vault.
// Rename inline-edits the name; Remove deletes after a confirm. Other menu
// items (Copy ID / Move / Reveal) are intentionally disabled.
export function VaultRow({
  vault,
  onActivate,
  onRename,
  onRemove,
  canRemove,
}: VaultRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(vault.name);
  const inputRef = useRef<HTMLInputElement>(null);
  // True for exactly one click after the rename input blurs. Prevents the
  // row's onClick from interpreting that dismissal click as a "select vault
  // to activate". Otherwise: user clicks rename → types → clicks outside →
  // blur fires commitRename + setEditing(false) → bubbling click hits the
  // row → row activates the (now-renamed) vault.
  const skipNextActivateRef = useRef(false);

  useEffect(() => {
    if (!editing) return;
    // Radix's dropdown-close cycle restores focus to the trigger button
    // for ~30-40ms after `onSelect`. A 60ms timeout outruns that without
    // hijacking focus a user might intentionally move elsewhere.
    const id = setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    }, 60);
    return () => clearTimeout(id);
  }, [editing]);

  async function commitRename() {
    const next = draft.trim();
    if (!next || next === vault.name) {
      setDraft(vault.name);
      setEditing(false);
      return;
    }
    // Real Obsidian lets the user OPEN the rename input on the currently-
    // open vault and even type into it, but rejects the commit — the
    // operation would require closing + reopening the file handles, which
    // isn't safe while the user is using it. Reset the draft back to the
    // original name, close the input, and surface a small notice in the
    // modal's corner (not the global toast lane, per the picker UX).
    if (vault.is_active) {
      setDraft(vault.name);
      setEditing(false);
      skipNextActivateRef.current = true;
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("obs:vault-rename-blocked", {
            detail: { message: "Can't rename a currently open vault." },
          }),
        );
      }
      return;
    }
    try {
      await onRename(next);
    } catch {
      setDraft(vault.name);
    } finally {
      setEditing(false);
      skipNextActivateRef.current = true;
    }
  }

  function cancelRename() {
    setDraft(vault.name);
    setEditing(false);
    skipNextActivateRef.current = true;
  }

  async function handleRemove() {
    if (!canRemove) return;
    await onRemove();
  }

  return (
    <div
      className={`group mb-1 flex items-start gap-2 rounded px-3 py-2 ${
        vault.is_active
          ? "bg-white/[0.06] ring-1 ring-inset ring-white/10"
          : "cursor-pointer hover:bg-white/[0.04]"
      }`}
      onClick={() => {
        // The dismissal click that just blurred the rename input also
        // hits this row's onClick (event order: blur fires → commit/cancel
        // flips `editing` to false → click bubbles up here). Without the
        // ref guard, clicking outside the input to commit/cancel would
        // activate the (just-renamed) vault. The flag is one-shot.
        if (skipNextActivateRef.current) {
          skipNextActivateRef.current = false;
          return;
        }
        if (!editing && !vault.is_active) void onActivate();
      }}
    >
      <div
        className="min-w-0 flex-1"
        // Stop the row click from firing while interacting with the
        // inline rename input.
        onClick={(e) => {
          if (editing) e.stopPropagation();
        }}
      >
        {editing ? (
          <input
            ref={inputRef}
            value={draft}
            maxLength={255}
            onChange={(e) => setDraft(e.target.value)}
            // Select-all on every focus event — backstops the useEffect
            // timer above. Even if Radix re-focuses the input after our
            // timer fires (or the user re-clicks into a partially-edited
            // input), text gets re-selected so the rename UX always lands
            // in the same place. Matches FileList's inline-rename pattern.
            onFocus={(e) => e.currentTarget.select()}
            // Click-outside commits the rename, matching real Obsidian's
            // vault picker UX. Escape still cancels.
            onBlur={() => void commitRename()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitRename();
              if (e.key === "Escape") cancelRename();
            }}
            // `selection:` Tailwind variant overrides the OS-default blue
            // text-highlight with the app's purple accent, matching every
            // other selectable surface in the picker.
            className="w-full rounded bg-black/30 px-1 py-0.5 text-[14px] text-obs-textNormal outline-none ring-1 ring-obs-accent/60 selection:bg-obs-accent/40 selection:text-obs-textNormal"
          />
        ) : (
          <div className="truncate text-[14px] font-medium text-obs-textNormal">
            {vault.name}
          </div>
        )}
        <div className="mt-0.5 truncate text-[11px] text-obs-textFaint">
          {vault.path}
        </div>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Actions for ${vault.name}`}
            // Stop click bubbling so opening the menu doesn't also fire the
            // row's activate handler.
            onClick={(e) => e.stopPropagation()}
            className="rounded p-1 text-obs-textFaint hover:bg-white/[0.06] hover:text-obs-textNormal"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          // VaultManagerModal sits at z-[100]; the shared menu surface
          // defaults to z-50, which would portal the menu behind the modal
          // overlay. Bump above the modal so it's actually visible.
          className="z-[110] min-w-[200px]"
          // React portals bubble events through the REACT tree (not the DOM
          // tree), so a click on any menu item would otherwise propagate to
          // the row's outer `onClick` and activate the vault. Stop the click
          // here so menu-item selections don't double as a vault-open.
          onClick={(e) => e.stopPropagation()}
        >
          <DropdownMenuItem
            disabled
            // Override the shared menu's `data-[disabled]:pointer-events-none`
            // so the not-allowed cursor still shows on hover. Radix still
            // blocks selection because `disabled` is set.
            className={`${DISABLED_STYLE} data-[disabled]:pointer-events-auto`}
          >
            <ClipboardCopy className="mr-2 h-3.5 w-3.5" />
            <span>Copy vault ID</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil className="mr-2 h-3.5 w-3.5" />
            <span>Rename vault…</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled
            // Override the shared menu's `data-[disabled]:pointer-events-none`
            // so the not-allowed cursor still shows on hover. Radix still
            // blocks selection because `disabled` is set.
            className={`${DISABLED_STYLE} data-[disabled]:pointer-events-auto`}
          >
            <FolderTree className="mr-2 h-3.5 w-3.5" />
            <span>Move vault…</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled
            // Override the shared menu's `data-[disabled]:pointer-events-none`
            // so the not-allowed cursor still shows on hover. Radix still
            // blocks selection because `disabled` is set.
            className={`${DISABLED_STYLE} data-[disabled]:pointer-events-auto`}
          >
            <Eye className="mr-2 h-3.5 w-3.5" />
            <span>Reveal vault in Finder</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => void handleRemove()}
            disabled={!canRemove}
            className={
              canRemove
                ? "text-red-400 focus:text-red-300"
                : `${DISABLED_STYLE} data-[disabled]:pointer-events-auto`
            }
          >
            <X className="mr-2 h-3.5 w-3.5" />
            <span>Remove from list</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
