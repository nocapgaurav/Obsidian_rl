"use client";

import { useCallback } from "react";
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";

import { BasesView } from "./BasesView";

/**
 * NodeView for `code_block` nodes in the Live Preview editor.
 *
 * Behavior:
 *   - `language === "base"` → renders a live `<BasesView>` from the block's
 *     YAML text content. The wrapper is `contentEditable=false` so the
 *     rendered table isn't part of the cursor flow. Toolbar mutations
 *     (Filter / Sort / Properties / etc.) route through
 *     `/api/bases/transform` — the returned YAML is written back into the
 *     code_block via a ProseMirror replace, so the inline base block stays
 *     in sync with what the user sees. Multiple `base` fences render
 *     independently.
 *   - any other language → standard `<pre><code>` with `<NodeViewContent>`
 *     so tiptap-markdown can round-trip the fence on save.
 *
 * Why a NodeView and not a custom node: ProseMirror's document tree still
 * stores the YAML as text inside a `code_block` node with attrs.language =
 * "base", so tiptap-markdown's serializer round-trips it back to a
 * ```base``` fence on save. The NodeView is just the visual layer.
 */
export function BaseBlockNodeView(props: ReactNodeViewProps) {
  const { node, editor, getPos } = props;
  const language = (node.attrs as { language?: string | null }).language ?? "";

  // Replace the code_block's text content with `next`. We rebuild the node
  // (rather than splicing the inner text range) so the schema's invariants
  // around code-block contents are guaranteed; tiptap-markdown then
  // round-trips the new YAML back to a ```base fence on save.
  const updateContent = useCallback(
    (next: string) => {
      const pos = typeof getPos === "function" ? getPos() : null;
      if (typeof pos !== "number") return;
      editor
        .chain()
        .command(({ tr }) => {
          const target = tr.doc.nodeAt(pos);
          if (!target) return false;
          const text = next ? editor.schema.text(next) : null;
          tr.replaceWith(
            pos + 1,
            pos + target.nodeSize - 1,
            text ? [text] : [],
          );
          return true;
        })
        .run();
    },
    [editor, getPos],
  );

  if (language === "base") {
    return (
      <NodeViewWrapper className="my-4 not-prose" contentEditable={false}>
        <BasesView
          source={node.textContent.trim()}
          onSourceChange={updateContent}
        />
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper>
      <pre className="prose-code-block">
        <NodeViewContent<"code"> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}
