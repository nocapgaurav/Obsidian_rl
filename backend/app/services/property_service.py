"""Vault-wide frontmatter property aggregation and atomic mutation.

Backs the All-Properties right-sidebar pane:
- `list_properties` scans every markdown note's frontmatter and returns the
  aggregate `{name, type, count}` rows.
- `set_property_type`, `rename_property`, `delete_property` mutate frontmatter
  across every note in a single transaction so the operation looks atomic to
  the UI.

The *type* of a property lives in `vault_property_types`; without a row, the
type is inferred from the first value seen. Three properties — `tags`,
`aliases`, `cssclasses` — are conventionally locked so we don't let the user
rename or delete them (Obsidian's behavior).
"""

from __future__ import annotations

from collections import Counter, OrderedDict
from datetime import datetime
from typing import Any, Iterable

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.property import PropertyType
from app.models.vault import VaultItem
from app.services.markdown_parser import (
    has_raw_frontmatter_key,
    infer_property_type,
    rename_frontmatter_key_raw,
    serialize_frontmatter,
    split_frontmatter,
    strip_frontmatter_key_raw,
)

# Properties whose type is always fixed (matches Obsidian).
_LOCKED_TYPE: dict[str, str] = {
    "tags": "tags",
}

# Properties that always appear in the All-Properties pane even when no note
# uses them yet, so the user has somewhere to attach a value. Matches
# Obsidian's defaults.
_DEFAULT_NAMES: dict[str, str] = {
    "aliases": "list",
    "cssclasses": "list",
    "tags": "tags",
}


def _load_markdown_rows(db: Session, vault_id: int) -> list[VaultItem]:
    # Order_by makes inferred property types (which use "first value seen")
    # deterministic across calls.
    rows: Iterable[VaultItem] = db.execute(
        select(VaultItem)
        .where(
            VaultItem.kind == "markdown",
            VaultItem.content.is_not(None),
            VaultItem.vault_id == vault_id,
        )
        .order_by(VaultItem.id)
    ).scalars()
    return list(rows)


def list_properties(db: Session, vault_id: int) -> list[dict[str, Any]]:
    """Return `[{name, type, count}, ...]` sorted by name."""
    rows = _load_markdown_rows(db, vault_id)

    counter: Counter[str] = Counter()
    first_value: dict[str, Any] = {}

    for row in rows:
        fm, _ = split_frontmatter(row.content)
        for key, value in fm.items():
            if key not in first_value:
                first_value[key] = value
            counter[key] += 1

    stored: dict[str, str] = {
        r.name: r.type
        for r in db.execute(
            select(PropertyType).where(PropertyType.vault_id == vault_id)
        ).scalars()
    }

    all_names = set(counter.keys()) | set(stored.keys()) | set(_DEFAULT_NAMES.keys())

    out: list[dict[str, Any]] = []
    for name in sorted(all_names):
        if name in _LOCKED_TYPE:
            effective = _LOCKED_TYPE[name]
        elif name in stored:
            effective = stored[name]
        elif name in first_value:
            effective = infer_property_type(first_value[name])
        else:
            effective = _DEFAULT_NAMES.get(name, "text")
        out.append({"name": name, "type": effective, "count": counter.get(name, 0)})
    return out


def set_property_type(
    db: Session,
    vault_id: int,
    name: str,
    new_type: str,
) -> dict[str, Any]:
    """Upsert the user-set type. Locked properties cannot be retyped."""
    if name in _LOCKED_TYPE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Property '{name}' has a fixed type and cannot be changed.",
        )

    existing = db.execute(
        select(PropertyType).where(
            PropertyType.name == name,
            PropertyType.vault_id == vault_id,
        )
    ).scalar_one_or_none()

    if existing is not None:
        existing.type = new_type
        existing.updated_at = datetime.utcnow()
    else:
        db.add(PropertyType(name=name, vault_id=vault_id, type=new_type))
    db.commit()

    for p in list_properties(db, vault_id):
        if p["name"] == name:
            return p
    return {"name": name, "type": new_type, "count": 0}


def rename_property(
    db: Session,
    vault_id: int,
    old_name: str,
    new_name: str,
) -> dict[str, Any]:
    """Rename the property across every note's frontmatter in one transaction."""
    new_name = (new_name or "").strip()
    if not new_name:
        raise HTTPException(status_code=400, detail="new_name must be non-empty")
    if old_name in _LOCKED_TYPE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Property '{old_name}' is locked and cannot be renamed.",
        )
    if old_name == new_name:
        for p in list_properties(db, vault_id):
            if p["name"] == old_name:
                return p
        raise HTTPException(status_code=404, detail=f"Property '{old_name}' not found")

    rows = _load_markdown_rows(db, vault_id)

    # Reject if any single note would end up with both keys after the rename.
    # Consider raw top-level keys too, so notes whose frontmatter fails YAML
    # parse (e.g. `{{placeholder}}` templates) are still collision-checked.
    for row in rows:
        fm, _ = split_frontmatter(row.content)
        has_old = old_name in fm or has_raw_frontmatter_key(row.content, old_name)
        has_new = new_name in fm or has_raw_frontmatter_key(row.content, new_name)
        if has_old and has_new:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Cannot rename: '{new_name}' is already used alongside "
                    f"'{old_name}' in '{row.path}'"
                ),
            )

    touched = 0
    for row in rows:
        fm, body = split_frontmatter(row.content)
        if old_name in fm:
            new_fm: OrderedDict[str, Any] = OrderedDict()
            for k, v in fm.items():
                new_fm[new_name if k == old_name else k] = v
            new_content = serialize_frontmatter(dict(new_fm), body)
        else:
            # Parsed dict is empty/missing the key (e.g. unparseable template
            # frontmatter); rename the raw top-level line instead.
            new_content = rename_frontmatter_key_raw(row.content, old_name, new_name)
        if new_content != row.content:
            row.content = new_content
            row.updated_at = datetime.utcnow()
            touched += 1

    # Move (or create) the user-set type row.
    old_type = db.execute(
        select(PropertyType).where(
            PropertyType.name == old_name,
            PropertyType.vault_id == vault_id,
        )
    ).scalar_one_or_none()
    if old_type is not None:
        # If a row for new_name somehow already exists, drop it first.
        db.execute(
            delete(PropertyType).where(
                PropertyType.name == new_name,
                PropertyType.vault_id == vault_id,
            )
        )
        old_type.name = new_name
        old_type.updated_at = datetime.utcnow()

    db.commit()

    if touched == 0 and old_type is None:
        raise HTTPException(status_code=404, detail=f"Property '{old_name}' not found")

    for p in list_properties(db, vault_id):
        if p["name"] == new_name:
            return p
    return {"name": new_name, "type": "text", "count": 0}


def list_property_values(db: Session, vault_id: int, name: str) -> list[str]:
    """Return distinct stringified values seen under `name` across all markdown
    notes in the vault, sorted case-insensitively. List-valued properties
    contribute each of their items separately. Empty / null values are
    excluded so suggestions only ever show real choices.
    """
    name = (name or "").strip()
    if not name:
        return []

    rows = _load_markdown_rows(db, vault_id)
    seen: dict[str, str] = {}
    for row in rows:
        fm, _ = split_frontmatter(row.content)
        if name not in fm:
            continue
        value = fm[name]
        if isinstance(value, list):
            for v in value:
                _accumulate_value(v, seen)
        else:
            _accumulate_value(value, seen)
    return sorted(seen.values(), key=lambda s: s.casefold())


def _accumulate_value(value: Any, into: dict[str, str]) -> None:
    if value is None:
        return
    if isinstance(value, bool):
        s = "true" if value else "false"
    else:
        s = str(value).strip()
    if not s:
        return
    # Case-insensitive dedupe — preserves whatever casing we saw first so the
    # suggestion list matches what's stored on disk.
    key = s.casefold()
    if key in into:
        return
    into[key] = s


def delete_property(db: Session, vault_id: int, name: str) -> None:
    """Strip the property from every note, then drop any stored type row."""
    if name in _LOCKED_TYPE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Property '{name}' is locked and cannot be deleted.",
        )

    rows = _load_markdown_rows(db, vault_id)
    for row in rows:
        fm, body = split_frontmatter(row.content)
        if name in fm:
            new_fm = {k: v for k, v in fm.items() if k != name}
            new_content = serialize_frontmatter(new_fm, body)
        else:
            # Frontmatter may have failed YAML parse (e.g. Templater
            # `{{placeholder}}` values), so the parsed dict is empty. Strip the
            # raw top-level line so a vault-wide delete still clears template notes.
            new_content = strip_frontmatter_key_raw(row.content, name)
        if new_content != row.content:
            row.content = new_content
            row.updated_at = datetime.utcnow()

    db.execute(
        delete(PropertyType).where(
            PropertyType.name == name,
            PropertyType.vault_id == vault_id,
        )
    )
    db.commit()
