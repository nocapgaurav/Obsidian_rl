"use client";

import { useVaults } from "@/hooks/useVaults";

import { VaultRow } from "./VaultRow";

// Left column of the manager modal. Lists all known vaults; each row has a
// 3-dot menu (rename / remove enabled, copy/move/reveal disabled). Clicking
// the body of an inactive row activates that vault.
export function VaultList() {
  const { vaults, renameVault, deleteVault, activateVault } = useVaults();

  return (
    <div className="flex-1 overflow-y-auto px-3 py-2">
      {vaults.map((v) => (
        <VaultRow
          key={v.id}
          vault={v}
          onActivate={() => activateVault(v.id)}
          onRename={(name) => renameVault(v.id, name)}
          onRemove={() => deleteVault(v.id)}
          canRemove={vaults.length > 1}
        />
      ))}
    </div>
  );
}
