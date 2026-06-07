"use client";

import { useEffect, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { useVaults } from "@/hooks/useVaults";

import { VaultManagerModal } from "./VaultManagerModal";

// Bottom-of-sidebar control that shows the current vault name and opens a
// dropdown listing all known vaults + a "Manage vaults…" entry.
export function VaultSwitcher() {
  const { vaults, activeVault, activateVault } = useVaults();
  const [managerOpen, setManagerOpen] = useState(false);

  // The command palette's "Manage vaults" / "Open vault..." / "Change vault..."
  // entries dispatch this event so any shell can pop the modal open without
  // lifting the state up to ObsidianApp.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = () => setManagerOpen(true);
    window.addEventListener("obs:open-vault-manager", handler);
    return () => window.removeEventListener("obs:open-vault-manager", handler);
  }, []);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-1.5 rounded px-2 py-1 text-[13px] text-obs-textNormal hover:bg-white/[0.067]"
            aria-label="Switch vault"
            // Radix's DropdownMenu generates the `id` via React.useId(), and
            // an upstream tree divergence (somewhere between the app root
            // and here) shifts the counter between SSR and the first client
            // render. Functionally harmless — the dropdown still works —
            // but React warns. Suppressing on this leaf is the surgical
            // mitigation; full diagnosis would require runtime tree
            // inspection across renders.
            suppressHydrationWarning
          >
            <ChevronsUpDown className="h-3.5 w-3.5 opacity-60" />
            <span className="truncate max-w-[140px]">
              {activeVault?.name ?? "No vault"}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="min-w-[220px]">
          {vaults.map((v) => (
            <DropdownMenuItem
              key={v.id}
              onSelect={() => {
                if (!v.is_active) void activateVault(v.id);
              }}
              className="flex items-center gap-2"
            >
              <span className="w-4 inline-flex items-center justify-center">
                {v.is_active ? <Check className="h-3.5 w-3.5" /> : null}
              </span>
              <span className="truncate">{v.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setManagerOpen(true)}>
            <span className="w-4" />
            <span>Manage vaults…</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <VaultManagerModal open={managerOpen} onClose={() => setManagerOpen(false)} />
    </>
  );
}
