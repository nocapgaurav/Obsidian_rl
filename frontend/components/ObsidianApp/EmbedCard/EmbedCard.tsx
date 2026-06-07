"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import useSWR from "swr";
import { FileText, FileCode, Image as ImageIcon, FileQuestion, Database, Frame } from "lucide-react";

import { fetcher } from "@/lib/fetcher";
import type { EmbedRef } from "@/lib/embeds";
import { resolveEmbed } from "@/lib/embeds";
import { isExternalUrl } from "@/lib/externalLinks";
import type { VaultItem } from "@/components/ObsidianApp/types";
import { BasesView } from "@/components/ObsidianApp/BasesView";

type ItemDetail = VaultItem & { content: string | null };

interface EmbedCardProps {
  embed: EmbedRef;
  // Pass the flat vault item list so EmbedCard can resolve targets without
  // fetching it itself (and without an N+1 problem when many embeds appear).
  items: VaultItem[] | undefined;
}

const KIND_ICON = {
  markdown: FileText,
  base: Database,
  canvas: Frame,
  image: ImageIcon,
  pdf: FileCode,
  other: FileQuestion,
} as const;

// Resolves the embed target and renders its content inline for markdown
// targets. Other kinds render a labeled placeholder until the feature lands.
export function EmbedCard({ embed, items }: EmbedCardProps) {
  const target = resolveEmbed(embed.name, items, embed.kind);
  const Icon = KIND_ICON[embed.kind] ?? FileQuestion;

  if (!target) {
    return (
      <div className="my-3 flex items-center gap-2 rounded border border-dashed border-[color:var(--obs-border,rgba(255,255,255,0.1))] px-3 py-2 text-[13px] text-[color:var(--obs-text-faint,#888)]">
        <Icon className="h-4 w-4 shrink-0" />
        <span>
          <span className="font-medium">{embed.rawTarget}</span> &mdash; not found in vault
        </span>
      </div>
    );
  }

  // Dispatch on the resolved target's kind — not the embed-text-inferred
  // kind — so `![[Evergreen]]` (no extension) picks the right renderer
  // based on what actually resolved in the vault.
  if (target.kind === "markdown") {
    return <MarkdownEmbed target={target} alias={embed.alias} />;
  }
  if (target.kind === "base") {
    return <BaseEmbed target={target} alias={embed.alias} />;
  }

  // .canvas — placeholder until a Canvas viewer lands.
  return (
    <figure className="my-3 rounded border border-[color:var(--obs-border,rgba(255,255,255,0.1))] bg-white/[0.02] px-3 py-2">
      <figcaption className="flex items-center gap-2 text-[12px] text-[color:var(--obs-text-muted,#a3a3a3)]">
        <Icon className="h-4 w-4 shrink-0" />
        <span className="font-medium text-[color:var(--obs-text,#dcddde)]">
          {embed.alias ?? target.name}
        </span>
        <span className="text-[color:var(--obs-text-faint,#888)]">
          ({embed.kind} embed preview not supported yet)
        </span>
      </figcaption>
    </figure>
  );
}

// Inline-renders the target note's body. Skips its frontmatter; doesn't
// recursively process embeds (Obsidian does — that's a follow-up).
function MarkdownEmbed({
  target,
  alias,
}: {
  target: VaultItem;
  alias: string | null;
}) {
  const { data, isLoading } = useSWR<ItemDetail>(
    `/api/vault/items/${target.id}`,
    fetcher,
  );

  return (
    <figure className="my-3 rounded border-l-2 border-[color:var(--obs-accent,#8b5cf6)] bg-white/[0.02] px-4 py-2">
      <figcaption className="mb-1 text-[12px] text-[color:var(--obs-text-muted,#a3a3a3)]">
        {alias ?? target.name}
      </figcaption>
      {isLoading ? (
        <div className="text-[13px] text-[color:var(--obs-text-faint,#888)]">Loading…</div>
      ) : (
        <article className="prose prose-invert max-w-none text-[14px] [&_p]:my-1 [&_h1]:text-[18px] [&_h2]:text-[16px] [&_h3]:text-[15px]">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              // Mirror EditorPane's reading-mode guard — any external URL
              // renders as an inert span, so embedded notes can't smuggle
              // off-origin navigation past the markdown layer.
              a({ href, children, ...rest }) {
                if (isExternalUrl(href)) {
                  return (
                    <span
                      className="text-obs-accent/70 underline decoration-dotted cursor-default"
                      title="External link disabled in this app"
                    >
                      {children}
                    </span>
                  );
                }
                return (
                  <a href={href} {...rest}>
                    {children}
                  </a>
                );
              },
            }}
          >
            {stripFrontmatter(data?.content ?? "")}
          </ReactMarkdown>
        </article>
      )}
    </figure>
  );
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

// Fetches the .base file's content and hands it to BasesView, which parses
// the YAML and runs the query against the backend.
function BaseEmbed({ target, alias }: { target: VaultItem; alias: string | null }) {
  const { data, isLoading } = useSWR<ItemDetail>(
    `/api/vault/items/${target.id}`,
    fetcher,
  );

  if (isLoading) {
    return (
      <div className="my-3 text-[13px] text-[color:var(--obs-text-faint,#888)]">
        Loading {target.name}…
      </div>
    );
  }
  if (!data?.content) return null;
  return (
    <BasesView
      source={data.content}
      title={alias ?? target.name}
      itemId={target.id}
      expectedUpdatedAt={data.updated_at ?? null}
    />
  );
}
