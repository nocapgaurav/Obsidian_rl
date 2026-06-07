import useSWR from "swr";

import { mutationFetcher } from "@/lib/fetcher";
import type { Predicate } from "@/lib/bases";
import type { VaultItem } from "@/components/ObsidianApp/types";

interface BasesQueryRequest {
  filter: Predicate | null;
  order: string[];
  limit?: number;
}

/** Per-row aggregates the backend computes over the item's markdown body
 *  so the frontend can sort / group by `file.embeds` / `file.links` /
 *  `file.tags` / `file.size` / `file.backlinks` without re-fetching each
 *  item's content. `backlinks` is built from a vault-wide reverse index
 *  on the backend (target → sources). */
export interface BasesFileMeta {
  size?: number;
  embeds?: string[];
  links?: string[];
  tags?: string[];
  backlinks?: string[];
}

interface BasesResult {
  item: VaultItem;
  properties: Record<string, unknown>;
  file_meta?: BasesFileMeta;
}

export interface BasesQueryResponse {
  results: BasesResult[];
}

// Use SWR with the request body as part of the cache key so different
// queries don't collide. We POST via mutationFetcher because the request
// body carries the predicate.
export function useBasesQuery(request: BasesQueryRequest | null) {
  const key = request ? ["bases-query", JSON.stringify(request)] : null;
  const { data, error, isLoading } = useSWR<BasesQueryResponse>(key, async () => {
    return mutationFetcher<BasesQueryResponse, BasesQueryRequest>(
      "/api/bases/query",
      { arg: request as BasesQueryRequest },
      "POST",
    );
  });
  return { data, error, isLoading };
}
