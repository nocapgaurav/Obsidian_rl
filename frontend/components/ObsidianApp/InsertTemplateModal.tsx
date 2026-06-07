"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { parseFrontmatter } from "@/lib/frontmatter";
import { dispatchNotice } from "@/lib/notice";

import type { VaultItem } from "./types";

type Props = {
  open: boolean;
  /** Vault-relative path to the configured templates folder. Empty string
   *  surfaces the "no folder configured" empty state. */
  folder: string;
  onClose: () => void;
  /** Fired with the raw template content (no token substitution applied —
   *  the caller substitutes so it can mix in the current note's title). */
  onPick: (content: string) => void;
};

interface VaultItemDetail extends VaultItem {
  content: string | null;
}

/**
 * Template picker — keyboard-driven list of markdown files inside the
 * configured Templates folder. Mirrors the CommandPaletteModal layout so
 * the two feel like siblings (same chrome, same shortcuts row).
 *
 * The modal fetches the template's full content on pick (the items list
 * endpoint only carries metadata) and hands the raw text to `onPick`.
 */
export function InsertTemplateModal({ open, folder, onClose, onPick }: Props) {
  const { data: allItems } = useSWR<VaultItem[]>(
    open ? "/api/vault/items" : null,
    fetcher,
    { revalidateOnFocus: false },
  );

  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // Reset transient state every time the modal opens — otherwise the previous
  // session's query and highlight bleed into the new one.
  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlight(0);
      setSubmitting(false);
    }
  }, [open]);

  // Two short-circuit failure modes that mirror Obsidian: surface a top-right
  // toast and skip opening the picker entirely.
  //   • "" (nothing configured)          → "No template folder configured."
  //   • configured path not in the vault → `Folder "X" not found.`
  // `folderError` is null while items are still loading so we don't fire
  // prematurely.
  const folderRoot = folder.replace(/^\/+|\/+$/g, "");
  const folderError = useMemo<string | null | undefined>(() => {
    if (!folderRoot) return "No template folder configured.";
    if (!allItems) return undefined; // still loading
    const exists = allItems.some(
      (it) => it.kind === "folder" && it.path === folderRoot,
    );
    return exists ? null : `Folder “${folderRoot}” not found.`;
  }, [allItems, folderRoot]);

  const noticeFiredRef = useRef(false);
  useEffect(() => {
    if (!open) {
      noticeFiredRef.current = false;
      return;
    }
    if (folderError && !noticeFiredRef.current) {
      noticeFiredRef.current = true;
      dispatchNotice(`Failed to list templates. ${folderError}`);
      onClose();
    }
  }, [open, folderError, onClose]);

  // Templates list: markdown AND .base files whose path lives inside the
  // configured folder (or any nested subfolder under it). Sorted by name
  // for a stable list order. Folder is compared after trimming `/` to
  // tolerate trailing slashes the user might type into Settings.
  //
  // `.base` templates carry a Bases query YAML. When picked, the YAML is
  // wrapped in a ```base``` fenced code block at the cursor so the
  // reading-view + live-preview renderers can mount a live BasesView
  // instance (see `pre`/`code` overrides in EditorPane).
  const templates = useMemo(() => {
    if (!allItems) return [];
    const root = folder.replace(/\/+$/g, "").replace(/^\/+/g, "");
    if (!root) return [];
    const prefix = root + "/";
    return allItems
      .filter((it) => it.kind === "markdown" || it.kind === "base")
      .filter(
        (it) => it.parent_path === root || it.parent_path.startsWith(prefix),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allItems, folder]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) || t.path.toLowerCase().includes(q),
    );
  }, [templates, query]);

  // Reset highlight when the filter result changes so we don't end up
  // pointing past the end of the new list.
  useEffect(() => {
    setHighlight(0);
  }, [query]);

  // Keep the highlighted row visible inside the scroll container.
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-idx="${highlight}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [highlight, open]);

  const commit = async (item: VaultItem) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      // Pull the latest content from the server rather than caching it
      // optimistically — templates can be edited like any other note and the
      // user expects the freshest version on each insertion.
      const detail = await fetcher<VaultItemDetail>(
        `/api/vault/items/${item.id}`,
      );
      const raw = detail.content ?? "";
      // `.base` files are pure YAML configs (filters / properties / views).
      // Wrap them in a fenced code block tagged `base` so the markdown
      // renderer can swap that fence for a live BasesView.
      //
      // `.md` templates: strip the frontmatter before insert. The template
      // file's frontmatter is meant to define the SHAPE of the new note,
      // not be inserted as visible body text. Without this, a template
      // like `Genre Template.md` whose content is `---\ntags:\n  -
      // genres\n---\n![[Genre.base]]` ends up rendering the `---` lines
      // as horizontal rules and `tags:` as plain text alongside the
      // embed. Stripping leaves just the body (`![[Genre.base]]`) which
      // is what the user actually wants to insert. (Real Obsidian merges
      // the frontmatter into the parent note's frontmatter — we can add
      // that later if needed.)
      //
      // Double-newline padding around the fence/body so the markdown
      // parser sees it as a standalone block. Without the blank lines, a
      // fence can fuse with neighboring text into a paragraph in some
      // edge cases.
      let payload: string;
      if (item.kind === "base") {
        payload = `\n\n\`\`\`base\n${raw.replace(/\n+$/, "")}\n\`\`\`\n\n`;
      } else {
        const { body } = parseFrontmatter(raw);
        const trimmed = body.replace(/^\n+/, "").replace(/\n+$/, "");
        payload = trimmed ? `\n\n${trimmed}\n\n` : "";
      }
      if (payload) onPick(payload);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;
  // Suppress the empty-picker frame while the folder-error effect is racing
  // to close us (`undefined` = items still loading; null = no error).
  if (folderError) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = filtered[highlight];
      if (hit) void commit(hit);
    }
  };

  // No-folder + folder-not-found cases short-circuit above via the toast, so
  // the only empty states left are "folder exists but is empty" and "filter
  // matched nothing".
  const emptyMessage =
    templates.length === 0
      ? `No templates found in "${folder}".`
      : "No matching templates.";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="absolute left-1/2 -translate-x-1/2 top-12 w-[560px] max-w-[92vw] bg-obs-bgAlt rounded-lg border border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center px-4 py-3 border-b border-white/[0.06] gap-2">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Choose a template..."
            aria-label="Choose a template"
            className="flex-1 bg-transparent outline-none text-[14px] text-obs-textNormal placeholder:text-obs-textFaint"
            disabled={submitting}
          />
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-5 h-5 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067]"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </div>
        <div ref={listRef} className="max-h-[420px] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-2 text-[13px] text-obs-textFaint italic">
              {emptyMessage}
            </div>
          ) : (
            filtered.map((t, idx) => (
              <button
                key={t.id}
                data-idx={idx}
                onMouseEnter={() => setHighlight(idx)}
                onClick={() => void commit(t)}
                disabled={submitting}
                className={`w-full flex items-center justify-between gap-2 px-4 py-1.5 text-left text-[13px] disabled:opacity-50 ${
                  idx === highlight
                    ? "bg-white/[0.067] text-obs-textNormal"
                    : "text-obs-textMuted"
                }`}
              >
                <span className="truncate">{t.name}</span>
                <span className="shrink-0 text-[11px] text-obs-textFaint">
                  {t.path}
                </span>
              </button>
            ))
          )}
        </div>
        <div className="border-t border-white/[0.06] px-4 py-2 text-[11px] text-obs-textFaint flex gap-4 flex-wrap justify-center">
          <span>
            <Kbd>↑↓</Kbd> to navigate
          </span>
          <span>
            <Kbd>↵</Kbd> to insert
          </span>
          <span>
            <Kbd>esc</Kbd> to dismiss
          </span>
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-obs-textNormal bg-white/[0.06] rounded px-1 py-0.5 mr-0.5">
      {children}
    </span>
  );
}
