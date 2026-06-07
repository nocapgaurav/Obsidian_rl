"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Modal } from "./Modal";
import { Switch } from "./Switch";
import type { SearchResult } from "./types";

export type LinkStyle = "none" | "wikilink" | "markdown";
export type ListPrefix = "none" | "dash" | "asterisk" | "numbered";

type Props = {
  open: boolean;
  results: SearchResult[];
  onClose: () => void;
};

// Percent-encode the bits that Obsidian's "Copy markdown link" actually encodes
// (spaces are the only one users care about in practice; `#` and `?` also need
// escaping inside markdown URLs). Unicode passes through raw.
function encodeMarkdownPath(p: string): string {
  return p
    .replace(/ /g, "%20")
    .replace(/#/g, "%23")
    .replace(/\?/g, "%3F");
}

function stripMdExt(path: string): string {
  return path.replace(/\.md$/i, "");
}

function renderLink(
  name: string,
  pathNoExt: string,
  showPath: boolean,
  linkStyle: LinkStyle,
): string {
  switch (linkStyle) {
    case "none":
      return showPath ? pathNoExt : name;
    case "wikilink":
      // Drop the redundant alias for root-level files where the path stem
      // equals the basename — Obsidian collapses `[[Foo|Foo]]` to `[[Foo]]`.
      if (showPath && pathNoExt !== name) return `[[${pathNoExt}|${name}]]`;
      return `[[${name}]]`;
    case "markdown": {
      const target = showPath ? `${pathNoExt}.md` : `${name}.md`;
      return `[${name}](${encodeMarkdownPath(target)})`;
    }
  }
}

function listPrefixFor(prefix: ListPrefix, index: number): string {
  switch (prefix) {
    case "none":
      return "";
    case "dash":
      return "- ";
    case "asterisk":
      return "* ";
    case "numbered":
      return `${index + 1}. `;
  }
}

export function formatResults(
  rows: SearchResult[],
  opts: { showPath: boolean; linkStyle: LinkStyle; listPrefix: ListPrefix },
): string {
  return rows
    .map((r, i) => {
      const pathNoExt = stripMdExt(r.path);
      const body = renderLink(r.name, pathNoExt, opts.showPath, opts.linkStyle);
      return listPrefixFor(opts.listPrefix, i) + body;
    })
    .join("\n");
}

export function CopySearchResultsModal({ open, results, onClose }: Props) {
  const [showPath, setShowPath] = useState(false);
  const [linkStyle, setLinkStyle] = useState<LinkStyle>("none");
  const [listPrefix, setListPrefix] = useState<ListPrefix>("none");
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Reset to defaults every time the modal opens — Obsidian core doesn't
  // persist these settings either.
  useEffect(() => {
    if (open) {
      setShowPath(false);
      setLinkStyle("none");
      setListPrefix("none");
      setCopied(false);
    }
  }, [open]);

  const formatted = useMemo(
    () => formatResults(results, { showPath, linkStyle, listPrefix }),
    [results, showPath, linkStyle, listPrefix],
  );

  // Auto-select the preview whenever the content or options change so users
  // can Cmd/Ctrl+C immediately without clicking Copy results.
  useEffect(() => {
    if (!open) return;
    const ta = textareaRef.current;
    if (!ta) return;
    requestAnimationFrame(() => {
      ta.focus();
      ta.select();
    });
  }, [open, formatted]);

  const handleCopy = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(formatted);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Permission denied or no clipboard support — leave `copied` false so the
      // user notices the lack of confirmation and can manually copy from the
      // pre-selected textarea.
    }
  };

  return (
    <Modal
      open={open}
      title="Copy search results"
      onClose={onClose}
      width={680}
      footer={
        <div className="flex items-center justify-end gap-2">
          {copied ? (
            <span className="mr-auto flex items-center gap-1 text-[12.5px] text-obs-textMuted">
              <Check className="w-3.5 h-3.5 text-obs-accent" strokeWidth={2.5} />
              Copied to clipboard
            </span>
          ) : null}
          <button
            onClick={() => void handleCopy()}
            className="px-4 py-1.5 rounded text-[13px] font-medium text-white bg-obs-accent hover:opacity-90"
          >
            Copy results
          </button>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded text-[13px] text-obs-textNormal bg-white/[0.06] hover:bg-white/[0.1]"
          >
            Done
          </button>
        </div>
      }
    >
      <textarea
        ref={textareaRef}
        value={formatted}
        onChange={() => {
          /* Editable textbox is harmless — next option change regenerates. */
        }}
        spellCheck={false}
        className="w-full h-[260px] bg-obs-bg border border-white/[0.08] focus:border-obs-accent/60 rounded-md px-3 py-2.5 text-[13px] text-obs-textNormal outline-none font-mono leading-relaxed resize-none mb-1"
      />
      <div className="divide-y divide-white/[0.06]">
        <ModalRow
          label="Show path"
          hint="Display full path of the file rather than just the file name."
        >
          <div className="flex justify-end">
            <Switch
              checked={showPath}
              onChange={setShowPath}
              ariaLabel="Show path"
            />
          </div>
        </ModalRow>
        <ModalRow
          label="Link style"
          hint="Optionally turn each file result in to a link."
        >
          <StyledSelect
            value={linkStyle}
            onChange={(v) => setLinkStyle(v as LinkStyle)}
            options={[
              { value: "none", label: "None" },
              { value: "wikilink", label: "Wikilink" },
              { value: "markdown", label: "Markdown link" },
            ]}
          />
        </ModalRow>
        <ModalRow
          label="List prefix"
          hint="Optionally add a list item prefix to each file result."
        >
          <StyledSelect
            value={listPrefix}
            onChange={(v) => setListPrefix(v as ListPrefix)}
            options={[
              { value: "none", label: "None" },
              { value: "dash", label: "Dash (-)" },
              { value: "asterisk", label: "Asterisk (*)" },
              { value: "numbered", label: "Numbered" },
            ]}
          />
        </ModalRow>
      </div>
    </Modal>
  );
}

function ModalRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-6 py-4">
      <div>
        <div className="text-[14px] text-obs-textNormal">{label}</div>
        {hint ? (
          <div className="text-[12.5px] text-obs-textMuted mt-1">{hint}</div>
        ) : null}
      </div>
      <div>{children}</div>
    </div>
  );
}

function StyledSelect<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="relative w-[180px]">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full text-[13px] text-obs-textNormal bg-obs-bg border border-white/[0.08] hover:border-white/[0.12] focus:border-obs-accent/60 rounded-md px-3 py-2 outline-none appearance-none pr-8 cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronsUpDown
        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-obs-textFaint pointer-events-none"
        strokeWidth={2}
      />
    </div>
  );
}
