"use client";

import { useEffect, useState } from "react";

import { VaultList } from "./VaultList";
import { DefaultRightPanel } from "./DefaultRightPanel";
import { CreateVaultPanel } from "./CreateVaultPanel";

interface VaultManagerModalProps {
  open: boolean;
  onClose: () => void;
}

type RightView = "default" | "create";

// macOS-style "Welcome" modal that lists known vaults on the left and shows
// either the default actions panel or the create-vault form on the right.
// Matches the Obsidian vault picker screenshot.
export function VaultManagerModal({ open, onClose }: VaultManagerModalProps) {
  const [view, setView] = useState<RightView>("default");
  // Corner notice for vault picker UX (e.g. "Can't rename a currently open
  // vault."). Rendered in the modal's top-right, NOT in the global toast
  // lane — matches real Obsidian's vault-picker error placement.
  const [cornerNotice, setCornerNotice] = useState<string | null>(null);

  // Reset to default view + clear notice whenever the modal opens.
  useEffect(() => {
    if (open) {
      setView("default");
      setCornerNotice(null);
    }
  }, [open]);

  // Esc to close.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // VaultRow dispatches `obs:vault-rename-blocked` when the user tries to
  // commit a rename on the active vault — show the message in the corner.
  useEffect(() => {
    if (!open) return;
    if (typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      const msg = detail?.message ?? "Can't rename a currently open vault.";
      setCornerNotice(msg);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setCornerNotice(null), 3000);
    };
    window.addEventListener("obs:vault-rename-blocked", handler);
    return () => {
      window.removeEventListener("obs:vault-rename-blocked", handler);
      if (timer) clearTimeout(timer);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Vault manager"
        className="relative flex h-[600px] w-[900px] overflow-hidden rounded-xl border border-white/10 bg-[#1e1e1e] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Inline corner notice — surfaces vault-picker errors (e.g. trying
            to rename the currently open vault) without pulling in the global
            top-right toast lane. Positioned over the right pane so it never
            occludes the vault list on the left. */}
        {cornerNotice ? (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute right-4 top-4 z-20 rounded-lg bg-black/85 px-3 py-2 text-[13px] text-obs-textNormal shadow-lg ring-1 ring-white/10"
          >
            {cornerNotice}
          </div>
        ) : null}
        {/* Title bar with traffic-light buttons (red/yellow/green). Only the
            red one closes; the others are visual chrome. */}
        <div className="absolute left-0 right-0 top-0 z-10 flex h-9 items-center gap-2 px-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-3 w-3 rounded-full bg-[#ff5f57] hover:opacity-80"
          />
          <span
            aria-hidden="true"
            className="h-3 w-3 rounded-full bg-[#febc2e] opacity-80"
          />
          <span
            aria-hidden="true"
            className="h-3 w-3 rounded-full bg-[#28c840] opacity-80"
          />
        </div>

        {/* Left column: vault list — subtly lighter background to match
            real Obsidian's two-tone Welcome modal. */}
        <div className="flex w-[380px] flex-col border-r border-white/10 bg-[#262626] pt-12">
          <VaultList />
        </div>

        {/* Right column: actions OR create form */}
        <div className="flex flex-1 flex-col pt-12">
          {view === "default" ? (
            <DefaultRightPanel onCreate={() => setView("create")} />
          ) : (
            <CreateVaultPanel
              onBack={() => setView("default")}
              // Real Obsidian closes the entire vault-manager modal after a
              // successful create — the user is dropped straight into the
              // new vault, not back to the picker. Switch the right pane
              // back to default first so the next open lands cleanly.
              onCreated={() => {
                setView("default");
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
