"""Round-trip YAML mutation for `.base` files.

The Bases toolbar in the editor PATCHes a `.base` file every time the user
applies a filter / sort / column / limit change. This service performs the
mutation in a way that preserves the rest of the file byte-for-byte:

    - comments
    - key ordering
    - quote style on existing scalars
    - other views / unrelated keys we didn't touch

Same approach as `services/frontmatter.py` for note YAML — `ruamel.yaml`
round-trip mode is the only library that gives us this fidelity.

The DSL clause strings (e.g. `note.categories.contains(link("Albums"))`)
are emitted on the frontend, where the parser also lives. This service
just splices them into the right place.
"""

from __future__ import annotations

from io import StringIO
from typing import Any

from ruamel.yaml import YAML
from ruamel.yaml.comments import CommentedMap, CommentedSeq


def _yaml() -> YAML:
    y = YAML(typ="rt")
    y.preserve_quotes = True
    y.indent(mapping=2, sequence=4, offset=2)
    # Don't wrap long scalars — clause strings can include URLs / paths.
    y.width = 1_000_000
    return y


def _load(content: str) -> CommentedMap:
    """Parse content; return an empty CommentedMap when missing/invalid so the
    callers can still build up a fresh document if needed."""
    parsed = _yaml().load(content) if content.strip() else None
    if isinstance(parsed, CommentedMap):
        return parsed
    # Replace top-level entirely if the file was empty or non-mapping. We
    # intentionally don't try to preserve broken YAML — that's a user-fix
    # situation, and silently overwriting it is safer than producing two
    # YAML documents in one file.
    return CommentedMap()


def _dump(doc: CommentedMap) -> str:
    buf = StringIO()
    _yaml().dump(doc, buf)
    return buf.getvalue()


def _find_view(doc: CommentedMap, view_name: str) -> CommentedMap:
    """Locate a view by name. Raises ValueError if missing."""
    views = doc.get("views")
    if not isinstance(views, list):
        raise ValueError("`.base` file has no views[] block")
    for v in views:
        if isinstance(v, CommentedMap) and v.get("name") == view_name:
            return v
    raise ValueError(f"view '{view_name}' not found")


# ── Operations ───────────────────────────────────────────────────────────


# Map the wire-level conjunction kind to the YAML key written on disk.
# `"none"` means "none of these are true" — semantically `not(or(clauses))` —
# so on disk we emit a `not:` key holding the clause array (Obsidian-style).
_KEY_FOR_CONJUNCTION = {"and": "and", "or": "or", "none": "not"}


def _build_clause_entry(entry: Any) -> Any:
    """Convert one clause-entry (plain string OR nested group dict / model)
    into a YAML-serializable value: either the string verbatim, or a
    CommentedMap wrapping a recursive `CommentedSeq` of further entries.

    Accepts both pydantic `FilterClauseGroup` instances (as `.model_dump()`
    dicts) and raw dicts so callers don't have to pre-serialize.
    """
    if isinstance(entry, str):
        return entry
    # Pydantic model → dict form via duck-typing on `.model_dump`. We avoid
    # importing the schema here to keep this service decoupled.
    if hasattr(entry, "model_dump"):
        entry = entry.model_dump()  # type: ignore[assignment]
    if not isinstance(entry, dict):
        raise ValueError(
            f"Unsupported clause-entry type: {type(entry).__name__}; "
            "expected str or {conjunction, clauses}"
        )
    conjunction = entry.get("conjunction")
    if conjunction not in _KEY_FOR_CONJUNCTION:
        raise ValueError(
            f"Nested clause group needs conjunction='and', 'or', or 'none', got {conjunction!r}"
        )
    inner_clauses = entry.get("clauses") or []
    if not isinstance(inner_clauses, list):
        raise ValueError("Nested clause group's `clauses` must be a list")
    nested = CommentedMap()
    sub_seq = CommentedSeq()
    for sub in inner_clauses:
        sub_seq.append(_build_clause_entry(sub))
    nested[_KEY_FOR_CONJUNCTION[conjunction]] = sub_seq
    return nested


def update_filters(
    content: str,
    *,
    conjunction: str | None,
    clauses: list[Any],
) -> str:
    """Replace the top-level `filters:` block.

    Empty clauses OR `conjunction=None` removes the `filters:` key entirely
    so the table shows all rows again (matching Obsidian: clearing all
    filters leaves no `filters:` key in the YAML).

    `clauses` may mix plain DSL strings with nested group dicts:
        ["file.name.contains(\"foo\")", {"conjunction": "or", "clauses": [...]}]

    Nested groups serialize as `{and|or|not: [...]}` maps inside the array,
    matching Obsidian's on-disk shape. Recursion is unlimited.
    """
    if conjunction not in (None, "and", "or", "none"):
        raise ValueError(
            f"conjunction must be 'and', 'or', or 'none', got {conjunction!r}"
        )

    doc = _load(content)

    if not clauses or conjunction is None:
        if "filters" in doc:
            del doc["filters"]
        return _dump(doc)

    # Build a fresh block; ruamel will format it like other blocks because
    # we're constructing CommentedMap/Seq.
    block = CommentedMap()
    seq = CommentedSeq()
    for c in clauses:
        seq.append(_build_clause_entry(c))
    block[_KEY_FOR_CONJUNCTION[conjunction]] = seq

    doc["filters"] = block
    return _dump(doc)


def update_view_filter(
    content: str,
    *,
    view_name: str,
    conjunction: str | None,
    clauses: list[Any],
) -> str:
    """Replace a single view's `filter:` block.

    Mirrors `update_filters` but writes to `views[name].filter` instead of
    the top-level `filters:` key. Empty `clauses` OR `conjunction=None`
    removes the per-view `filter:` key entirely (matches Obsidian: clearing
    all per-view filters leaves no `filter:` key on that view).

    Like `update_filters`, accepts mixed plain-string + nested-group
    `clauses` and recurses via `_build_clause_entry`.
    """
    if conjunction not in (None, "and", "or", "none"):
        raise ValueError(
            f"conjunction must be 'and', 'or', or 'none', got {conjunction!r}"
        )

    doc = _load(content)
    view = _find_view(doc, view_name)

    if not clauses or conjunction is None:
        if "filter" in view:
            del view["filter"]
        return _dump(doc)

    block = CommentedMap()
    seq = CommentedSeq()
    for c in clauses:
        seq.append(_build_clause_entry(c))
    block[_KEY_FOR_CONJUNCTION[conjunction]] = seq

    view["filter"] = block
    return _dump(doc)


def update_view_sort(
    content: str,
    *,
    view_name: str,
    sort: list[dict[str, Any]],
) -> str:
    """Replace a view's `sort:` array.

    `sort` is a list of `{"property": str, "direction": "ASC" | "DESC"}`
    dicts. An empty list still writes `sort: []` because Obsidian's reader
    distinguishes "explicitly cleared" from "key removed". The frontend
    can pass [] to clear without dropping the key.
    """
    doc = _load(content)
    view = _find_view(doc, view_name)

    # Validate each entry — fail loudly rather than silently keep a bad row.
    cleaned: list[CommentedMap] = []
    for i, entry in enumerate(sort):
        prop = entry.get("property")
        direction = entry.get("direction")
        if not isinstance(prop, str) or not prop:
            raise ValueError(f"sort[{i}].property must be a non-empty string")
        if direction not in ("ASC", "DESC"):
            raise ValueError(f"sort[{i}].direction must be ASC or DESC, got {direction!r}")
        cm = CommentedMap()
        cm["property"] = prop
        cm["direction"] = direction
        cleaned.append(cm)

    seq = CommentedSeq()
    for cm in cleaned:
        seq.append(cm)
    view["sort"] = seq
    return _dump(doc)


def update_view_columns(
    content: str,
    *,
    view_name: str,
    order: list[str],
) -> str:
    """Replace a view's `order:` array (column visibility / column order).

    Validates that every entry is a non-empty string; otherwise the table
    renderer would silently drop the bad row.
    """
    doc = _load(content)
    view = _find_view(doc, view_name)

    for i, col in enumerate(order):
        if not isinstance(col, str) or not col:
            raise ValueError(f"order[{i}] must be a non-empty string")

    seq = CommentedSeq()
    for c in order:
        seq.append(c)
    view["order"] = seq
    return _dump(doc)


def update_view_group_by(
    content: str,
    *,
    view_name: str,
    group_by: str | None,
) -> str:
    """Set or clear `views[name].groupBy`.

    `None` (or empty string) removes the key, meaning rows are rendered
    flat. Otherwise must be a bare property key (no `note.` prefix — that
    normalization happens on the frontend) or `file.name` / `file.path`.
    """
    if group_by is not None and not isinstance(group_by, str):
        raise ValueError(f"group_by must be a string or None, got {group_by!r}")
    if isinstance(group_by, str):
        group_by = group_by.strip() or None

    doc = _load(content)
    view = _find_view(doc, view_name)

    if group_by is None:
        if "groupBy" in view:
            del view["groupBy"]
        # Clearing the group-by also clears any direction — leaving an
        # orphan `groupByDirection` on a view with no `groupBy` is a noisy
        # YAML artifact with no behavioral effect.
        if "groupByDirection" in view:
            del view["groupByDirection"]
    else:
        view["groupBy"] = group_by

    return _dump(doc)


def update_view_group_by_direction(
    content: str,
    *,
    view_name: str,
    direction: str | None,
) -> str:
    """Set or clear `views[name].groupByDirection`.

    `direction` must be `"ASC"`, `"DESC"`, or `None`. `None` removes the
    key, which downstream consumers (frontend `groupedResults`) treat
    identically to `"ASC"`.

    Independent of `groupBy` — setting a direction on a view with no
    `groupBy` is allowed but a no-op visually. Clearing `groupBy` does
    drop the direction too (see `update_view_group_by`) so the YAML
    doesn't accumulate orphan keys, but setting them in either order is
    safe.
    """
    if direction is not None and direction not in ("ASC", "DESC"):
        raise ValueError(
            f"direction must be 'ASC', 'DESC', or None, got {direction!r}"
        )

    doc = _load(content)
    view = _find_view(doc, view_name)

    if direction is None:
        if "groupByDirection" in view:
            del view["groupByDirection"]
    else:
        view["groupByDirection"] = direction

    return _dump(doc)


def update_view_limit(
    content: str,
    *,
    view_name: str,
    limit: int | None,
) -> str:
    """Set or clear a view's result limit.

    `limit=None` removes the `limit:` key from the view (Obsidian shows
    all rows). Otherwise must be a positive int.
    """
    if limit is not None and (not isinstance(limit, int) or limit < 1):
        raise ValueError(f"limit must be a positive integer or None, got {limit!r}")

    doc = _load(content)
    view = _find_view(doc, view_name)

    if limit is None:
        if "limit" in view:
            del view["limit"]
    else:
        view["limit"] = limit

    return _dump(doc)


def set_display_name(
    content: str,
    *,
    key: str,
    name: str | None,
) -> str:
    """Set or clear a per-base display label override for one property.

    Writes the canonical Obsidian-style location:

        properties:
          note.<key>:
            displayName: <name>

    File-virtual keys (`file.<x>`) keep their `file.` prefix; everything
    else gets `note.<x>` so it matches the convention used by seed bases.

    The column key in `view.order` and the underlying frontmatter key in
    notes stay untouched — only the rendered header label changes.

    Passing `name=None` (or an empty string) removes the override. If the
    `properties[key]` map becomes empty after removal it's dropped, and
    if the whole `properties:` map becomes empty it's dropped too so the
    file stays minimal.
    """
    if not isinstance(key, str) or not key:
        raise ValueError("key must be a non-empty string")

    # Normalise the storage key to match the parser-recognised shape.
    # `file.*` stays as-is; everything else (bare or already-prefixed)
    # ends up as `note.<bare>`. The frontend's headerLabelFor lookup
    # accepts both prefixed and bare forms, so any prior shape still
    # resolves — but writes always go through the same canonical form.
    if key.startswith("file."):
        storage_key = key
    elif key.startswith("note."):
        storage_key = key
    else:
        storage_key = f"note.{key}"

    doc = _load(content)

    properties = doc.get("properties")
    if not isinstance(properties, CommentedMap):
        properties = CommentedMap()
        doc["properties"] = properties

    trimmed = (name or "").strip()

    entry = properties.get(storage_key)
    if not isinstance(entry, CommentedMap):
        entry = None

    if not trimmed:
        # Clear the override. Strip out just the displayName; if that
        # leaves the entry empty, drop the entry; if that leaves the
        # whole properties map empty, drop the map.
        if entry is not None and "displayName" in entry:
            del entry["displayName"]
            if len(entry) == 0:
                del properties[storage_key]
        if len(properties) == 0:
            del doc["properties"]
        return _dump(doc)

    if entry is None:
        entry = CommentedMap()
        properties[storage_key] = entry
    entry["displayName"] = trimmed
    return _dump(doc)
