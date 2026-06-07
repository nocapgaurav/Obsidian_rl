// Markdown heading extractor that mirrors Obsidian's behaviour:
//   - ATX headings:    # H1 ... ###### H6  (with optional trailing #s)
//   - Setext headings: text line followed by ===  or  ---
//   - HTML headings:   <h1>...</h1> through <h6>...</h6>
// Skips hashes that live inside YAML frontmatter, fenced code blocks
// (``` or ~~~), indented code blocks (4-space / tab), and HTML comments.
//
// Returns headings in document order. `line` is the 0-indexed line of the
// heading text (for setext, the title line, not the underline). `index` is
// the position in the returned list — handy as a stable React key and for
// click/scroll handlers that count rendered h1-h6 elements.

export type Heading = {
  level: number;
  text: string;
  line: number;
  index: number;
};

const ATX_RE = /^(#{1,6})\s+(.+?)\s*$/;
const SETEXT_EQ_RE = /^=+\s*$/;
const SETEXT_DASH_RE = /^-+\s*$/;
const HTML_HEADING_RE = /^\s*<h([1-6])(?:\s[^>]*)?>(.*?)<\/h\1>\s*$/i;
const FENCE_RE = /^\s{0,3}(```|~~~)/;
const HTML_COMMENT_OPEN_RE = /<!--/;
// HTML5 also recognises `--!>` (in addition to `-->`) as a comment terminator
// — flagged by CodeQL's "Bad HTML filtering regexp" check. Matching both keeps
// us aligned with how a browser would parse the comment.
const HTML_COMMENT_CLOSE_RE = /--!?>/;

// A heading row may not be inside a list item or a blockquote — those would be
// quoted/nested headings, which Obsidian does not surface in the outline.
const LIST_OR_QUOTE_PREFIX_RE = /^\s*([-*+]|\d+[.)]|>)\s/;

// Strip the optional run of trailing `#` characters that CommonMark allows on
// ATX headings (e.g. `# Hello ##` → "Hello"). The closing run must be preceded
// by whitespace and may contain trailing whitespace.
function stripAtxClosing(text: string): string {
  return text.replace(/\s+#+\s*$/, "").trimEnd();
}

export function parseHeadings(content: string | null | undefined): Heading[] {
  if (!content) return [];
  const lines = content.split("\n");
  const out: Heading[] = [];

  let i = 0;
  let inFence = false;
  let inComment = false;
  let prevBlank = true; // start-of-file counts as a blank boundary for indented code

  // Skip YAML frontmatter when the file opens with --- on line 0.
  if (lines.length > 0 && lines[0].trim() === "---") {
    let j = 1;
    while (j < lines.length) {
      const t = lines[j].trim();
      if (t === "---" || t === "...") {
        i = j + 1;
        prevBlank = true;
        break;
      }
      j += 1;
    }
    // If no closing marker, treat the whole file as frontmatter (no headings).
    if (i === 0) return [];
  }

  while (i < lines.length) {
    const line = lines[i];

    // HTML comments span multiple lines; track them.
    if (inComment) {
      if (HTML_COMMENT_CLOSE_RE.test(line)) inComment = false;
      prevBlank = line.trim() === "";
      i += 1;
      continue;
    }
    if (HTML_COMMENT_OPEN_RE.test(line) && !HTML_COMMENT_CLOSE_RE.test(line)) {
      inComment = true;
      prevBlank = false;
      i += 1;
      continue;
    }

    // Fenced code blocks.
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      prevBlank = false;
      i += 1;
      continue;
    }
    if (inFence) {
      prevBlank = line.trim() === "";
      i += 1;
      continue;
    }

    // Indented code block: a line that starts with 4 spaces or a tab AND the
    // previous line was blank. CommonMark allows continuations until a non-
    // indented non-blank line.
    if (prevBlank && /^( {4,}|\t)/.test(line) && line.trim() !== "") {
      // Consume the whole indented block.
      while (i < lines.length && (/^( {4,}|\t)/.test(lines[i]) || lines[i].trim() === "")) {
        i += 1;
      }
      prevBlank = true;
      continue;
    }

    // Reject lines inside list items / blockquotes for heading detection.
    if (LIST_OR_QUOTE_PREFIX_RE.test(line)) {
      prevBlank = line.trim() === "";
      i += 1;
      continue;
    }

    // HTML heading on one line.
    const htmlMatch = HTML_HEADING_RE.exec(line);
    if (htmlMatch) {
      const level = Number(htmlMatch[1]);
      const text = htmlMatch[2].trim();
      if (text) {
        out.push({ level, text, line: i, index: out.length });
      }
      prevBlank = false;
      i += 1;
      continue;
    }

    // ATX heading.
    const atxMatch = ATX_RE.exec(line);
    if (atxMatch) {
      const level = atxMatch[1].length;
      const text = stripAtxClosing(atxMatch[2]);
      if (text) {
        out.push({ level, text, line: i, index: out.length });
      }
      prevBlank = false;
      i += 1;
      continue;
    }

    // Setext heading: current line is plain text and next line is === or ---.
    // The underline must not be confusable with a horizontal rule (--- with
    // length >= 3 alone on a line is a thematic break, but only when preceded
    // by a blank line; we keep the simpler rule: only treat it as setext if
    // the current line is non-empty non-list text).
    if (line.trim() !== "" && i + 1 < lines.length) {
      const next = lines[i + 1];
      if (SETEXT_EQ_RE.test(next)) {
        out.push({ level: 1, text: line.trim(), line: i, index: out.length });
        i += 2;
        prevBlank = false;
        continue;
      }
      if (SETEXT_DASH_RE.test(next) && next.trim().length >= 2) {
        // A single `-` would be ambiguous (could be a list bullet). Require >= 2
        // dashes so we don't mis-detect bullet rows. (Obsidian behaviour: setext
        // requires at least one `-`, but in practice this avoids false positives.)
        out.push({ level: 2, text: line.trim(), line: i, index: out.length });
        i += 2;
        prevBlank = false;
        continue;
      }
    }

    prevBlank = line.trim() === "";
    i += 1;
  }

  return out;
}
