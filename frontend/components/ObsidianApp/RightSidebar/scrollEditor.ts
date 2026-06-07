// Editor scrolling helpers used by the right sidebar.
//
// All implementations resolve the active editor via the DOM (it carries
// `data-obs-editor="true"`) so the right sidebar stays self-contained — no
// editor ref needs to be plumbed through ObsidianApp. When the workspace is
// split, the LAST .ProseMirror in document order is the focused leaf
// (matches Obsidian's "most-recently-active pane" heuristic).

// Strip Obsidian/Markdown syntax from a snippet so we end up with plain text
// that will actually appear in the rendered editor DOM.
function stripMarkdown(s: string): string {
  return s
    .replace(/^…+/, "")
    .replace(/…+$/, "")
    // ![[embed]] embeds — keep the inner name.
    .replace(/!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, "$1")
    // [[Note|Alias]] -> Alias  (rendered DOM shows the alias).
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    // [[Note]] -> Note
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    // [text](url) -> text
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Heading prefix, list markers
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/^\s*\d+\.\s+/, "")
    // Inline formatting
    .replace(/`+([^`]+)`+/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function findVisibleEditor(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  // The same `data-obs-editor` marker is used by all three editor surfaces:
  // Live mode (.ProseMirror contentEditable), Reading mode (<article>), and
  // Source mode (<textarea>). For heading lookups we want a surface that can
  // host rendered <h1>-<h6> children — that's everything except the textarea.
  const editors = document.querySelectorAll<HTMLElement>(
    '[data-obs-editor="true"]:not([hidden]):not(textarea)',
  );
  return editors[editors.length - 1] ?? null;
}

// Find the visible source-mode textarea (the editor swaps the .ProseMirror div
// for a <textarea> when editingMode === "source"). Returns the most-recently
// active one in document order, mirroring findVisibleEditor's heuristic.
function findVisibleSourceTextarea(): HTMLTextAreaElement | null {
  if (typeof document === "undefined") return null;
  const els = document.querySelectorAll<HTMLTextAreaElement>(
    'textarea[data-obs-editor]:not([hidden])',
  );
  return els[els.length - 1] ?? null;
}

// Persistent post-Outline-click highlight on the target heading. Stays until
// the next mousedown anywhere — matches real Obsidian behaviour where the
// highlight tells you where the click landed and only clears when the user
// moves on. Singleton: only one heading is highlighted at a time.
//
// Inline styles are used instead of a CSS class for two reasons:
//   - Specificity 1000 — beats any prose / Typography / theme rule that
//     might inadvertently set background-color on headings.
//   - `display: block` + `width: 100%` paint the highlight across the full
//     editor column (matching Obsidian's `mod-flash` look) instead of just
//     the heading's text content box.
let flashedEl: HTMLElement | null = null;
let removeFlashListener: (() => void) | null = null;

function clearFlash(): void {
  if (flashedEl) {
    flashedEl.style.backgroundColor = "";
    flashedEl.style.borderRadius = "";
    flashedEl.style.display = "";
    flashedEl.style.width = "";
    flashedEl = null;
  }
  if (removeFlashListener) {
    removeFlashListener();
    removeFlashListener = null;
  }
}

function flashHeading(el: HTMLElement): void {
  // Drop any prior highlight before applying a new one.
  clearFlash();
  el.style.backgroundColor = "rgba(255, 208, 0, 0.35)";
  el.style.borderRadius = "3px";
  el.style.display = "block";
  el.style.width = "100%";
  flashedEl = el;
  // Defer listener install one task so we don't catch the wake of the
  // originating gesture (scrollbar mousedowns triggered by scrollIntoView,
  // trackpad force-clicks, etc.). The originating click has fully
  // propagated by the next macrotask.
  const timer = window.setTimeout(() => {
    const handler = () => clearFlash();
    document.addEventListener("mousedown", handler, { capture: true });
    removeFlashListener = () =>
      document.removeEventListener("mousedown", handler, { capture: true });
  }, 0);
  // Until the timer fires, removeFlashListener clears it so a rapid
  // second click can preempt the deferred install.
  removeFlashListener = () => window.clearTimeout(timer);
}

export function scrollEditorToHeadingIndex(index: number, line?: number): void {
  // Live/Reading mode: scroll the rendered heading element directly.
  const target = findVisibleEditor();
  if (target) {
    const headings = target.querySelectorAll<HTMLElement>(
      "h1, h2, h3, h4, h5, h6",
    );
    const el = headings[index];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      flashHeading(el);
      return;
    }
  }

  // Source mode: locate the textarea, place the caret on the heading line,
  // and scroll the textarea so that line is near the top. We need the source
  // line number for this — the heading-index alone can't be mapped to a
  // textarea offset without re-parsing.
  if (line == null) return;
  const ta = findVisibleSourceTextarea();
  if (!ta) return;
  const value = ta.value;
  // Compute the char offset for the start of the requested line.
  let offset = 0;
  let lineCount = 0;
  for (let i = 0; i < value.length && lineCount < line; i++) {
    if (value.charCodeAt(i) === 10 /* \n */) {
      lineCount += 1;
      offset = i + 1;
    }
  }
  ta.focus();
  ta.setSelectionRange(offset, offset);
  // Approximate scrollTop by line-height when available. Falls back to 1.5em.
  const cs = window.getComputedStyle(ta);
  const lh = parseFloat(cs.lineHeight);
  const lineHeight =
    Number.isFinite(lh) && lh > 0 ? lh : parseFloat(cs.fontSize || "16") * 1.5;
  // Subtract a small top margin so the heading isn't flush against the edge.
  ta.scrollTop = Math.max(0, line * lineHeight - 40);
}

// Briefly highlight the element so the user can see *where* the click landed.
function flashElement(el: HTMLElement): void {
  const PROP = "boxShadow";
  const prev = el.style.boxShadow;
  el.style.transition = "box-shadow 0.3s ease-out";
  el.style[PROP] = "inset 0 0 0 2px var(--obs-accent, rgba(125, 169, 232, 0.7))";
  window.setTimeout(() => {
    el.style[PROP] = prev;
  }, 1200);
}

// Searches the visible editor for the mention's snippet text and scrolls the
// matching text node's parent into view. Uses a small `delayMs` so the new
// file's editor has time to mount before we query the DOM.
//
// Robustness:
// - Strips markdown so the search needle matches the rendered DOM.
// - Tries successively shorter prefixes (50 → 30 → 20 → 10 chars) before
//   giving up. Short notes / repeated words land on the first hit; longer
//   needles are more specific and reduce mismatches.
// - When no match is found, scrolls to top so the user at least sees the
//   file rather than landing on whatever the editor was last showing.
export function scrollEditorToMention(snippet: string, delayMs = 300): void {
  const clean = stripMarkdown(snippet);
  if (!clean) return;

  window.setTimeout(() => {
    const editor = findVisibleEditor();
    if (!editor) return;

    const sizes = [50, 30, 20, 10];
    for (const size of sizes) {
      const needle = clean.slice(0, size);
      if (needle.length < 4) break;

      const walker = document.createTreeWalker(
        editor,
        NodeFilter.SHOW_TEXT,
        null,
      );
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const text = node.textContent ?? "";
        if (text.includes(needle)) {
          const el = node.parentElement;
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            flashElement(el);
          }
          return;
        }
      }
    }
    // Fallback: scroll editor container to top.
    editor.scrollIntoView({ behavior: "smooth", block: "start" });
  }, delayMs);
}
