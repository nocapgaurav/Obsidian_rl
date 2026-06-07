"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { TagNode } from "../types";

type Props = {
  node: TagNode;
  depth: number;
  // Click → search for the node's full path. Ctrl/Cmd+click → toggle that
  // token in the existing query.
  onPick: (fullPath: string, additive: boolean) => void;
  // Bumped by the parent each time "Expand all" or "Collapse all" runs so the
  // node remounts with the new initial state.
  openRev: number;
  defaultOpen: boolean;
};

export function TagTreeNode({
  node,
  depth,
  onPick,
  openRev,
  defaultOpen,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  // Reset to the new default whenever the parent flips Expand/Collapse all.
  useEffect(() => {
    setOpen(defaultOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRev]);

  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div
        style={{ paddingLeft: `${depth * 12 + 4}px` }}
        className="w-full flex items-stretch py-0.5 rounded hover:bg-white/[0.04] group"
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            aria-label={open ? "Collapse" : "Expand"}
            aria-expanded={open}
            className="w-4 h-4 self-center flex items-center justify-center text-obs-textFaint hover:text-obs-textNormal shrink-0"
          >
            {open ? (
              <ChevronDown className="w-3 h-3" strokeWidth={2} />
            ) : (
              <ChevronRight className="w-3 h-3" strokeWidth={2} />
            )}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <button
          type="button"
          onClick={(e) => onPick(node.full_path, e.metaKey || e.ctrlKey)}
          className="flex-1 min-w-0 flex items-center justify-between gap-1 text-left text-obs-accent pl-1 pr-1"
        >
          <span className="truncate">{node.name}</span>
          <span className="text-obs-textFaint text-[12px] shrink-0">
            {node.count}
          </span>
        </button>
      </div>
      {hasChildren && open ? (
        <div>
          {node.children.map((c) => (
            <TagTreeNode
              key={c.full_path}
              node={c}
              depth={depth + 1}
              onPick={onPick}
              openRev={openRev}
              defaultOpen={defaultOpen}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
