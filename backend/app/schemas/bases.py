"""Schemas for the Bases query API.

A `.base` file in Obsidian defines a database-style view over vault notes.
The frontend parses the YAML config and sends a normalized predicate tree
to `POST /api/bases/query`; the backend evaluates it against vault items'
parsed frontmatter and returns matching rows.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, Field

from app.schemas.vault import VaultItemSchema


# ---------------------------------------------------------------------------
# Predicate tree
# ---------------------------------------------------------------------------


class _PredicateBase(BaseModel):
    """Shared fields. Subclasses set `kind` as a Literal discriminator."""


class AndPredicate(_PredicateBase):
    kind: Literal["and"] = "and"
    # Forward-ref string keeps the recursive Predicate alias resolvable.
    clauses: list["Predicate"]


class OrPredicate(_PredicateBase):
    kind: Literal["or"] = "or"
    clauses: list["Predicate"]


class NotPredicate(_PredicateBase):
    kind: Literal["not"] = "not"
    clause: "Predicate"


class FilePathContains(_PredicateBase):
    kind: Literal["file_path_contains"] = "file_path_contains"
    value: str


class FileNameContains(_PredicateBase):
    kind: Literal["file_name_contains"] = "file_name_contains"
    value: str


class FileLinksTo(_PredicateBase):
    """True when the file's content contains a wikilink / markdown link to
    `target`. `target` is the bare file name (no `[[]]` brackets) so the
    backend doesn't have to strip them on every evaluate.
    """

    kind: Literal["file_links_to"] = "file_links_to"
    target: str


class PropertyEquals(_PredicateBase):
    kind: Literal["property_equals"] = "property_equals"
    key: str
    value: Any


class PropertyContains(_PredicateBase):
    kind: Literal["property_contains"] = "property_contains"
    key: str
    value: Any


Predicate = Annotated[
    Union[
        AndPredicate,
        OrPredicate,
        NotPredicate,
        FilePathContains,
        FileNameContains,
        FileLinksTo,
        PropertyEquals,
        PropertyContains,
    ],
    Field(discriminator="kind"),
]

# Resolve forward refs after Predicate is defined.
AndPredicate.model_rebuild()
OrPredicate.model_rebuild()
NotPredicate.model_rebuild()


# ---------------------------------------------------------------------------
# Request / Response
# ---------------------------------------------------------------------------


class BasesQueryRequest(BaseModel):
    filter: Predicate | None = None
    # Optional list of frontmatter keys to project into the response. When
    # empty, the response includes all of each item's parsed properties.
    order: list[str] = Field(default_factory=list)
    limit: int = Field(default=200, ge=1, le=10_000)


class BasesResult(BaseModel):
    item: VaultItemSchema
    properties: dict[str, Any]
    # Computed per-row aggregates over the item's markdown body. Populated
    # by `_file_meta` in the query route so the frontend can sort / group
    # by the `file.embeds` / `file.links` / `file.tags` / `file.size`
    # virtuals without needing to fetch each row's content separately.
    file_meta: dict[str, Any] = Field(default_factory=dict)


class BasesQueryResponse(BaseModel):
    results: list[BasesResult]


# ---------------------------------------------------------------------------
# Toolbar PATCH operations
# ---------------------------------------------------------------------------
#
# The Bases toolbar emits one of four structured operations to surgically
# update the `.base` YAML on disk. Frontend handles emitting DSL clause
# strings for filters (since the parser already lives there); backend just
# splices them into the YAML via `ruamel.yaml` round-trip mode so comments
# and unrelated keys survive.


class FilterClauseGroup(BaseModel):
    """One nested filter group inside a `clauses` list. Recursive — a group
    may contain plain clause strings AND further nested groups.

    Wire shape on disk (YAML) when a group is present:

        filters:
          and:                              # top-level conjunction
            - file.name.contains("foo")     # plain string clause
            - or:                           # nested group
                - year == "2024"
                - year == "2025"

    Existing kepano vault `.base` files only ever use plain strings inside
    `clauses`, so they parse + round-trip identically with this schema —
    `list[Union[str, FilterClauseGroup]]` is a superset of `list[str]`.
    """

    conjunction: Literal["and", "or", "none"]
    clauses: list[Union[str, "FilterClauseGroup"]] = Field(default_factory=list)


# Resolve the self-reference now that the class body is complete.
FilterClauseGroup.model_rebuild()


# Either a plain DSL clause string, or a nested group. The writer + reader
# both walk this recursively to handle arbitrary nesting depth.
FilterClauseEntry = Union[str, FilterClauseGroup]


class BaseFiltersOp(BaseModel):
    """Replace the top-level `filters:` block.

    `conjunction=None` AND/OR empty `clauses` removes the block entirely,
    which Obsidian treats as "no filter — show everything".
    """

    type: Literal["filters"] = "filters"
    conjunction: Literal["and", "or", "none"] | None = None
    clauses: list[FilterClauseEntry] = Field(default_factory=list)


class BaseViewFiltersOp(BaseModel):
    """Replace a single view's `filter:` block (per-view "This view" filter).

    Same semantics as `BaseFiltersOp` but scoped to one view. The frontend
    AND-combines this with the top-level filter before submitting bases
    queries, so the backend `BasesQueryRequest` doesn't need to know about
    per-view filters — only the write path does.
    """

    type: Literal["view_filters"] = "view_filters"
    view_name: str = Field(min_length=1)
    conjunction: Literal["and", "or", "none"] | None = None
    clauses: list[FilterClauseEntry] = Field(default_factory=list)


class BaseSortEntry(BaseModel):
    property: str = Field(min_length=1)
    direction: Literal["ASC", "DESC"]


class BaseViewSortOp(BaseModel):
    """Replace `views[name].sort`."""

    type: Literal["view_sort"] = "view_sort"
    view_name: str = Field(min_length=1)
    sort: list[BaseSortEntry] = Field(default_factory=list)


class BaseViewColumnsOp(BaseModel):
    """Replace `views[name].order` (column visibility + order)."""

    type: Literal["view_columns"] = "view_columns"
    view_name: str = Field(min_length=1)
    order: list[str] = Field(default_factory=list)


class BaseViewLimitOp(BaseModel):
    """Set or clear `views[name].limit`. `None` removes the key."""

    type: Literal["view_limit"] = "view_limit"
    view_name: str = Field(min_length=1)
    limit: int | None = Field(default=None, ge=1, le=100_000)


class BaseViewGroupByOp(BaseModel):
    """Set or clear `views[name].groupBy`. `None` (or empty) removes the key."""

    type: Literal["view_group_by"] = "view_group_by"
    view_name: str = Field(min_length=1)
    group_by: str | None = None


class BaseViewGroupByDirectionOp(BaseModel):
    """Set or clear `views[name].groupByDirection`.

    Controls whether group LABELS render ascending (A-Z, 0-9, oldest-first)
    or descending. Rows within each group still follow the view's `sort`
    spec — this only affects the order the groups themselves appear in.

    `None` removes the key, which downstream consumers treat identically
    to `"ASC"`. Real Obsidian doesn't write this field, so YAMLs imported
    from there stay backward-compatible.
    """

    type: Literal["view_group_by_direction"] = "view_group_by_direction"
    view_name: str = Field(min_length=1)
    direction: Literal["ASC", "DESC"] | None = None


class BaseSetDisplayNameOp(BaseModel):
    """Set or clear the per-base display label override for one property.

    Maps onto the top-level `displayNames:` map in the .base YAML. The
    underlying frontmatter key in notes is untouched — this is purely a
    label override for the Bases table's column header (and any other
    place that reads `config.displayNames`).

    Pass `name=None` (or empty) to remove the override and fall back to
    the bare key.
    """

    type: Literal["set_display_name"] = "set_display_name"
    key: str = Field(min_length=1)
    name: str | None = None


BasePatchOp = Annotated[
    Union[
        BaseFiltersOp,
        BaseViewFiltersOp,
        BaseViewSortOp,
        BaseViewColumnsOp,
        BaseViewLimitOp,
        BaseViewGroupByOp,
        BaseViewGroupByDirectionOp,
        BaseSetDisplayNameOp,
    ],
    Field(discriminator="type"),
]


class BasePatchRequest(BaseModel):
    """Single tagged operation wrapped with an optimistic-concurrency token.

    `expected_updated_at` is the `updated_at` value the frontend last saw
    for this item. If it doesn't match the row's current value, the
    endpoint returns 409 so two concurrent tabs / editors can't silently
    overwrite each other.
    """

    op: BasePatchOp
    expected_updated_at: datetime | None = None


class BaseTransformRequest(BaseModel):
    """Pure YAML transform — applies an op to ``content`` and returns the
    rewritten YAML without touching any DB row. Used by inline ```base```
    blocks inside a note's markdown: there's no `.base` file to PATCH,
    but we still want the toolbar (Filter / Sort / Properties / etc.) to
    work, so the frontend posts the current YAML + op here, then writes
    the returned content back into the code_block.
    """

    content: str
    op: BasePatchOp


class BaseTransformResponse(BaseModel):
    content: str
