import useSWR, { useSWRConfig } from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";

export interface Vault {
  id: number;
  name: string;
  path: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const KEY = "/api/vaults";

// SWR keys whose data depends on the currently-active vault. When the active
// vault flips we need to invalidate every matching cached entry so the UI
// re-fetches against the new vault.
function isVaultScopedKey(key: unknown): boolean {
  if (typeof key !== "string") return false;
  return (
    key === "/api/vault/items" ||
    key.startsWith("/api/vault/items/") ||
    key.startsWith("/api/search") ||
    key.startsWith("/api/tags") ||
    key === "/api/graph" ||
    key.startsWith("/api/backlinks/") ||
    key.startsWith("/api/outgoing/") ||
    key === "/api/bookmarks"
  );
}

export function useVaults() {
  const { data, error, isLoading, mutate } = useSWR<Vault[]>(KEY, fetcher);
  const { mutate: globalMutate } = useSWRConfig();

  async function invalidateVaultScoped(): Promise<void> {
    // Match any vault-scoped key including the array-keyed bases query.
    await globalMutate(
      (k) =>
        isVaultScopedKey(k) ||
        (Array.isArray(k) && k[0] === "bases-query"),
      undefined,
      { revalidate: true },
    );
  }

  const activeVault = data?.find((v) => v.is_active) ?? null;

  async function createVault(name: string): Promise<Vault> {
    const next = await mutationFetcher<Vault, { name: string }>(
      KEY,
      { arg: { name } },
      "POST",
    );
    await mutate();
    return next;
  }

  async function renameVault(id: number, name: string): Promise<Vault> {
    const next = await mutationFetcher<Vault, { name: string }>(
      `${KEY}/${id}`,
      { arg: { name } },
      "PATCH",
    );
    await mutate();
    return next;
  }

  async function deleteVault(id: number): Promise<void> {
    await mutationFetcher<unknown, undefined>(
      `${KEY}/${id}`,
      { arg: undefined },
      "DELETE",
    );
    // Deleting the active vault triggers the backend to promote another vault
    // to active, so vault-scoped caches (file tree, search, graph, bookmarks)
    // must refetch against the new active vault — same as `activateVault`.
    await mutate();
    await invalidateVaultScoped();
  }

  async function activateVault(id: number): Promise<Vault> {
    const next = await mutationFetcher<Vault, undefined>(
      `${KEY}/${id}/activate`,
      { arg: undefined },
      "POST",
    );
    // Update the vault list cache AND invalidate every vault-scoped cache
    // so the file tree, search, graph, bookmarks, etc. re-fetch against the
    // new active vault.
    await mutate();
    await invalidateVaultScoped();
    return next;
  }

  return {
    vaults: data ?? [],
    activeVault,
    error,
    isLoading,
    createVault,
    renameVault,
    deleteVault,
    activateVault,
  };
}
