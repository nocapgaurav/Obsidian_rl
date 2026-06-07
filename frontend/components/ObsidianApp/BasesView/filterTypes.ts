// Shared types + small lookup tables used by FilterPopover.tsx and the
// renderer components extracted into FilterRows.tsx. Kept type-only here so
// both files can share the same row tree without circular imports.

import {
  Calendar,
  CalendarClock,
  Hash,
  List as ListIcon,
  Type as TypeIcon,
  type LucideIcon,
} from "lucide-react";

import type { BasePropertyType } from "@/lib/bases";

export type OpKind =
  | "contains"
  | "does_not_contain"
  | "is"
  | "is_not"
  | "links_to"
  | "does_not_link_to"
  | "in_folder"
  | "is_not_in_folder"
  | "has_tag"
  | "does_not_have_tag"
  | "has_property"
  | "does_not_have_property";

export const OP_LABELS: Record<OpKind, string> = {
  contains: "contains",
  does_not_contain: "does not contain",
  is: "is",
  is_not: "is not",
  links_to: "links to",
  does_not_link_to: "does not link to",
  in_folder: "in folder",
  is_not_in_folder: "is not in folder",
  has_tag: "has tag",
  does_not_have_tag: "does not have tag",
  has_property: "has property",
  does_not_have_property: "does not have property",
};

// `links_to` only makes sense on `file.*` properties — for a regular
// frontmatter key, "links to" semantics don't apply.
export const OPS_FOR_FILE_FIELD: OpKind[] = [
  "contains",
  "does_not_contain",
  "links_to",
];
// Operators that apply to the generic `file` property (the file as a
// whole, not its name/path). Order matches Obsidian's filter popover:
// positive operators first, then their negations.
export const OPS_FOR_FILE_OBJECT: OpKind[] = [
  "links_to",
  "in_folder",
  "has_tag",
  "has_property",
  "does_not_link_to",
  "is_not_in_folder",
  "does_not_have_tag",
  "does_not_have_property",
];
export const OPS_FOR_PROPERTY: OpKind[] = [
  "contains",
  "does_not_contain",
  "is",
  "is_not",
];

export const TYPE_ICONS: Record<BasePropertyType, LucideIcon> = {
  text: TypeIcon,
  list: ListIcon,
  number: Hash,
  date: Calendar,
  datetime: CalendarClock,
  checkbox: TypeIcon,
};

export interface ClauseRow {
  id: string;
  kind: "clause";
  property: string;
  operator: OpKind;
  value: string;
  /** When true the row shows a single raw-DSL input instead of the structured
   *  property/operator/value controls. */
  raw: boolean;
  /** Live raw-DSL draft when `raw` is true. */
  rawText: string;
}

/** The three conjunction kinds the UI exposes:
 *  - "and": "All of the following are true" — AndPredicate
 *  - "or":  "Any of the following are true" — OrPredicate
 *  - "none": "None of the following are true" — NotPredicate(OrPredicate)
 *
 *  Used at top-level (FilterSection) and per-group (GroupRow). The wire
 *  shape between frontend ↔ backend uses the same three strings; the
 *  backend writer maps "none" to a `not:` YAML key on disk. */
export type ConjunctionKind = "and" | "or" | "none";

export const CONJUNCTION_LABELS: Record<ConjunctionKind, string> = {
  and: "All of the following are true",
  or: "Any of the following are true",
  none: "None of the following are true",
};

export interface GroupRow {
  id: string;
  kind: "group";
  /** Conjunction applied INSIDE this group (separate from the parent's
   *  conjunction). Renders as the "All / Any / None of the following are
   *  true" select at the top of the sub-block. */
  conjunction: ConjunctionKind;
  /** Nested rows. May themselves be groups — arbitrarily deep nesting. */
  rows: RowItem[];
}

export type RowItem = ClauseRow | GroupRow;

/** Backward-compat alias used by clause-only helpers. */
export type FilterRow = ClauseRow;

export interface PropertyOption {
  key: string;
  label: string;
  type: BasePropertyType;
}

export const WIKILINK_VALUE_RE = /^\[\[(.+)\]\]$/;

export function typeForKey(
  key: string,
  options: PropertyOption[],
): BasePropertyType {
  return options.find((o) => o.key === key)?.type ?? "text";
}
