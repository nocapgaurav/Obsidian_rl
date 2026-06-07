"use client";

import { useCallback, useState } from "react";
import { mutationFetcher } from "@/lib/fetcher";
import { CanvasConvertToFileDialog } from "./CanvasConvertToFileDialog";
import type { CanvasDoc, CanvasNode } from "./types";

type Args = {
  doc: CanvasDoc;
  updateNode: (id: string, patch: Partial<CanvasNode>) => void;
};

// Owns the "Convert to file..." flow on text canvas nodes: state for the
// dialog target, the open-dialog action wired into the text-node context
// menu, and the dialog element itself. Extracted from CanvasView to keep
// that file under the 800-line ceiling — the parent only needs to consume
// `{ startConvertToFile, dialog }` to wire it up.
export function useConvertToFile({ doc, updateNode }: Args) {
  // Snapshot of the text node we're converting. Holding the text here (vs
  // re-deriving it from doc by id) decouples the dialog flow from any
  // background edits to the document while it's open.
  const [target, setTarget] = useState<{ nodeId: string; text: string } | null>(
    null,
  );

  const startConvertToFile = useCallback(
    (id: string) => {
      const n = doc.nodes.find((x) => x.id === id);
      if (n && n.type === "text") {
        setTarget({ nodeId: id, text: n.text });
      }
    },
    [doc.nodes],
  );

  const close = useCallback(() => setTarget(null), []);

  const dialog = (
    <CanvasConvertToFileDialog
      open={target !== null}
      initialName="Untitled"
      onClose={close}
      onSubmit={async (name) => {
        if (!target) return;
        // Create a new markdown vault file seeded with the text node's
        // current content, then mutate the canvas node from text → file
        // pointing at the new path.
        const created = await mutationFetcher<{ path: string }>(
          "/api/vault/items",
          {
            arg: {
              kind: "markdown",
              name,
              parent_path: "",
              content: target.text,
            },
          },
        );
        updateNode(target.nodeId, {
          type: "file",
          file: created.path,
        } as Partial<CanvasNode>);
        setTarget(null);
      }}
    />
  );

  return { startConvertToFile, dialog };
}
