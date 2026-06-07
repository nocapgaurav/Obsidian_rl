// Typed model for parsed YAML frontmatter values.
//
// Mirrors Obsidian's seven property types so the Properties pane can render
// each value with the right control / styling.

export type PropertyType =
  | "text"
  | "list"
  | "number"
  | "checkbox"
  | "date"
  | "datetime"
  | "tags";

export interface Property {
  key: string;
  type: PropertyType;
  // Raw parsed value. `unknown` because YAML can return anything; consumers
  // narrow based on `type`.
  value: unknown;
}

// ISO-8601 date (YYYY-MM-DD) — no time component.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// ISO-8601 datetime — has a `T` separator.
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

// Obsidian builtins that ALWAYS render as multi-value chip lists, even
// when the user just added them and the value is still empty/null. Keeps
// the Properties pane in sync with AddPropertyRow's `BUILTIN_LIST_KEYS`.
const BUILTIN_LIST_KEYS = new Set<string>(["cssclasses", "cssclass", "aliases"]);

export function inferPropertyType(key: string, value: unknown): PropertyType {
  // Reserved keys that always render as tag chips, even if the underlying
  // value is a string instead of a list.
  const lower = key.toLowerCase();
  if (lower === "tags") return "tags";
  if (BUILTIN_LIST_KEYS.has(lower)) return "list";

  if (Array.isArray(value)) return "list";
  if (typeof value === "boolean") return "checkbox";
  if (typeof value === "number") return "number";
  if (value instanceof Date) return "datetime";
  if (typeof value === "string") {
    if (DATETIME_RE.test(value)) return "datetime";
    if (DATE_RE.test(value)) return "date";
  }
  return "text";
}
