"use client";

import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import type { EmbedRef } from "@/lib/embeds";
import type { VaultItem } from "@/components/ObsidianApp/types";

import { EmbedCard } from "./EmbedCard";

// Wraps EmbedCard so callers without a VaultItem[] in scope can still
// render embeds — used by the TipTap NodeView, which can't easily receive
// the items list as a prop. SWR's cache dedupes the request, so even with
// many embeds we make at most one /api/vault/items call.
export function EmbedCardStandalone({ embed }: { embed: EmbedRef }) {
  const { data: items } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  return <EmbedCard embed={embed} items={items} />;
}
