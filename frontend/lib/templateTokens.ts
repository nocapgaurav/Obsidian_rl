import { formatMoment } from "./momentFormat";

/**
 * Substitute Obsidian-style template tokens in a string.
 *
 * Tokens supported (mirrors the Templates plugin):
 *   - `{{date}}`         → `now` formatted with `dateFormat`
 *   - `{{date:PATTERN}}` → `now` formatted with the inline `PATTERN`
 *   - `{{time}}`         → `now` formatted with `timeFormat`
 *   - `{{time:PATTERN}}` → `now` formatted with the inline `PATTERN`
 *   - `{{title}}`        → current note title (file name without extension)
 *
 * Unknown tokens (`{{foo}}`) are left as-is — Obsidian's behavior, and it
 * means future tokens can be added without retroactively munging existing
 * template files.
 */
export interface TemplateTokenContext {
  /** Date applied to `{{date}}` / `{{time}}`. Defaults to `new Date()`. */
  now?: Date;
  /** Default format for `{{date}}` (no inline override). */
  dateFormat: string;
  /** Default format for `{{time}}` (no inline override). */
  timeFormat: string;
  /** Current note title — substituted for `{{title}}`. Empty string is a
   *  valid value (e.g. an untitled new note); we still substitute. */
  title: string;
}

// One regex captures all four token variants. The colon-and-pattern group
// is optional so `{{date}}` and `{{date:FMT}}` both match. Patterns are
// constrained to characters that appear in moment-style format strings so
// `}}` inside the pattern can't escape and break parsing.
const TOKEN_RE = /\{\{(date|time|title)(?::([^}]*))?\}\}/g;

export function applyTemplateTokens(
  content: string,
  ctx: TemplateTokenContext,
): string {
  const now = ctx.now ?? new Date();
  return content.replace(TOKEN_RE, (_match, kind: string, pattern?: string) => {
    if (kind === "title") return ctx.title;
    const fmt = pattern ?? (kind === "date" ? ctx.dateFormat : ctx.timeFormat);
    return formatMoment(now, fmt);
  });
}
