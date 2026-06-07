/**
 * Keyboard handlers that turn a plain <textarea> into something that behaves
 * closer to Obsidian's source-mode editor:
 *
 *   - Auto-pair brackets (() [] {} "" '' ``) with overtype + selection-wrap
 *   - Wrap selection in markdown emphasis chars (* _ ~ =) when selection mode
 *     auto-pairing is on
 *   - Tab / Shift+Tab indent + outdent (tabs vs spaces, configurable width)
 *   - Smart lists: pressing Enter inside a list item continues the list;
 *     pressing Enter on an empty list marker exits the list
 *
 * All of these mutate the textarea's value via the React `onChange` you pass
 * in (so the controlled-input contract is preserved) and re-set the caret in
 * a microtask after React has reconciled the new value.
 */

export interface EditorKeyHandlerSettings {
  autoPairBrackets: boolean;
  autoPairMarkdown: boolean;
  smartLists: boolean;
  indentUsingTabs: boolean;
  indentVisualWidth: number;
}

const BRACKET_PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "`": "`",
};

const MD_WRAP_CHARS = new Set(["*", "_", "~", "="]);

const replaceRange = (
  el: HTMLTextAreaElement,
  onChange: (next: string) => void,
  rangeStart: number,
  rangeEnd: number,
  insert: string,
  caret: number,
): void => {
  const next = el.value.slice(0, rangeStart) + insert + el.value.slice(rangeEnd);
  onChange(next);
  // After React reconciles the new value, restore caret.
  queueMicrotask(() => {
    el.setSelectionRange(caret, caret);
  });
};

const wrapSelection = (
  el: HTMLTextAreaElement,
  onChange: (next: string) => void,
  open: string,
  close: string,
): void => {
  const start = el.selectionStart;
  const end = el.selectionEnd;
  const selected = el.value.slice(start, end);
  const next =
    el.value.slice(0, start) + open + selected + close + el.value.slice(end);
  onChange(next);
  queueMicrotask(() => {
    el.setSelectionRange(start + open.length, end + open.length);
  });
};

const tryAutoPair = (
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  el: HTMLTextAreaElement,
  onChange: (next: string) => void,
  s: EditorKeyHandlerSettings,
): boolean => {
  const key = e.key;
  const hasSelection = el.selectionStart !== el.selectionEnd;

  // Markdown wrap: only wraps when there's a selection. Avoids interfering
  // with `*` / `_` / `~` / `=` at the start of a list item or math block.
  if (s.autoPairMarkdown && hasSelection && MD_WRAP_CHARS.has(key)) {
    e.preventDefault();
    wrapSelection(el, onChange, key, key);
    return true;
  }

  if (!s.autoPairBrackets) return false;
  const close = BRACKET_PAIRS[key];
  if (!close) return false;

  if (hasSelection) {
    e.preventDefault();
    wrapSelection(el, onChange, key, close);
    return true;
  }

  // Overtype: if the char to the right is already the closing pair, just
  // move the caret past it instead of inserting a duplicate.
  if (el.value[el.selectionStart] === key && key === close) {
    e.preventDefault();
    const caret = el.selectionStart + 1;
    queueMicrotask(() => el.setSelectionRange(caret, caret));
    return true;
  }

  // Plain insertion: insert pair, drop caret between.
  e.preventDefault();
  const pos = el.selectionStart;
  replaceRange(el, onChange, pos, pos, key + close, pos + 1);
  return true;
};

// True when the line at `lineStart` looks like a list item — bullet,
// numbered, task, or any nested variant. Used by handleTab so pressing Tab
// inside a list line indents the WHOLE line (nesting) rather than inserting
// spaces at the caret. Matches the markdown nesting convention every
// markdown parser (including markdown-it / tiptap-markdown) honors.
const LIST_LINE_RE = /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+(?:\[[ xX]\]\s+)?)/;

const handleTab = (
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  el: HTMLTextAreaElement,
  onChange: (next: string) => void,
  s: EditorKeyHandlerSettings,
): void => {
  e.preventDefault();
  const indent = s.indentUsingTabs ? "\t" : " ".repeat(s.indentVisualWidth);

  const start = el.selectionStart;
  const lineStart = el.value.lastIndexOf("\n", start - 1) + 1;
  const lineEndRaw = el.value.indexOf("\n", start);
  const lineEnd = lineEndRaw === -1 ? el.value.length : lineEndRaw;
  const line = el.value.slice(lineStart, lineEnd);
  const isListLine = LIST_LINE_RE.test(line);

  if (e.shiftKey) {
    // Outdent. On a list-item line, strip one indent unit from the
    // line's leading whitespace so the bullet/number/checkbox itself
    // moves left. Off a list line, fall back to the previous "only if
    // the line already starts with our indent unit" behavior.
    if (isListLine) {
      // Find what leading whitespace can actually be stripped — accept
      // either our exact indent unit (tab vs N spaces) or, for spaces,
      // up to `indentVisualWidth` spaces so partial indents still
      // outdent in one keystroke instead of jamming.
      let stripLen = 0;
      if (s.indentUsingTabs && line.startsWith("\t")) {
        stripLen = 1;
      } else if (!s.indentUsingTabs) {
        // Strip up to N spaces from the start, where N = indentVisualWidth.
        const max = s.indentVisualWidth;
        for (let i = 0; i < max && i < line.length; i++) {
          if (line[i] !== " ") break;
          stripLen++;
        }
      }
      if (stripLen === 0) return;
      const nextCaret = Math.max(lineStart, start - stripLen);
      replaceRange(
        el,
        onChange,
        lineStart,
        lineStart + stripLen,
        "",
        nextCaret,
      );
      return;
    }
    const head = el.value.slice(lineStart, lineStart + indent.length);
    if (head !== indent) return;
    replaceRange(
      el,
      onChange,
      lineStart,
      lineStart + indent.length,
      "",
      Math.max(lineStart, start - indent.length),
    );
    return;
  }

  // Forward Tab inside a list-item line → indent the WHOLE line so the
  // marker (and any trailing checkbox) nests one level deeper. Caret
  // tracks the inserted indent so the user can keep typing without
  // re-positioning.
  if (isListLine) {
    const nextCaret = start + indent.length;
    replaceRange(el, onChange, lineStart, lineStart, indent, nextCaret);
    return;
  }

  // Off a list line → keep the historical behavior: insert at the caret.
  const pos = el.selectionStart;
  replaceRange(el, onChange, pos, el.selectionEnd, indent, pos + indent.length);
};

/**
 * If the current line is a list item, replicate the marker on the next line.
 * If the marker has nothing after it ("- " on an otherwise empty line),
 * clear the marker — the user is signaling they want to exit the list.
 * Returns whether the event was handled.
 */
const handleEnterSmartList = (
  e: React.KeyboardEvent<HTMLTextAreaElement>,
  el: HTMLTextAreaElement,
  onChange: (next: string) => void,
): boolean => {
  const start = el.selectionStart;
  // Only handle the simple case: caret at end of selection-less position.
  if (start !== el.selectionEnd) return false;

  const lineStart = el.value.lastIndexOf("\n", start - 1) + 1;
  const lineEndRaw = el.value.indexOf("\n", start);
  const lineEnd = lineEndRaw === -1 ? el.value.length : lineEndRaw;
  const line = el.value.slice(lineStart, lineEnd);

  // [- * +] or [ ] / [x] checklists or numbered "1." markers.
  const bullet = line.match(/^(\s*)([-*+]|\[[ xX]\])\s/);
  const numbered = line.match(/^(\s*)(\d+)\.\s/);

  if (bullet) {
    const indent = bullet[1];
    const marker = bullet[2];
    const headerLen = indent.length + marker.length + 1;
    const rest = line.slice(headerLen);
    if (rest.trim() === "") {
      // Empty bullet → clear marker (exit list).
      e.preventDefault();
      replaceRange(el, onChange, lineStart, lineEnd, indent, lineStart + indent.length);
      return true;
    }
    e.preventDefault();
    // Use "- " for checklists too (Obsidian's behavior is to drop the [ ]
    // when continuing, so the user can manually re-add).
    const continueMarker = marker.startsWith("[") ? "-" : marker;
    const insert = `\n${indent}${continueMarker} `;
    replaceRange(el, onChange, start, start, insert, start + insert.length);
    return true;
  }

  if (numbered) {
    const indent = numbered[1];
    const num = numbered[2];
    const headerLen = indent.length + num.length + 2;
    const rest = line.slice(headerLen);
    // Numbered+task variant: line is `N. [ ] body` or `N. [x] body`.
    // Capture the marker so we can either carry it to the next row, or
    // strip it (and keep the number) when the body is empty.
    const taskMatch = rest.match(/^(\[[ xX]\])\s(.*)$/);
    if (taskMatch) {
      const taskBody = taskMatch[2];
      if (taskBody.trim() === "") {
        // `8. [ ] ` (no real content) → strip the checkbox marker but
        // KEEP the numbered prefix. Matches Live mode's
        // NumberedTaskListContinue "exit task chain on empty marker" rule.
        e.preventDefault();
        const replacement = `${indent}${num}. `;
        replaceRange(
          el,
          onChange,
          lineStart,
          lineEnd,
          replacement,
          lineStart + replacement.length,
        );
        return true;
      }
      // `8. [ ] foo` → next row is `9. [ ] ` so the checkbox carries.
      e.preventDefault();
      const nextNum = Number(num) + 1;
      const insert = `\n${indent}${nextNum}. [ ] `;
      replaceRange(el, onChange, start, start, insert, start + insert.length);
      return true;
    }
    if (rest.trim() === "") {
      e.preventDefault();
      replaceRange(el, onChange, lineStart, lineEnd, indent, lineStart + indent.length);
      return true;
    }
    e.preventDefault();
    const nextNum = Number(num) + 1;
    const insert = `\n${indent}${nextNum}. `;
    replaceRange(el, onChange, start, start, insert, start + insert.length);
    return true;
  }

  return false;
};

/**
 * Bind the right handlers to a textarea's onKeyDown. Returns the handler
 * itself; pass it into the textarea's `onKeyDown` prop.
 */
export function makeKeyHandler(
  settings: EditorKeyHandlerSettings,
  onChange: (next: string) => void,
): (e: React.KeyboardEvent<HTMLTextAreaElement>) => void {
  return (e) => {
    const el = e.currentTarget;
    if (e.key === "Tab") {
      handleTab(e, el, onChange, settings);
      return;
    }
    if (e.key === "Enter" && settings.smartLists) {
      if (handleEnterSmartList(e, el, onChange)) return;
    }
    tryAutoPair(e, el, onChange, settings);
  };
}
