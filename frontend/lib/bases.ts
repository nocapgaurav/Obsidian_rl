// Parse Obsidian `.base` files into a normalized query the backend can run.
//
// Bases' real grammar is large (functions, formulas, `this` context,
// view-level filters, sort directions, column sizes). We support only what
// kepano's vault uses for top-level filters in v1:
//   - file.path.contains("X")
//   - file.name.contains("X")
//   - <key>.contains(link("X"))    → property_contains, value="[[X]]"
//   - <key>.contains("X")          → property_contains
//   - <key> == "X"                 → property_equals
//   - Leading `!` on any clause    → wrap in NotPredicate
//   - Top-level `filters.and: [...]` and `filters.or: [...]`
// View-level filters and unrecognized clauses are skipped with a warning.

import yaml from "js-yaml";

export type Predicate =
  | { kind: "and"; clauses: Predicate[] }
  | { kind: "or"; clauses: Predicate[] }
  | { kind: "not"; clause: Predicate }
  | { kind: "file_path_contains"; value: string }
  | { kind: "file_name_contains"; value: string }
  /** True when the file's CONTENT contains a wikilink or markdown-link to
   *  the named target (e.g. `[[Albums]]`, `[[Albums|alt]]`, or
   *  `[Albums](Albums.md)`). `target` is the bare file name without
   *  brackets — UI strips them on emit/parse so the value field can show
   *  the wikilink chip without leaking syntax into the predicate tree. */
  | { kind: "file_links_to"; target: string }
  | { kind: "property_equals"; key: string; value: string }
  | { kind: "property_contains"; key: string; value: string };

export interface SortEntry {
  /** Bare property key (no `note.` prefix) or `file.name` / `file.path`. */
  property: string;
  direction: "ASC" | "DESC";
}

/** Coarse type buckets used by the toolbar UI (icon + direction labels). */
export type BasePropertyType =
  | "text"
  | "number"
  | "date"
  | "datetime"
  | "list"
  | "checkbox";

/** Look at sample values for one property and pick the best-fit bucket.
 *  Returns "text" if every sample is null/undefined — safest default. */
export function inferPropertyType(samples: unknown[]): BasePropertyType {
  for (const s of samples) {
    if (s == null) continue;
    if (typeof s === "boolean") return "checkbox";
    if (typeof s === "number") return "number";
    if (Array.isArray(s)) return "list";
    if (typeof s === "string") {
      // Datetime first — `YYYY-MM-DDTHH:mm` (or with seconds / timezone) —
      // otherwise the date-only check below would shadow it.
      if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return "datetime";
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return "date";
      return "text";
    }
    return "text";
  }
  return "text";
}

export interface BaseView {
  name: string;
  // Columns to render. May include `file.name` (file column) or property keys.
  order: string[];
  type: "table" | "cards" | "list" | "map";
  /** Sort criteria applied client-side after the query. Empty list means
   *  the backend's row order (insertion / vault scan order) is used. */
  sort: SortEntry[];
  /** Cap on rendered rows. `null` / missing = show all. Applied client-side
   *  after filter + sort. */
  limit: number | null;
  /** Property key the table is visually grouped by (Obsidian's "Group by").
   *  `null` / missing = flat rendering. Bare key (no `note.` prefix) or
   *  `file.name` / `file.path`. */
  groupBy: string | null;
  /** Direction the GROUP LABELS are sorted in. `null` / missing = ASC.
   *  Only the group-LABEL order is affected; rows within each group still
   *  follow the view's `sort` spec. Real Obsidian doesn't surface this,
   *  so YAMLs imported from there will land with `null` and behave the
   *  same as before. */
  groupByDirection: "ASC" | "DESC" | null;
  /** Per-view filter (Obsidian's "This view" filter section). When set,
   *  this is AND-combined with the top-level `BaseConfig.filter` at query
   *  time. `null` / missing = no per-view filter. */
  filter: Predicate | null;
}

export interface BaseConfig {
  filter: Predicate | null;
  views: BaseView[];
  // Pretty names for columns (from top-level `properties.<key>.displayName`).
  // Keys may be `file.name`, `note.author`, or bare `author`.
  displayNames: Record<string, string>;
}

// Pulls out a single clause; returns null if we don't understand it (caller
// logs and skips). The substring of the `!` negation is handled separately.
//
// Property keys may appear with an optional `note.` prefix (kepano's vault
// uses this convention for top-level filters). The prefix is stripped here
// so the backend receives the bare key matching the item's frontmatter; on
// emit we write the bare form too.
function parseClause(raw: string): Predicate | null {
  const trimmed = raw.trim();

  // Negation: leading `!` wraps the inner clause.
  if (trimmed.startsWith("!")) {
    const inner = parseClause(trimmed.slice(1).trim());
    if (!inner) return null;
    return { kind: "not", clause: inner };
  }

  // file.path.contains("X") — strip leading slash to match our seed.
  let m = trimmed.match(/^file\.path\.contains\(["']([^"']+)["']\)$/);
  if (m) {
    const v = m[1].startsWith("/") ? m[1].slice(1) : m[1];
    return { kind: "file_path_contains", value: v };
  }

  // file.name.contains("X")
  m = trimmed.match(/^file\.name\.contains\(["']([^"']+)["']\)$/);
  if (m) return { kind: "file_name_contains", value: m[1] };

  // file.links_to([[X]]) — the file's content contains a link to X.
  // Tolerate plain-string form `file.links_to("X")` too in case the user
  // typed it raw without wikilink brackets.
  m = trimmed.match(/^file\.links_to\(\[\[([^\]]+)\]\]\)$/);
  if (m) return { kind: "file_links_to", target: m[1] };
  m = trimmed.match(/^file\.links_to\(["']([^"']+)["']\)$/);
  if (m) return { kind: "file_links_to", target: m[1] };

  // <key>.contains(link("X"))  →  property_contains, value="[[X]]"
  // Optional `note.` prefix is consumed so the backend sees the bare key.
  m = trimmed.match(
    /^(?:note\.)?([A-Za-z_][\w]*)\.contains\(link\(["']([^"']+)["']\)\)$/,
  );
  if (m) return { kind: "property_contains", key: m[1], value: `[[${m[2]}]]` };

  // <key>.contains("X")
  // Value is `*` (zero-or-more), not `+`, so the encoded shape of a
  // `has property X` filter — `X.contains("")` — round-trips back to
  // `property_contains(X, "")` instead of failing to parse and silently
  // dropping the row from the loaded predicate.
  m = trimmed.match(/^(?:note\.)?([A-Za-z_][\w]*)\.contains\(["']([^"']*)["']\)$/);
  if (m) return { kind: "property_contains", key: m[1], value: m[2] };

  // <key> == "X"  (also tolerates empty value for symmetry).
  m = trimmed.match(/^(?:note\.)?([A-Za-z_][\w]*)\s*==\s*["']([^"']*)["']$/);
  if (m) return { kind: "property_equals", key: m[1], value: m[2] };

  return null;
}

/**
 * Public parser for a single filter clause string. Wraps the internal
 * regex-based `parseClause` so consumers (e.g. the popover's raw-edit
 * toggle) can round-trip user-typed DSL back into a Predicate.
 *
 * Returns null on unrecognized input — the caller is expected to keep
 * the original text and not commit a structured predicate for that row.
 */
export function parseFilterClause(raw: string): Predicate | null {
  return parseClause(raw);
}

function parseClauseList(raw: unknown): Predicate[] {
  if (!Array.isArray(raw)) return [];
  const out: Predicate[] = [];
  for (const c of raw) {
    if (typeof c === "string") {
      const parsed = parseClause(c);
      if (parsed) {
        out.push(parsed);
      } else if (process.env.NODE_ENV !== "production") {
        console.warn("[bases] unsupported clause skipped:", c);
      }
      continue;
    }
    // Nested group: `{and: [...]}` or `{or: [...]}`. Recurse via
    // parseFilterBlock so any further nesting inside the group is parsed
    // the same way as the top-level filters block.
    if (c && typeof c === "object") {
      const nested = parseFilterBlock(c);
      if (nested) {
        out.push(nested);
      } else if (process.env.NODE_ENV !== "production") {
        console.warn("[bases] unsupported nested filter group skipped:", c);
      }
    }
  }
  return out;
}

function parseFilterBlock(block: unknown): Predicate | null {
  if (!block || typeof block !== "object") return null;
  const obj = block as Record<string, unknown>;
  if (Array.isArray(obj.and)) {
    const clauses = parseClauseList(obj.and);
    if (clauses.length === 0) return null;
    return { kind: "and", clauses };
  }
  if (Array.isArray(obj.or)) {
    const clauses = parseClauseList(obj.or);
    if (clauses.length === 0) return null;
    return { kind: "or", clauses };
  }
  if (Array.isArray(obj.not)) {
    // "None of the following are true" = NOT(OR(clauses)). The wire YAML
    // uses a top-level `not:` array; we expand to the predicate tree the
    // UI + backend already understand so the rest of the pipeline doesn't
    // need a third primitive.
    const clauses = parseClauseList(obj.not);
    if (clauses.length === 0) return null;
    return { kind: "not", clause: { kind: "or", clauses } };
  }
  return null;
}

// Single quote a value with backslash-escaping; double-quote when safer.
// Matches what the parser accepts (string between matching quotes).
function quoteValue(s: string): string {
  if (!s.includes('"')) return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

const WIKILINK_VALUE_RE = /^\[\[(.+)\]\]$/;

/**
 * Serialize a single Predicate back to its `.base` DSL string form. Exact
 * inverse of `parseClause`. `and` / `or` containers are not allowed here —
 * use `emitFilters` for the top-level conjunction.
 */
export function emitClause(p: Predicate): string {
  switch (p.kind) {
    case "not":
      return `!${emitClause(p.clause)}`;
    case "file_path_contains":
      return `file.path.contains(${quoteValue(p.value)})`;
    case "file_name_contains":
      return `file.name.contains(${quoteValue(p.value)})`;
    case "file_links_to":
      // Emit as `file.links_to([[Target]])` — the wikilink form is the
      // canonical way to reference vault items in `.base` YAML, matches
      // the on-disk shape kepano's bases use for similar cross-file refs.
      return `file.links_to([[${p.target}]])`;
    case "property_equals":
      return `${p.key} == ${quoteValue(p.value)}`;
    case "property_contains": {
      // `[[X]]` round-trips back to `link("X")` so the YAML stays canonical.
      const wm = p.value.match(WIKILINK_VALUE_RE);
      if (wm) return `${p.key}.contains(link(${quoteValue(wm[1])}))`;
      return `${p.key}.contains(${quoteValue(p.value)})`;
    }
    case "and":
    case "or":
      throw new Error(
        "emitClause: and/or are containers — use emitFilters() for the top level",
      );
  }
}

/**
 * Walk an AND tree and pull out simple property defaults so a "+ New" button
 * can pre-fill the note with the values needed for it to satisfy the filter.
 *
 * - `property_contains(key, v)` → list-valued: `{key: [v]}` (matches what
 *   Obsidian does — categories/tags-style properties are lists of wikilink
 *   or string values)
 * - `property_equals(key, v)`   → scalar: `{key: v}`
 * - Anything else (file.*, NOT, OR, nested AND) is skipped — there's no
 *   well-defined default for an inequality / negation.
 */
export function derivePropertyDefaults(
  filter: Predicate | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!filter) return out;

  function walk(node: Predicate): void {
    if (node.kind === "and") {
      for (const c of node.clauses) walk(c);
      return;
    }
    if (node.kind === "property_equals") {
      // Don't overwrite a list we already accumulated from a contains clause.
      if (!(node.key in out)) out[node.key] = node.value;
      return;
    }
    if (node.kind === "property_contains") {
      // Empty value means the filter row was `has property <key>` — the
      // user just wants the key to exist on the new note. Emit `null`
      // (which the backend serializes as a bare `key:` line) so the
      // PropertiesPane renders a real "Empty" row the user can fill in,
      // instead of a list containing an invisible empty-string chip.
      if (node.value === "") {
        if (!(node.key in out)) out[node.key] = null;
        return;
      }
      const existing = out[node.key];
      if (Array.isArray(existing)) {
        if (!existing.includes(node.value)) existing.push(node.value);
      } else if (existing !== undefined) {
        // Scalar from an earlier equals — preserve it, don't clobber.
      } else {
        out[node.key] = [node.value];
      }
      return;
    }
    // not / or / file_* / file_path_* — no useful default; skip.
  }
  walk(filter);
  return out;
}

/**
 * Derive a parent-folder path for the "+ New" button in a Base view from
 * the active filter. Mirrors Obsidian: when the user is viewing a Base
 * scoped to "file is in folder/X", clicking New should drop the new note
 * INSIDE that folder so it satisfies the filter (and therefore shows up
 * in the table immediately). Without this, RL created every new record
 * at the vault root and the row never appeared in a folder-filtered
 * Base — QA round 2 bug 46.
 *
 * Returns `""` (vault root) when no folder constraint is present. Walks
 * `and` clauses but ignores `or` / `not` since a path can't satisfy
 * disjunctive or negated constraints unambiguously.
 */
export function deriveFileLocationDefault(
  filter: Predicate | null,
): string {
  if (!filter) return "";
  let found: string | null = null;
  function walk(node: Predicate): void {
    if (found != null) return;
    if (node.kind === "and") {
      for (const c of node.clauses) {
        walk(c);
        if (found != null) return;
      }
      return;
    }
    if (node.kind === "file_path_contains") {
      const v = node.value.trim().replace(/^\/+|\/+$/g, "");
      if (v) found = v;
    }
    // or / not / property_* / file_name / file_links — no path default.
  }
  walk(filter);
  return found ?? "";
}

/** One entry in the `clauses` array of an `emitFilters` result — either a
 *  plain DSL clause string or a nested group. Recursive: a group can hold
 *  further groups. Matches the Pydantic `FilterClauseEntry` union on the
 *  backend, so the PATCH payload round-trips with no further massaging. */
export type EmitClauseEntry =
  | string
  | {
      conjunction: "and" | "or" | "none";
      clauses: EmitClauseEntry[];
    };

/**
 * Convert the top-level Predicate into the `{conjunction, clauses}` payload
 * shape the backend PATCH endpoint expects.
 *
 * Nested `and`/`or` predicates inside the clauses array become nested
 * `{conjunction, clauses}` objects (matching the YAML shape ruamel writes
 * out on the backend). Leaf predicates emit as their DSL string form.
 *
 * A `not(or(...))` predicate is treated as a "none of the following" group
 * and emits as `{conjunction: "none", clauses: [...]}` — the backend maps
 * that to a `not:` YAML key on disk.
 *
 * A non-and/or top-level predicate (single clause) is wrapped as `and` with
 * one clause — the parser and backend both accept that shape, and it keeps
 * the YAML structure predictable.
 *
 * `null` (no filter) emits `{conjunction: null, clauses: []}` which the
 * endpoint treats as "remove the filters block entirely".
 */
export function emitFilters(
  filter: Predicate | null,
): {
  conjunction: "and" | "or" | "none" | null;
  clauses: EmitClauseEntry[];
} {
  if (!filter) return { conjunction: null, clauses: [] };
  if (filter.kind === "and" || filter.kind === "or") {
    return {
      conjunction: filter.kind,
      clauses: filter.clauses.map(emitClauseEntry),
    };
  }
  if (filter.kind === "not" && filter.clause.kind === "or") {
    return {
      conjunction: "none",
      clauses: filter.clause.clauses.map(emitClauseEntry),
    };
  }
  return { conjunction: "and", clauses: [emitClause(filter)] };
}

/** Recursive helper for `emitFilters`. A nested `and`/`or` becomes a
 *  group object; `not(or(...))` becomes a `none` group; everything else
 *  falls through to the leaf `emitClause`. */
function emitClauseEntry(p: Predicate): EmitClauseEntry {
  if (p.kind === "and" || p.kind === "or") {
    return {
      conjunction: p.kind,
      clauses: p.clauses.map(emitClauseEntry),
    };
  }
  if (p.kind === "not" && p.clause.kind === "or") {
    return {
      conjunction: "none",
      clauses: p.clause.clauses.map(emitClauseEntry),
    };
  }
  return emitClause(p);
}

export function parseBaseFile(yamlText: string): BaseConfig {
  let raw: unknown;
  try {
    raw = yaml.load(yamlText);
  } catch {
    return { filter: null, views: [], displayNames: {} };
  }
  if (!raw || typeof raw !== "object") {
    return { filter: null, views: [], displayNames: {} };
  }
  const obj = raw as Record<string, unknown>;

  const filter = parseFilterBlock(obj.filters);

  const views: BaseView[] = [];
  if (Array.isArray(obj.views)) {
    for (const v of obj.views) {
      if (!v || typeof v !== "object") continue;
      const vo = v as Record<string, unknown>;
      const orderArr = Array.isArray(vo.order)
        ? (vo.order.filter((x) => typeof x === "string") as string[])
        : [];
      const sortArr: SortEntry[] = [];
      if (Array.isArray(vo.sort)) {
        for (const s of vo.sort) {
          if (!s || typeof s !== "object") continue;
          const so = s as Record<string, unknown>;
          const prop = typeof so.property === "string" ? so.property : null;
          const dir = so.direction === "DESC" ? "DESC" : "ASC";
          if (!prop) continue;
          // Mirror the parseClause `note.` normalization so client-side sort
          // can look up the same key shape backend projection uses.
          const bare = prop.startsWith("note.") ? prop.slice(5) : prop;
          sortArr.push({ property: bare, direction: dir });
        }
      }
      const limitVal =
        typeof vo.limit === "number" && Number.isFinite(vo.limit) && vo.limit > 0
          ? Math.floor(vo.limit)
          : null;
      const rawGroupBy = typeof vo.groupBy === "string" ? vo.groupBy : null;
      const groupBy = rawGroupBy
        ? rawGroupBy.startsWith("note.")
          ? rawGroupBy.slice(5)
          : rawGroupBy
        : null;
      // Only ASC / DESC are valid; anything else (missing key, typo,
      // case mismatch) resolves to null and downstream code treats null
      // identically to ASC.
      const rawGroupByDirection =
        typeof vo.groupByDirection === "string"
          ? vo.groupByDirection.toUpperCase()
          : null;
      const groupByDirection: "ASC" | "DESC" | null =
        rawGroupByDirection === "ASC" || rawGroupByDirection === "DESC"
          ? rawGroupByDirection
          : null;
      // Per-view filter. Same shape as the top-level `filters:` block —
      // parser handles `and:`/`or:` lists + bare clause strings. Missing
      // key → null (no per-view filter, AND-combined with top-level is a
      // no-op).
      const viewFilter = parseFilterBlock(vo.filters);
      views.push({
        name: typeof vo.name === "string" ? vo.name : "View",
        order: orderArr,
        type:
          vo.type === "cards" || vo.type === "list" || vo.type === "map"
            ? vo.type
            : "table",
        sort: sortArr,
        limit: limitVal,
        groupBy,
        groupByDirection,
        filter: viewFilter,
      });
    }
  }

  const displayNames: Record<string, string> = {};
  if (obj.properties && typeof obj.properties === "object") {
    for (const [key, val] of Object.entries(obj.properties as Record<string, unknown>)) {
      if (val && typeof val === "object") {
        const dn = (val as Record<string, unknown>).displayName;
        if (typeof dn === "string") displayNames[key] = dn;
      }
    }
  }

  return { filter, views, displayNames };
}
