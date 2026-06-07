// Predicate ↔ row tree conversions. Pulled out of FilterPopover.tsx so
// that file stays focused on rendering + state management. Everything in
// here is pure: no React, no DOM, no side effects beyond the module-local
// row-id counter.

import { parseFilterClause, type Predicate } from "@/lib/bases";

import {
  WIKILINK_VALUE_RE,
  type ClauseRow,
  type ConjunctionKind,
  type FilterRow,
  type OpKind,
  type PropertyOption,
  type RowItem,
} from "./filterTypes";

// Tag values live in the frontmatter `tags` list. The has_tag / does_not_
// have_tag operators are scoped to the generic `file` property and use this
// key under the hood when emitting the predicate.
const TAG_PROPERTY_KEY = "tags";

// Prefix with the module-load timestamp so IDs minted in THIS session
// can't collide with IDs persisted to localStorage from a previous
// session (filter-row persistence — see FilterSection's usePersistedState).
// Within a session, the counter alone is unique; across sessions the
// timestamp differs.
const sessionPrefix = `${Date.now()}`;
let rowIdCounter = 0;
export function nextRowId(): string {
  rowIdCounter += 1;
  return `r-${sessionPrefix}-${rowIdCounter}`;
}

/** Fresh placeholder clause row used as the default when a section has no
 *  filters yet. Defaults to `file / links to / Empty` (matching Obsidian's
 *  filter placeholder); falls back to the first property option if `file`
 *  isn't available. The row's empty value means it doesn't contribute a
 *  predicate, so leaving it in place is a no-op for the committed filter. */
export function defaultClauseRow(options: PropertyOption[]): ClauseRow {
  const hasFile = options.some((o) => o.key === "file");
  const property = hasFile ? "file" : options[0]?.key ?? "file.name";
  return {
    id: nextRowId(),
    kind: "clause",
    property,
    operator: hasFile ? "links_to" : "contains",
    value: "",
    raw: false,
    rawText: "",
  };
}

/** Like `rowsFromPredicate`, but guarantees at least one placeholder row
 *  so a fresh / empty filter section still shows the default `file / links
 *  to / Empty` row instead of an "Add filter" prompt. */
export function rowsFromPredicateWithDefault(
  p: Predicate | null,
  options: PropertyOption[],
): { conjunction: ConjunctionKind; rows: RowItem[] } {
  const seeded = rowsFromPredicate(p);
  if (seeded.rows.length === 0) {
    return { ...seeded, rows: [defaultClauseRow(options)] };
  }
  return seeded;
}

export function rowsFromPredicate(p: Predicate | null): {
  conjunction: ConjunctionKind;
  rows: RowItem[];
} {
  if (!p) return { conjunction: "and", rows: [] };
  let conjunction: ConjunctionKind = "and";
  let clauses: Predicate[];
  if (p.kind === "and") {
    conjunction = "and";
    clauses = p.clauses;
  } else if (p.kind === "or") {
    conjunction = "or";
    clauses = p.clauses;
  } else if (p.kind === "not" && p.clause.kind === "or") {
    // "None of the following are true" — round-trip from the not(or(...))
    // canonical predicate shape back into a "none" container.
    conjunction = "none";
    clauses = p.clause.clauses;
  } else {
    clauses = [p];
  }
  const rows: RowItem[] = [];
  for (let i = 0; i < clauses.length; i++) {
    const r = predicateToRowItem(clauses[i], `seed-${i}`);
    if (r) rows.push(r);
  }
  return { conjunction, rows };
}

/** Convert a Predicate into one RowItem — a clause row for leaf predicates,
 *  a GroupRow for nested AND/OR / NOT(OR). Recursive: a nested group's rows
 *  are themselves RowItems. */
export function predicateToRowItem(
  p: Predicate,
  id: string,
): RowItem | null {
  if (p.kind === "and" || p.kind === "or") {
    const childRows: RowItem[] = [];
    for (let i = 0; i < p.clauses.length; i++) {
      const child = predicateToRowItem(p.clauses[i], `${id}-${i}`);
      if (child) childRows.push(child);
    }
    return { id, kind: "group", conjunction: p.kind, rows: childRows };
  }
  if (p.kind === "not" && p.clause.kind === "or") {
    const childRows: RowItem[] = [];
    for (let i = 0; i < p.clause.clauses.length; i++) {
      const child = predicateToRowItem(p.clause.clauses[i], `${id}-${i}`);
      if (child) childRows.push(child);
    }
    return { id, kind: "group", conjunction: "none", rows: childRows };
  }
  // Try file-scoped operators first; fall through to the generic mapping.
  const fileScoped = clauseToFileScopedRow(p, id);
  if (fileScoped) return fileScoped;
  return clauseToRow(p, id);
}

export function clauseToRow(p: Predicate, id: string): ClauseRow | null {
  function base(prop: string, op: OpKind, value: string): ClauseRow {
    return {
      id,
      kind: "clause",
      property: prop,
      operator: op,
      value,
      raw: false,
      rawText: "",
    };
  }
  if (p.kind === "not") {
    const inner = p.clause;
    if (inner.kind === "file_name_contains")
      return base("file.name", "does_not_contain", inner.value);
    if (inner.kind === "file_path_contains")
      return base("file.path", "does_not_contain", inner.value);
    if (inner.kind === "property_contains")
      return base(inner.key, "does_not_contain", inner.value);
    if (inner.kind === "property_equals")
      return base(inner.key, "is_not", String(inner.value ?? ""));
    return null;
  }
  if (p.kind === "file_name_contains")
    return base("file.name", "contains", p.value);
  if (p.kind === "file_path_contains")
    return base("file.path", "contains", p.value);
  if (p.kind === "file_links_to") {
    // Wrap the target as `[[Target]]` so the wikilink-chip / FileLinksValue
    // path picks it up. Bind to the generic `file` property — that's
    // Obsidian's default placeholder for a "links to" clause.
    return base("file", "links_to", `[[${p.target}]]`);
  }
  if (p.kind === "property_contains") return base(p.key, "contains", p.value);
  if (p.kind === "property_equals")
    return base(p.key, "is", String(p.value ?? ""));
  return null;
}

/** Try to reverse-engineer a row from a predicate that came from one of
 *  the file-scoped operators (in folder / has tag / has property / does
 *  not link to). Detection uses a heuristic: a property_contains on `tags`
 *  with a non-empty value reads as `has_tag`; property_contains with empty
 *  value reads as `has_property`; etc. */
export function clauseToFileScopedRow(
  p: Predicate,
  id: string,
): ClauseRow | null {
  function row(op: OpKind, value: string): ClauseRow {
    return {
      id,
      kind: "clause",
      property: "file",
      operator: op,
      value,
      raw: false,
      rawText: "",
    };
  }
  if (p.kind === "not") {
    const inner = p.clause;
    if (inner.kind === "file_links_to")
      return row("does_not_link_to", `[[${inner.target}]]`);
    if (inner.kind === "file_path_contains")
      return row("is_not_in_folder", inner.value);
    if (
      inner.kind === "property_contains" &&
      inner.key === TAG_PROPERTY_KEY &&
      typeof inner.value === "string" &&
      inner.value.length > 0
    ) {
      return row("does_not_have_tag", inner.value);
    }
    if (inner.kind === "property_contains" && inner.value === "") {
      return row("does_not_have_property", inner.key);
    }
    return null;
  }
  if (p.kind === "file_path_contains") return row("in_folder", p.value);
  if (
    p.kind === "property_contains" &&
    p.key === TAG_PROPERTY_KEY &&
    typeof p.value === "string" &&
    p.value.length > 0
  ) {
    return row("has_tag", p.value);
  }
  if (p.kind === "property_contains" && p.value === "") {
    return row("has_property", p.key);
  }
  return null;
}

function stripWikilink(s: string): string {
  const m = s.match(WIKILINK_VALUE_RE);
  return (m ? m[1] : s).trim();
}

export function rowToPredicate(r: FilterRow): Predicate | null {
  // Raw-edit row: parse the user-typed DSL and use it directly.
  if (r.raw) {
    const text = r.rawText.trim();
    if (!text) return null;
    return parseFilterClause(text);
  }
  const value = r.value.trim();
  if (!value) return null;

  // ── File-scoped operators (only valid when property === "file") ───────
  if (r.operator === "links_to" || r.operator === "does_not_link_to") {
    const target = stripWikilink(value);
    if (!target) return null;
    const inner: Predicate = { kind: "file_links_to", target };
    return r.operator === "does_not_link_to"
      ? { kind: "not", clause: inner }
      : inner;
  }
  if (r.operator === "in_folder" || r.operator === "is_not_in_folder") {
    const inner: Predicate = { kind: "file_path_contains", value };
    return r.operator === "is_not_in_folder"
      ? { kind: "not", clause: inner }
      : inner;
  }
  if (r.operator === "has_tag" || r.operator === "does_not_have_tag") {
    const inner: Predicate = {
      kind: "property_contains",
      key: TAG_PROPERTY_KEY,
      value,
    };
    return r.operator === "does_not_have_tag"
      ? { kind: "not", clause: inner }
      : inner;
  }
  if (
    r.operator === "has_property" ||
    r.operator === "does_not_have_property"
  ) {
    // Encode "exists" as `property_contains(key, "")` — satisfied by any
    // defined string/list value, false for missing keys. Re-parse rebuilds
    // the `has_property` row via `clauseToFileScopedRow`.
    const inner: Predicate = {
      kind: "property_contains",
      key: value,
      value: "",
    };
    return r.operator === "does_not_have_property"
      ? { kind: "not", clause: inner }
      : inner;
  }

  // ── Generic property / file.name / file.path operators ───────────────
  const negate = r.operator === "does_not_contain" || r.operator === "is_not";
  let inner: Predicate;
  if (r.property === "file.name") {
    inner = { kind: "file_name_contains", value };
  } else if (r.property === "file.path") {
    inner = { kind: "file_path_contains", value };
  } else if (r.operator === "is" || r.operator === "is_not") {
    inner = { kind: "property_equals", key: r.property, value };
  } else {
    inner = { kind: "property_contains", key: r.property, value };
  }
  return negate ? { kind: "not", clause: inner } : inner;
}

export function rowsToPredicate(
  rows: RowItem[],
  conjunction: ConjunctionKind,
): Predicate | null {
  const clauses: Predicate[] = [];
  for (const r of rows) {
    const p = rowItemToPredicate(r);
    if (p) clauses.push(p);
  }
  if (clauses.length === 0) return null;
  if (conjunction === "none") {
    // Always emit as `not(or([...]))` — even with a single clause — so the
    // round-trip stays unambiguous (a single `does_not_contain` row would
    // otherwise also be `not(leaf)`, colliding with this shape).
    return { kind: "not", clause: { kind: "or", clauses } };
  }
  if (clauses.length === 1) return clauses[0];
  return { kind: conjunction, clauses };
}

export function rowItemToPredicate(r: RowItem): Predicate | null {
  if (r.kind === "group") {
    // Collect non-null child predicates (empty rows still return null and
    // are skipped, so an all-empty group disappears from the wire — same
    // as Obsidian).
    const clauses: Predicate[] = [];
    for (const child of r.rows) {
      const p = rowItemToPredicate(child);
      if (p) clauses.push(p);
    }
    if (clauses.length === 0) return null;
    if (r.conjunction === "none") {
      return { kind: "not", clause: { kind: "or", clauses } };
    }
    // ALWAYS wrap — even a single-clause group. The single-clause unwrap
    // that `rowsToPredicate` does is only safe at the TOP level (the YAML
    // serializer re-wraps with `filters: { and: [...] }` anyway). Doing it
    // inside a group erased the group layer: `[topClause, group(inner)]`
    // emitted as `and(topClause, inner)` and the reload re-rendered it as
    // two flat siblings, losing the user's group structure.
    return { kind: r.conjunction, clauses };
  }
  return rowToPredicate(r);
}

export function predicatesEqual(
  a: Predicate | null,
  b: Predicate | null,
): boolean {
  return JSON.stringify(normalizePredicate(a)) ===
    JSON.stringify(normalizePredicate(b));
}

/** Strip wrappers that the round-trip introduces / removes so the FilterSection
 *  re-seed effect can tell "this is the same predicate we just committed"
 *  apart from "an external change came in".
 *
 *  Key cases:
 *   • `rowsToPredicate` unwraps a single-clause AND/OR to its bare child;
 *     the YAML round-trip re-wraps it in `and: [...]` (see `emitFilters`).
 *     Without normalization, the round-trip looks like a different predicate
 *     and the effect re-seeds, wiping locally-added empty rows / nested
 *     groups the user hasn't filled in yet.
 *   • Empty AND/OR containers collapse to null (no clauses → no predicate).
 */
export function normalizePredicate(
  p: Predicate | null,
): Predicate | null {
  if (!p) return null;
  if (p.kind === "and" || p.kind === "or") {
    const normalized: Predicate[] = [];
    for (const c of p.clauses) {
      const n = normalizePredicate(c);
      if (n) normalized.push(n);
    }
    if (normalized.length === 0) return null;
    if (normalized.length === 1) return normalized[0];
    return { kind: p.kind, clauses: normalized };
  }
  if (p.kind === "not") {
    const inner = normalizePredicate(p.clause);
    if (!inner) return null;
    return { kind: "not", clause: inner };
  }
  return p;
}
