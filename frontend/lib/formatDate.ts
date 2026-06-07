/**
 * Tiny moment-style date formatter used to render daily-note filenames
 * according to the user's chosen Date format pattern.
 *
 * Tokens: YYYY, MM, DD (zero-padded). Anything else is treated as a literal.
 * Order of replacement is fixed (longest token first) so nested patterns like
 * "YYYY/MM/YYYY-MM-DD" expand correctly.
 */
export function formatDate(date: Date, pattern: string): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return pattern.replace(/YYYY/g, yyyy).replace(/MM/g, mm).replace(/DD/g, dd);
}

/**
 * The five preset patterns Obsidian ships in the Date format dropdown.
 * Order matters — used to detect "Custom" when the stored value isn't one
 * of the presets.
 */
export const DATE_FORMAT_PRESETS = [
  "YYYY-MM-DD",
  "YYYY.MM.DD",
  "YYYY/MM/DD",
  "YYYY/MM/YYYY-MM-DD",
] as const;
export type DateFormatPreset = (typeof DATE_FORMAT_PRESETS)[number];

export function isPreset(value: string): value is DateFormatPreset {
  return (DATE_FORMAT_PRESETS as readonly string[]).includes(value);
}
