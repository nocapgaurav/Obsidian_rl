import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import type { VaultEntry, VaultTreeResponse } from "@/lib/types/vault";

interface UseVaultTreeResult {
  tree: VaultEntry | undefined;
  error: unknown;
  isLoading: boolean;
  mutate: () => Promise<unknown>;
}

export const useVaultTree = (): UseVaultTreeResult => {
  const { data, error, isLoading, mutate } = useSWR<VaultTreeResponse>(
    "/api/v1/vault/tree",
    fetcher,
  );
  return { tree: data?.root, error, isLoading, mutate };
};
