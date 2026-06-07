"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";

import { DISABLED_STYLE } from "@/lib/disabled";
import { useVaults } from "@/hooks/useVaults";

import { ObsidianLogo } from "./ObsidianLogo";

interface CreateVaultPanelProps {
  onBack: () => void;
  onCreated: () => void;
}

// "Create local vault" view — replaces the default actions panel when the
// user hits Create. Layout matches the screenshot:
//   - Back link
//   - "Create local vault" header
//   - Card with two rows: Vault name (input, enabled) + Location (Browse, disabled)
//   - Centered Create button
export function CreateVaultPanel({ onBack, onCreated }: CreateVaultPanelProps) {
  const { createVault, activateVault } = useVaults();
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Vault name is required");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const next = await createVault(trimmed);
      // Matches Obsidian's create flow: the new vault becomes active right
      // after creation so the user lands in it instead of the previous one.
      if (!next.is_active) await activateVault(next.id);
      // Signal to the shell that this is a freshly-minted vault so it can set
      // up the Welcome + Graph view split (see ObsidianApp's listener).
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("obs:vault-just-created", {
            detail: { vaultId: next.id },
          }),
        );
      }
      setName("");
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create vault");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center px-12 py-6">
      <ObsidianLogo />
      <div className="mt-2 text-[28px] font-bold text-obs-textNormal">Obsidian</div>
      <div className="mt-1 text-[12px] text-obs-textFaint">Version 1.12.7</div>

      <div className="mt-6 w-full">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1 text-[13px] text-obs-textNormal hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>
        <div className="mt-1 text-[15px] font-semibold text-obs-textNormal">
          Create local vault
        </div>

        <div className="mt-3 w-full rounded-lg border border-white/10 bg-black/20 px-5 py-1">
          <div className="flex items-center justify-between py-3">
            <div>
              <div className="text-[14px] font-semibold text-obs-textNormal">
                Vault name
              </div>
              <div className="mt-0.5 text-[12px] text-obs-textFaint">
                Pick a name for your awesome vault.
              </div>
            </div>
            <input
              type="text"
              value={name}
              // Mirrors backend's `VaultCreate.name` max_length=255 so the
              // input refuses additional characters at the boundary.
              maxLength={255}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !submitting) void handleCreate();
              }}
              placeholder="Vault name"
              className="w-[200px] rounded-md border border-white/10 bg-black/30 px-3 py-1.5 text-[13px] text-obs-textNormal outline-none focus:border-obs-accent/60"
              autoFocus
            />
          </div>
          <div className="border-t border-white/10" />
          <div className="flex items-center justify-between py-3">
            <div>
              <div className="text-[14px] font-semibold text-obs-textNormal">
                Location
              </div>
              <div className="mt-0.5 text-[12px] text-obs-textFaint">
                Pick a place to put your new vault.
              </div>
            </div>
            {/* Location/Browse is intentionally disabled per spec — the
                backend auto-generates a cosmetic path from the vault name. */}
            <button
              type="button"
              disabled
              className={`${DISABLED_STYLE} rounded-md bg-white/[0.06] px-3 py-1.5 text-[13px] text-obs-textNormal`}
              aria-disabled="true"
            >
              Browse
            </button>
          </div>
        </div>

        {error ? (
          <div className="mt-3 text-center text-[12px] text-red-400">{error}</div>
        ) : null}

        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={submitting || !name.trim()}
            className="rounded-md bg-obs-accent px-4 py-1.5 text-[13px] font-medium text-white hover:bg-obs-accent/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "Creating…" : "Create"}
          </button>
        </div>
      </div>
    </div>
  );
}
