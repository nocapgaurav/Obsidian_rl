"""Vault items, search, tags, and bookmarks API endpoints."""

from __future__ import annotations

import re
from collections import Counter
from typing import Any, Iterable, Optional

import yaml

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_active_vault_id, get_db
from app.models.vault import Bookmark, BookmarkGroup, VaultItem
from app.schemas.bases import (
    BaseFiltersOp,
    BasePatchRequest,
    BaseSetDisplayNameOp,
    BaseTransformRequest,
    BaseTransformResponse,
    BaseViewColumnsOp,
    BaseViewFiltersOp,
    BaseViewGroupByDirectionOp,
    BaseViewGroupByOp,
    BaseViewLimitOp,
    BaseViewSortOp,
)
from app.schemas.vault import (
    BookmarkCreate,
    BookmarkGroupCreate,
    BookmarkGroupSchema,
    BookmarkGroupUpdate,
    BookmarkSchema,
    BookmarkUpdate,
    BookmarksResponse,
    GraphLink,
    GraphNode,
    GraphResponse,
    PropertiesPatchRequest,
    SearchResultSchema,
    VaultItemCreate,
    VaultItemDetailSchema,
    VaultItemSchema,
    VaultItemUpdate,
)
from app.services.bases_write import (
    set_display_name as bases_set_display_name,
    update_filters as bases_update_filters,
    update_view_columns as bases_update_view_columns,
    update_view_filter as bases_update_view_filter,
    update_view_group_by as bases_update_view_group_by,
    update_view_group_by_direction as bases_update_view_group_by_direction,
    update_view_limit as bases_update_view_limit,
    update_view_sort as bases_update_view_sort,
)
from app.services.frontmatter import update_properties

# Matches the leading `---\n…\n---` frontmatter block. Capture group 1 is the
# raw YAML text — we line-scan it directly rather than parsing, so values that
# aren't valid YAML (e.g. `loc: [[Kyoto]] [[Japan]]`, which yaml.safe_load
# would reject as a nested flow sequence) still match. Obsidian uses the same
# line-based matching inside frontmatter.
_FRONTMATTER_BLOCK_RE = re.compile(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?")

router = APIRouter(tags=["vault"])

_EXT_BY_KIND: dict[str, str] = {
    "folder": "",
    "markdown": ".md",
    "canvas": ".canvas",
    "base": ".base",
}

# Inline `#tag` tokens. Must not match `# heading` (heading needs a space after #).
# Allowed chars: alphanumerics, `-`, `_`, `/` (nested tags).
_TAG_RE = re.compile(r"(?<![\w/])#([A-Za-z][\w\-/]*)")

# Leading `---\n…\n---` YAML frontmatter block. Same pattern bases.py uses;
# duplicated here so the tag aggregator doesn't drag in the bases module.
_FRONTMATTER_RE = re.compile(r"^---\r?\n([\s\S]*?)\r?\n---\r?\n?")

# `[[wiki|alias]]` and `[md text](target)` link syntax.
_WIKILINK_RE = re.compile(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]")
_MDLINK_RE = re.compile(r"(?<!\!)\[([^\]]+)\]\(([^)\s]+)\)")
# Obsidian `.base` files reference notes via `link("Name")` filter calls.
_BASE_LINK_RE = re.compile(r'\blink\(\s*"([^"]+)"\s*\)')


# Where the on-disk vault lives — the directory git tracks. Every content
# mutation goes through `_mirror_content_to_disk` so the file git tracks
# actually reflects user edits. Without this, canvas drag-and-drop and
# every markdown edit only update the opaque SQLite blob — pushing
# `data.db` "works" but produces unreviewable diffs and silently
# overwrites collaborators' local DBs on pull. Mirroring to the on-disk
# file gives git a readable JSON / markdown diff to ship and merge.
import logging  # noqa: E402  — local to keep top imports stable
from pathlib import Path  # noqa: E402
from app.config import settings  # noqa: E402

_VAULT_DISK_ROOT: Path = settings.database_path.parent / "vault"
_disk_mirror_logger = logging.getLogger("rl_obsidian.disk_mirror")


def _safe_resolve_in_vault(rel_path: str) -> Path | None:
    """Resolve `rel_path` inside the on-disk vault root, returning None
    when the path is empty / traversal-suspicious / escapes the root."""
    if not rel_path:
        return None
    if rel_path.startswith("/") or ".." in Path(rel_path).parts:
        _disk_mirror_logger.warning("skipping suspicious vault path: %r", rel_path)
        return None
    target = (_VAULT_DISK_ROOT / rel_path).resolve()
    root_resolved = _VAULT_DISK_ROOT.resolve()
    if root_resolved not in target.parents and target != root_resolved:
        _disk_mirror_logger.warning("vault path escapes root: %r", rel_path)
        return None
    return target


def _mirror_content_to_disk(rel_path: str, kind: str, content: str) -> None:
    """Mirror the DB content write to the on-disk vault file.

    Any disk-side failure is LOGGED loudly (no silent drops) but doesn't
    fail the request — the DB stays the authoritative source of truth so
    user edits are never lost even when the on-disk vault is missing or
    read-only (CI containers, sandboxed installs, etc.).
    """
    if kind == "folder":
        return
    target = _safe_resolve_in_vault(rel_path)
    if target is None:
        return
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
    except Exception as exc:
        _disk_mirror_logger.exception(
            "failed to mirror vault content to disk (path=%r): %s",
            rel_path,
            exc,
        )


def _mirror_folder_to_disk(rel_path: str) -> None:
    """Create the directory mirroring a freshly-created folder row."""
    target = _safe_resolve_in_vault(rel_path)
    if target is None:
        return
    try:
        target.mkdir(parents=True, exist_ok=True)
    except Exception as exc:
        _disk_mirror_logger.exception(
            "failed to create vault folder on disk (path=%r): %s", rel_path, exc
        )


def _mirror_rename_on_disk(old_rel: str, new_rel: str) -> None:
    """Move/rename the on-disk file or directory when a DB row's path
    changes (rename OR move)."""
    if old_rel == new_rel:
        return
    src = _safe_resolve_in_vault(old_rel)
    dst = _safe_resolve_in_vault(new_rel)
    if src is None or dst is None:
        return
    if not src.exists():
        return
    try:
        dst.parent.mkdir(parents=True, exist_ok=True)
        src.rename(dst)
    except Exception as exc:
        _disk_mirror_logger.exception(
            "failed to rename vault path on disk (%r → %r): %s",
            old_rel,
            new_rel,
            exc,
        )


def _mirror_delete_on_disk(rel_path: str) -> None:
    """Remove the on-disk file or directory when a DB row is deleted."""
    target = _safe_resolve_in_vault(rel_path)
    if target is None or not target.exists():
        return
    try:
        if target.is_dir():
            import shutil

            shutil.rmtree(target)
        else:
            target.unlink()
    except Exception as exc:
        _disk_mirror_logger.exception(
            "failed to delete vault path from disk (path=%r): %s", rel_path, exc
        )


def _compose_path(parent_path: str, name: str, kind: str) -> str:
    ext = _EXT_BY_KIND.get(kind, "")
    filename = f"{name}{ext}"
    return f"{parent_path}/{filename}" if parent_path else filename


def _allocate_unique(
    db: Session, base_name: str, parent_path: str, kind: str, vault_id: int
) -> tuple[str, str]:
    candidate_name = base_name
    suffix = 0
    while True:
        candidate_path = _compose_path(parent_path, candidate_name, kind)
        exists = (
            db.execute(
                select(VaultItem.id).where(
                    VaultItem.path == candidate_path,
                    VaultItem.vault_id == vault_id,
                )
            )
            .scalar_one_or_none()
        )
        if exists is None:
            return candidate_name, candidate_path
        suffix += 1
        candidate_name = f"{base_name} {suffix}"


def _extract_tags(content: Optional[str]) -> set[str]:
    """All tags referenced by a note. Includes both inline `#tag` tokens in
    the body AND frontmatter `tags:` entries. Many Obsidian vaults
    (kepano's included) only declare tags in frontmatter; the inline-only
    scan returned an empty set for those notes, which broke the tag-panel
    counts and the bases-filter autocomplete. Leading `#` is stripped from
    frontmatter entries — Obsidian accepts `tags: ["#foo"]` and `tags:
    ["foo"]` interchangeably, but we want a canonical key."""
    if not content:
        return set()
    tags: set[str] = {m.group(1) for m in _TAG_RE.finditer(content)}

    m = _FRONTMATTER_RE.match(content)
    if m:
        try:
            front = yaml.safe_load(m.group(1))
        except yaml.YAMLError:
            front = None
        if isinstance(front, dict):
            raw_tags: Any = front.get("tags")
            if isinstance(raw_tags, list):
                for t in raw_tags:
                    if isinstance(t, str):
                        bare = t.lstrip("#").strip()
                        if bare:
                            tags.add(bare)
            elif isinstance(raw_tags, str):
                bare = raw_tags.lstrip("#").strip()
                if bare:
                    tags.add(bare)
    return tags


def _extract_outgoing_names(
    content: Optional[str], kind: Optional[str] = None
) -> set[str]:
    """Return every linked-name referenced by a piece of content.

    Supports:
      - `[[Note]]`, `[[Note|alias]]`, `![[Note]]` embeds
      - `[[Note#Heading]]` and `[[Note^block]]` (heading/block parts stripped —
        they target a section within a note, not a separate note)
      - `[text](file-target)` (external `http(s)://` URLs skipped)
      - For `.base` files: `link("Note")` calls inside view filters

    Returned names may include extensions (e.g. `Books.base`,
    `Untitled.canvas`); the caller resolves them via the same lookup table
    that registers both bare and extension-qualified keys.
    """
    if not content:
        return set()
    names: set[str] = set()
    for m in _WIKILINK_RE.finditer(content):
        name = m.group(1).strip()
        # Strip heading (#) and block (^) refs — `[[Books.base#Author]]`
        # targets `Books.base`, not a separate note called "Books.base#Author".
        for sep in ("#", "^"):
            if sep in name:
                name = name.split(sep, 1)[0].strip()
        if name:
            names.add(name)
    for m in _MDLINK_RE.finditer(content):
        target = m.group(2).strip()
        if target.startswith("http://") or target.startswith("https://"):
            continue
        # URL-decode and strip file extension to recover the vault name.
        last = target.rsplit("/", 1)[-1]
        try:
            from urllib.parse import unquote
            last = unquote(last)
        except Exception:
            pass
        if "." in last:
            last = last.rsplit(".", 1)[0]
        if last:
            names.add(last)
    if kind == "base":
        for m in _BASE_LINK_RE.finditer(content):
            target = m.group(1).strip()
            if target:
                names.add(target)
    return names


def _link_keys(item: VaultItem) -> set[str]:
    """All lowercase names a wikilink could use to reference this item.

    For `Books.md` (kind=markdown, name="Books"): {"books", "books.md"}.
    For `Books.base` (kind=base, name="Books"): {"books", "books.base"}.

    This lets `[[Books]]` resolve to the markdown note while `[[Books.base]]`
    resolves to the base view of the same dataset.
    """
    keys = {item.name.lower()}
    basename = item.path.rsplit("/", 1)[-1].lower()
    keys.add(basename)
    return keys


@router.get("/vault/items", response_model=list[VaultItemSchema])
def list_vault_items(
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[VaultItem]:
    stmt = (
        select(VaultItem)
        .where(VaultItem.vault_id == active_vault_id)
        .order_by(
            func.lower(VaultItem.parent_path).asc(),
            (VaultItem.kind != "folder").asc(),
            func.lower(VaultItem.name).asc(),
            VaultItem.kind.asc(),
        )
    )
    return list(db.execute(stmt).scalars().all())


@router.get("/vault/items/{item_id}", response_model=VaultItemDetailSchema)
def get_vault_item(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> VaultItem:
    item = db.get(VaultItem, item_id)
    if item is None or item.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Vault item not found")
    return item


@router.post(
    "/vault/items",
    response_model=VaultItemDetailSchema,
    status_code=status.HTTP_201_CREATED,
)
def create_vault_item(
    payload: VaultItemCreate,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> VaultItem:
    if payload.kind not in _EXT_BY_KIND:
        raise HTTPException(status_code=422, detail=f"Unknown kind: {payload.kind}")

    parent_path = payload.parent_path or ""
    if parent_path:
        parent = (
            db.execute(
                select(VaultItem).where(
                    VaultItem.path == parent_path,
                    VaultItem.vault_id == active_vault_id,
                )
            )
            .scalar_one_or_none()
        )
        if parent is None or parent.kind != "folder":
            raise HTTPException(status_code=400, detail="Parent folder not found")

    default_name = "Untitled"
    base_name = (payload.name or default_name).strip() or default_name

    # Initial content per kind:
    #   markdown → empty string (user just starts typing)
    #   base     → minimal YAML so `parseBaseFile` finds a default table view
    #              and renders a one-column listing of every file in the
    #              vault. Matches Obsidian's "new base" behavior — without
    #              this, the BasesView would parse `views: []` and render
    #              nothing at all.
    #   canvas   → null; CanvasView has its own bootstrap path
    if payload.kind == "markdown":
        initial_content: str | None = ""
    elif payload.kind == "base":
        initial_content = (
            "views:\n"
            "  - type: table\n"
            "    name: Table\n"
            "    order:\n"
            "      - file.name\n"
        )
    else:
        initial_content = None

    # Re-allocate + retry on IntegrityError to handle the race where two concurrent
    # creates pick the same suffix between _allocate_unique and commit.
    for _ in range(3):
        name, path = _allocate_unique(
            db, base_name, parent_path, payload.kind, active_vault_id
        )
        item = VaultItem(
            vault_id=active_vault_id,
            path=path,
            name=name,
            parent_path=parent_path,
            kind=payload.kind,
            content=initial_content,
        )
        db.add(item)
        try:
            db.commit()
            db.refresh(item)
            # Mirror the new row to disk so git tracks it from day one.
            if item.kind == "folder":
                _mirror_folder_to_disk(item.path)
            else:
                _mirror_content_to_disk(item.path, item.kind, initial_content or "")
            return item
        except IntegrityError:
            db.rollback()
    raise HTTPException(status_code=409, detail="Could not allocate a unique path")


@router.patch("/vault/items/{item_id}", response_model=VaultItemDetailSchema)
def update_vault_item(
    item_id: int,
    payload: VaultItemUpdate,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> VaultItem:
    """Patch name and/or content. Renames re-derive `path` and check for collisions."""
    item = db.get(VaultItem, item_id)
    if item is None or item.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Vault item not found")

    # Snapshot the pre-mutation path so we can mirror rename / move
    # to disk after the DB commit lands.
    original_disk_path = item.path
    fields = payload.model_dump(exclude_unset=True)
    if "content" in fields:
        item.content = fields["content"]
    if "name" in fields:
        new_name = (fields["name"] or "").strip()
        if not new_name:
            raise HTTPException(status_code=422, detail="Name must not be empty")
        if new_name != item.name:
            old_path = item.path
            new_path = _compose_path(item.parent_path, new_name, item.kind)
            clash = (
                db.execute(
                    select(VaultItem.id).where(
                        VaultItem.path == new_path,
                        VaultItem.id != item.id,
                        VaultItem.vault_id == active_vault_id,
                    )
                ).scalar_one_or_none()
            )
            if clash is not None:
                raise HTTPException(status_code=409, detail="A file with that name already exists")
            item.name = new_name
            item.path = new_path
            # Folder rename: also rewrite every descendant's path/parent_path
            # so the hierarchy stays consistent. We do this in the same
            # transaction as the parent update; the commit below covers both.
            if item.kind == "folder":
                old_prefix = old_path + "/"
                descendants = (
                    db.execute(
                        select(VaultItem).where(
                            VaultItem.path.like(f"{old_path}/%"),
                            VaultItem.id != item.id,
                            VaultItem.vault_id == active_vault_id,
                        )
                    ).scalars().all()
                )
                for d in descendants:
                    if d.path.startswith(old_prefix):
                        d.path = new_path + "/" + d.path[len(old_prefix):]
                    if d.parent_path == old_path:
                        d.parent_path = new_path
                    elif d.parent_path.startswith(old_prefix):
                        d.parent_path = new_path + "/" + d.parent_path[len(old_prefix):]

    if "parent_path" in fields:
        # Move to a different folder. "" = vault root. Validate the target
        # exists (root always does), reject moving a folder into itself or
        # one of its descendants, then rewrite path + cascade to descendants.
        new_parent = (fields["parent_path"] or "").strip().strip("/")
        if new_parent != item.parent_path:
            if new_parent:
                parent = (
                    db.execute(
                        select(VaultItem).where(
                            VaultItem.path == new_parent,
                            VaultItem.vault_id == active_vault_id,
                        )
                    )
                    .scalar_one_or_none()
                )
                if parent is None or parent.kind != "folder":
                    raise HTTPException(status_code=400, detail="Target folder not found")
                if item.kind == "folder" and (
                    new_parent == item.path or new_parent.startswith(item.path + "/")
                ):
                    raise HTTPException(
                        status_code=400,
                        detail="Cannot move a folder into itself or its descendants",
                    )
            old_path = item.path
            naive_new_path = _compose_path(new_parent, item.name, item.kind)
            clash = (
                db.execute(
                    select(VaultItem.id).where(
                        VaultItem.path == naive_new_path,
                        VaultItem.id != item.id,
                        VaultItem.vault_id == active_vault_id,
                    )
                ).scalar_one_or_none()
            )
            # If the target folder already has an item with the same path,
            # auto-allocate a unique name with a numeric suffix (the same
            # logic the create flow uses via `_allocate_unique`) instead
            # of rejecting the move outright. Matches real Obsidian's
            # behavior — moving "Foo.md" into a folder that already has
            # "Foo.md" produces "Foo 1.md" rather than a failure.
            if clash is not None:
                new_name, new_path = _allocate_unique(
                    db, item.name, new_parent, item.kind, active_vault_id
                )
                item.name = new_name
            else:
                new_path = naive_new_path
            item.parent_path = new_parent
            item.path = new_path
            if item.kind == "folder":
                old_prefix = old_path + "/"
                descendants = (
                    db.execute(
                        select(VaultItem).where(
                            VaultItem.path.like(f"{old_path}/%"),
                            VaultItem.id != item.id,
                            VaultItem.vault_id == active_vault_id,
                        )
                    ).scalars().all()
                )
                for d in descendants:
                    if d.path.startswith(old_prefix):
                        d.path = new_path + "/" + d.path[len(old_prefix):]
                    if d.parent_path == old_path:
                        d.parent_path = new_path
                    elif d.parent_path.startswith(old_prefix):
                        d.parent_path = new_path + "/" + d.parent_path[len(old_prefix):]

    db.commit()
    db.refresh(item)
    # Mirror rename/move first (so the new content lands on the
    # renamed file, not the old one), then re-write content if it
    # changed in the same PATCH.
    if original_disk_path != item.path:
        _mirror_rename_on_disk(original_disk_path, item.path)
    if "content" in fields:
        _mirror_content_to_disk(item.path, item.kind, fields["content"] or "")
    return item


@router.patch(
    "/vault/items/{item_id}/properties",
    response_model=VaultItemDetailSchema,
)
def patch_vault_item_properties(
    item_id: int,
    payload: PropertiesPatchRequest,
    db: Session = Depends(get_db),
) -> VaultItem:
    """Mutate YAML frontmatter properties on a markdown note.

    Preserves comments, key order, quote style, and the note body. Apply
    operations in the order: remove → rename → set. Returns the updated
    item with new content. Per-row update is safe with the dbchangelog
    audit triggers.
    """
    item = db.get(VaultItem, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Vault item not found")
    if item.kind != "markdown":
        raise HTTPException(
            status_code=400,
            detail="Properties can only be edited on markdown notes",
        )

    if not (payload.set or payload.remove or payload.rename):
        # No-op request — return current state without touching the DB
        # (avoids spurious audit-log entries).
        return item

    try:
        new_content = update_properties(
            item.content or "",
            set_=payload.set,
            remove=payload.remove,
            rename=payload.rename,
        )
    except ValueError as exc:
        # rename target collision — caller asked for an impossible change.
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if new_content == (item.content or ""):
        # The mutation was a true no-op (e.g. setting a key to its existing
        # value). Skip the DB write to keep the audit log clean.
        return item

    item.content = new_content
    _mirror_content_to_disk(item.path, item.kind, new_content)
    db.commit()
    db.refresh(item)
    return item


@router.patch(
    "/vault/items/{item_id}/base",
    response_model=VaultItemDetailSchema,
)
def patch_vault_item_base(
    item_id: int,
    payload: BasePatchRequest,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> VaultItem:
    """Apply a structured toolbar operation to a `.base` file's YAML.

    Preserves comments, key ordering, and unrelated keys via ruamel.yaml
    round-trip mode (see services/bases_write.py).

    Optimistic concurrency: if `expected_updated_at` is provided and the
    row's current `updated_at` differs, returns 409 so two concurrent
    tabs / editors don't silently overwrite each other. Clients are
    expected to refetch on 409 and retry with the fresh timestamp.
    """
    item = db.get(VaultItem, item_id)
    if item is None or item.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Vault item not found")
    if item.kind != "base":
        raise HTTPException(
            status_code=400,
            detail="This endpoint only operates on .base files",
        )

    # Optimistic-concurrency check. We compare with a small tolerance because
    # SQLite's microsecond precision sometimes round-trips slightly differently
    # through JSON; an exact match should still be the common case.
    if payload.expected_updated_at is not None:
        # Both sides are naive UTC; compare as-is.
        current = item.updated_at.replace(microsecond=item.updated_at.microsecond)
        expected = payload.expected_updated_at.replace(tzinfo=None)
        if current != expected:
            raise HTTPException(
                status_code=409,
                detail="Base file changed since you opened it; reload and retry",
            )

    op = payload.op
    content = item.content or ""

    try:
        if isinstance(op, BaseFiltersOp):
            new_content = bases_update_filters(
                content,
                conjunction=op.conjunction,
                clauses=list(op.clauses),
            )
        elif isinstance(op, BaseViewFiltersOp):
            new_content = bases_update_view_filter(
                content,
                view_name=op.view_name,
                conjunction=op.conjunction,
                clauses=list(op.clauses),
            )
        elif isinstance(op, BaseViewSortOp):
            new_content = bases_update_view_sort(
                content,
                view_name=op.view_name,
                sort=[s.model_dump() for s in op.sort],
            )
        elif isinstance(op, BaseViewColumnsOp):
            new_content = bases_update_view_columns(
                content,
                view_name=op.view_name,
                order=list(op.order),
            )
        elif isinstance(op, BaseViewLimitOp):
            new_content = bases_update_view_limit(
                content,
                view_name=op.view_name,
                limit=op.limit,
            )
        elif isinstance(op, BaseViewGroupByOp):
            new_content = bases_update_view_group_by(
                content,
                view_name=op.view_name,
                group_by=op.group_by,
            )
        elif isinstance(op, BaseViewGroupByDirectionOp):
            new_content = bases_update_view_group_by_direction(
                content,
                view_name=op.view_name,
                direction=op.direction,
            )
        elif isinstance(op, BaseSetDisplayNameOp):
            new_content = bases_set_display_name(
                content,
                key=op.key,
                name=op.name,
            )
        else:  # pragma: no cover — Pydantic should reject anything else
            raise HTTPException(status_code=422, detail=f"Unknown op type: {op.type}")
    except ValueError as exc:
        # E.g. unknown view name, malformed sort entry.
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if new_content == content:
        # True no-op (e.g. setting sort to its existing value). Skip the
        # write so the audit log stays clean and the ETag doesn't bump.
        return item

    item.content = new_content
    _mirror_content_to_disk(item.path, item.kind, new_content)
    db.commit()
    db.refresh(item)
    return item


@router.post(
    "/bases/transform",
    response_model=BaseTransformResponse,
)
def transform_base_yaml(payload: BaseTransformRequest) -> BaseTransformResponse:
    """Pure YAML transform endpoint for inline ```base``` blocks.

    Inline base blocks live inside a markdown note's body — there's no
    standalone ``.base`` file row, so the existing ``PATCH /vault/items/
    {id}/base`` flow doesn't apply. This endpoint reuses the same op
    handlers from ``services/bases_write.py`` but skips the DB write:
    the frontend takes the returned content and pastes it back into the
    ProseMirror code_block. No item lookup, no concurrency check.
    """
    op = payload.op
    content = payload.content
    try:
        if isinstance(op, BaseFiltersOp):
            new_content = bases_update_filters(
                content,
                conjunction=op.conjunction,
                clauses=list(op.clauses),
            )
        elif isinstance(op, BaseViewFiltersOp):
            new_content = bases_update_view_filter(
                content,
                view_name=op.view_name,
                conjunction=op.conjunction,
                clauses=list(op.clauses),
            )
        elif isinstance(op, BaseViewSortOp):
            new_content = bases_update_view_sort(
                content,
                view_name=op.view_name,
                sort=[s.model_dump() for s in op.sort],
            )
        elif isinstance(op, BaseViewColumnsOp):
            new_content = bases_update_view_columns(
                content,
                view_name=op.view_name,
                order=list(op.order),
            )
        elif isinstance(op, BaseViewLimitOp):
            new_content = bases_update_view_limit(
                content,
                view_name=op.view_name,
                limit=op.limit,
            )
        elif isinstance(op, BaseViewGroupByOp):
            new_content = bases_update_view_group_by(
                content,
                view_name=op.view_name,
                group_by=op.group_by,
            )
        elif isinstance(op, BaseViewGroupByDirectionOp):
            new_content = bases_update_view_group_by_direction(
                content,
                view_name=op.view_name,
                direction=op.direction,
            )
        elif isinstance(op, BaseSetDisplayNameOp):
            new_content = bases_set_display_name(
                content,
                key=op.key,
                name=op.name,
            )
        else:  # pragma: no cover — Pydantic discriminator should reject
            raise HTTPException(
                status_code=422, detail=f"Unknown op type: {op.type}"
            )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return BaseTransformResponse(content=new_content)


@router.delete("/vault/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vault_item(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> Response:
    """Delete a vault item. Folders cascade — every descendant (anything
    whose path is under `folder/`) is removed in the same transaction.

    Why per-row deletes instead of a single bulk `DELETE ... WHERE id IN (..)`:
    the project installs `AFTER INSERT/UPDATE/DELETE` audit triggers on every
    tracked table (see `scripts/generate_dbchangelog_triggers.py`). Those
    triggers insert one row into `dbchangelog` per affected row, and several
    of the trigger columns are evaluated *within the same SQL statement*
    (notably `order_executed` via `(SELECT MAX(order_executed) + 1 FROM
    dbchangelog)` and `change_id` which embeds `strftime('%s%f','now')`).
    For a bulk multi-row DELETE, SQLite caches the subquery result for the
    whole statement, so every trigger fire sees the same MAX — they all
    insert with identical `order_executed`, and timestamps can also collide.
    The unique constraint on `dbchangelog.change_id` then trips an
    IntegrityError → 500. Issuing one DELETE per row keeps each trigger
    invocation in its own statement, so the audit log stays consistent.

    Bookmarks: the `bookmarks.vault_item_id` FK is declared
    `ON DELETE CASCADE`, but SQLite doesn't enforce it without
    `PRAGMA foreign_keys = ON` (which this project doesn't set globally —
    see the comment on `delete_bookmark_group`). So we delete bookmarks
    explicitly first, mirroring that endpoint's portable pattern.
    """
    item = db.get(VaultItem, item_id)
    if item is None or item.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Vault item not found")

    try:
        # Collect descendants for folders. Load as full ORM objects so
        # `db.delete(d)` below flushes one DELETE per row.
        to_delete: list[VaultItem] = [item]
        if item.kind == "folder":
            descendants = (
                db.execute(
                    select(VaultItem).where(
                        VaultItem.path.like(f"{item.path}/%"),
                        VaultItem.vault_id == active_vault_id,
                    )
                ).scalars().all()
            )
            to_delete.extend(descendants)
        # Snapshot paths now (ORM objects are about to be deleted, so
        # `.path` access after `db.delete` becomes unsafe).
        disk_paths_to_remove = [v.path for v in to_delete if v.path]

        # 1. Bookmarks first — per-row so each AFTER DELETE trigger fires in
        #    its own statement (audit log stays unique).
        doomed_ids = [v.id for v in to_delete]
        bookmarks = (
            db.execute(
                select(Bookmark).where(Bookmark.vault_item_id.in_(doomed_ids))
            ).scalars().all()
        )
        for b in bookmarks:
            db.delete(b)

        # 2. Items — deepest paths first so a parent never disappears before
        #    its child (cosmetic for the audit log, harmless either way).
        to_delete.sort(key=lambda v: -len(v.path))
        for v in to_delete:
            db.delete(v)

        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        # Surface the real exception in the response body instead of an
        # opaque 500 — makes diagnosis from the browser dev console possible.
        db.rollback()
        import traceback as _tb
        _tb.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"Delete failed ({type(exc).__name__}): {exc}",
        ) from exc

    # DB commit succeeded — sweep the on-disk vault next.
    for p in disk_paths_to_remove:
        _mirror_delete_on_disk(p)

    return Response(status_code=status.HTTP_204_NO_CONTENT)


class TagSchema(BaseModel):
    name: str
    count: int


@router.get("/tags", response_model=list[TagSchema])
def list_tags(
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[TagSchema]:
    """Return every `#tag` referenced inside markdown notes, with usage counts."""
    counter: Counter[str] = Counter()
    rows: Iterable[VaultItem] = db.execute(
        select(VaultItem).where(
            VaultItem.kind == "markdown",
            VaultItem.content.is_not(None),
            VaultItem.vault_id == active_vault_id,
        )
    ).scalars()
    for row in rows:
        for tag in _extract_tags(row.content):
            counter[tag] += 1
    return [TagSchema(name=name, count=count) for name, count in sorted(counter.items())]


def _build_snippet(
    content: Optional[str], needle: str, *, match_case: bool, radius: int = 60
) -> Optional[str]:
    if not content or not needle:
        return None
    if match_case:
        idx = content.find(needle)
    else:
        idx = content.lower().find(needle.lower())
    if idx < 0:
        return None
    start = max(0, idx - radius)
    end = min(len(content), idx + len(needle) + radius)
    snippet = content[start:end].replace("\n", " ").strip()
    if start > 0:
        snippet = f"…{snippet}"
    if end < len(content):
        snippet = f"{snippet}…"
    return snippet


def _matches(haystack: Optional[str], needle: str, match_case: bool) -> bool:
    if haystack is None:
        return False
    if match_case:
        return needle in haystack
    return needle.lower() in haystack.lower()


def _strip_quotes(s: str) -> str:
    """Strip a single matching pair of `"` or `'` from the ends of `s`.

    Obsidian's `["foo"]` is exact-match syntax for the property key — the quotes
    are query-syntax and must be stripped before we look the key up in the
    parsed YAML. Bare `[foo]` and `['foo']` should behave identically.
    """
    s = s.strip()
    if len(s) >= 2 and (
        (s[0] == '"' and s[-1] == '"') or (s[0] == "'" and s[-1] == "'")
    ):
        return s[1:-1]
    return s


def _parse_token(query: str) -> tuple[Optional[str], str]:
    """Return (token, remainder). Tokens are the leading prefix before `:` or `]`."""
    query = query.lstrip()
    for token in ("path:", "file:", "tag:", "line:", "section:"):
        if query.lower().startswith(token):
            return token, query[len(token):].strip()
    if query.startswith("[") and "]" in query:
        end = query.index("]")
        inner = _strip_quotes(query[1:end])
        return f"[{inner}]", query[end + 1:].strip()
    return None, query


def _frontmatter_property_match(
    content: Optional[str], prop_name: str, match_case: bool
) -> Optional[tuple[str, str]]:
    """Return `(raw_line, value_text)` for the first frontmatter line whose
    key matches `prop_name`, else `None`.

    Constraints (mirrors Obsidian):
    - Only the leading `---\\n…\\n---` block counts; body matches don't.
    - Property-key match is case-insensitive unless `match_case=True`.
    - Value text is whatever the user wrote after `:` (trimmed), preserving
      the exact form — `null`, `[[Kyoto]] [[Japan]]`, empty, etc.
    - For block-style values (`tags:\\n  - work`) the matched line is just
      `tags:` with empty value text; the list items aren't surfaced because
      that's what fits inside one snippet row.
    """
    if not content:
        return None
    m = _FRONTMATTER_BLOCK_RE.match(content)
    if not m:
        return None
    block = m.group(1)
    target = prop_name if match_case else prop_name.lower()
    flags = 0 if match_case else re.IGNORECASE
    key_re = re.compile(rf"^(\s*)({re.escape(prop_name)})\s*:\s*(.*)$", flags)
    for line in block.splitlines():
        lm = key_re.match(line)
        if lm and (lm.group(2) if match_case else lm.group(2).lower()) == target:
            # Strip leading indentation so the snippet sits flush — matches
            # Obsidian's rendering. Trailing whitespace also stripped.
            raw = f"{lm.group(2)}: {lm.group(3).rstrip()}".rstrip()
            # When the value is empty, Obsidian shows just `key:`. The
            # rstrip above already drops the trailing space.
            return raw, lm.group(3).strip()
    return None


@router.get("/search", response_model=list[SearchResultSchema])
def search_vault(
    q: str = Query(default="", description="Query string"),
    match_case: bool = Query(default=False),
    limit: int = Query(default=500, ge=1, le=2000),
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[SearchResultSchema]:
    """Token-aware search. Supports `path:`, `file:`, `tag:`, `line:`, `section:`, `[prop]`."""
    raw = q.strip()
    if not raw:
        return []

    token, remainder = _parse_token(raw)

    # All non-folder items in the active vault are eligible.
    rows: list[VaultItem] = list(
        db.execute(
            select(VaultItem).where(
                VaultItem.kind != "folder",
                VaultItem.vault_id == active_vault_id,
            )
        ).scalars()
    )

    results: list[SearchResultSchema] = []

    def _push(item: VaultItem, snippet_source: Optional[str], needle: str) -> None:
        results.append(
            SearchResultSchema(
                id=item.id,
                path=item.path,
                name=item.name,
                kind=item.kind,  # type: ignore[arg-type]
                snippet=_build_snippet(snippet_source, needle, match_case=match_case),
                created_at=item.created_at,
                updated_at=item.updated_at,
            )
        )

    if token == "path:":
        for r in rows:
            if _matches(r.path, remainder, match_case):
                _push(r, r.path, remainder)
    elif token == "file:":
        for r in rows:
            if _matches(r.name, remainder, match_case):
                _push(r, r.name, remainder)
    elif token == "tag:":
        tag = remainder.lstrip("#").strip()
        if tag:
            # `tag:#parent` should also match notes that only have nested
            # children like `#parent/child` — matches Obsidian's hierarchical
            # tag search behavior.
            for r in rows:
                tags_in_doc = _extract_tags(r.content)
                if match_case:
                    prefix = tag + "/"
                    hit = tag in tags_in_doc or any(
                        t.startswith(prefix) for t in tags_in_doc
                    )
                else:
                    tag_lc = tag.lower()
                    prefix_lc = tag_lc + "/"
                    doc_tags_lc = {t.lower() for t in tags_in_doc}
                    hit = tag_lc in doc_tags_lc or any(
                        t.startswith(prefix_lc) for t in doc_tags_lc
                    )
                if hit:
                    _push(r, r.content, f"#{tag}")
    elif token == "line:":
        keywords = [w for w in remainder.split() if w]
        if keywords:
            for r in rows:
                content = r.content or ""
                for line in content.splitlines():
                    haystack = line if match_case else line.lower()
                    needles = keywords if match_case else [k.lower() for k in keywords]
                    if all(n in haystack for n in needles):
                        _push(r, line, keywords[0])
                        break
    elif token == "section:":
        keywords = [w for w in remainder.split() if w]
        if keywords:
            for r in rows:
                content = r.content or ""
                sections = re.split(r"(?m)^#{1,6} .*$", content)
                for section in sections:
                    haystack = section if match_case else section.lower()
                    needles = keywords if match_case else [k.lower() for k in keywords]
                    if all(n in haystack for n in needles):
                        _push(r, section, keywords[0])
                        break
    elif token and token.startswith("[") and token.endswith("]"):
        # Property search — frontmatter block only. We line-scan the raw YAML
        # rather than parsing it so values like `loc: [[Kyoto]] [[Japan]]`
        # still match even though they aren't valid YAML.
        prop_name = token[1:-1].strip()
        prop_value = _strip_quotes(remainder)
        if prop_name:
            for r in rows:
                prop_hit = _frontmatter_property_match(r.content, prop_name, match_case)
                if prop_hit is None:
                    continue
                raw_line, value_text = prop_hit
                if prop_value and not _matches(value_text, prop_value, match_case):
                    continue
                results.append(
                    SearchResultSchema(
                        id=r.id,
                        path=r.path,
                        name=r.name,
                        kind=r.kind,  # type: ignore[arg-type]
                        snippet=raw_line,
                        created_at=r.created_at,
                        updated_at=r.updated_at,
                    )
                )
    else:
        # Plain text: name OR content.
        needle = raw
        if match_case:
            for r in rows:
                if needle in r.name or (r.content and needle in r.content):
                    _push(r, r.content or r.name, needle)
        else:
            needle_lc = needle.lower()
            for r in rows:
                if needle_lc in r.name.lower() or (r.content and needle_lc in r.content.lower()):
                    _push(r, r.content or r.name, needle)

    results.sort(key=lambda r: r.name.lower())
    return results[:limit]


@router.get("/backlinks/{item_id}", response_model=list[SearchResultSchema])
def backlinks_for(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[SearchResultSchema]:
    """Files whose content references this item by name."""
    target = db.get(VaultItem, item_id)
    if target is None or target.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Vault item not found")
    # `.base` files reference notes via `link("Name")` filters, so include
    # them as potential backlink sources alongside markdown notes.
    rows = list(
        db.execute(
            select(VaultItem).where(
                VaultItem.kind.in_(("markdown", "base")),
                VaultItem.id != item_id,
                VaultItem.content.is_not(None),
                VaultItem.vault_id == active_vault_id,
            )
        ).scalars()
    )
    results: list[SearchResultSchema] = []
    target_keys = _link_keys(target)
    for r in rows:
        names = _extract_outgoing_names(r.content, r.kind)
        if not any(n.lower() in target_keys for n in names):
            continue
        results.append(
            SearchResultSchema(
                id=r.id,
                path=r.path,
                name=r.name,
                kind=r.kind,  # type: ignore[arg-type]
                snippet=_build_snippet(r.content, target.name, match_case=False),
                created_at=r.created_at,
                updated_at=r.updated_at,
            )
        )
    results.sort(key=lambda r: r.name.lower())
    return results


@router.get("/outgoing/{item_id}", response_model=list[SearchResultSchema])
def outgoing_for(
    item_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> list[SearchResultSchema]:
    """Items that the given item links to via `[[…]]` or `[text](file)`."""
    item = db.get(VaultItem, item_id)
    if (
        item is None
        or item.vault_id != active_vault_id
        or item.kind != "markdown"
        or not item.content
    ):
        return []
    names = _extract_outgoing_names(item.content, item.kind)
    if not names:
        return []
    # Match by full lookup keys (bare name *and* basename-with-extension) so
    # links like `[[Books.base]]` resolve to the base file even though its
    # stored `name` column is the bare "Books".
    names_lower = {n.lower() for n in names}
    rows = list(
        db.execute(
            select(VaultItem).where(
                VaultItem.kind != "folder",
                VaultItem.name.in_(names),
                VaultItem.vault_id == active_vault_id,
            )
        ).scalars()
    )
    seen: set[int] = set()
    out: list[SearchResultSchema] = []
    for r in rows:
        if r.id == item.id or r.id in seen:
            continue
        if not (_link_keys(r) & names_lower):
            continue
        seen.add(r.id)
        out.append(
            SearchResultSchema(
                id=r.id,
                path=r.path,
                name=r.name,
                kind=r.kind,  # type: ignore[arg-type]
                snippet=None,
                created_at=r.created_at,
                updated_at=r.updated_at,
            )
        )
    out.sort(key=lambda r: r.name.lower())
    return out


@router.get("/graph", response_model=GraphResponse)
def get_graph(
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> GraphResponse:
    """Whole-vault link graph: every note as a node, every link as an edge.

    Resolves wiki + markdown link targets against the existing item names.
    Self-loops and duplicate edges are stripped.
    """
    items = list(
        db.execute(
            select(VaultItem).where(
                VaultItem.kind != "folder",
                VaultItem.vault_id == active_vault_id,
            )
        ).scalars()
    )
    # Case-insensitive lookup keyed by every name a wikilink might use. Process
    # markdown first so bare-name lookups (`[[Books]]`) prefer the note over
    # a same-named base/canvas; extension-qualified keys (`books.base`) still
    # resolve uniquely to the right item.
    by_name: dict[str, int] = {}
    items_priority = sorted(items, key=lambda it: 0 if it.kind == "markdown" else 1)
    for it in items_priority:
        for lookup_key in _link_keys(it):
            by_name.setdefault(lookup_key, it.id)

    # Phantom nodes: wikilink targets that don't resolve to a real item get a
    # ghost node with a negative id. Obsidian shows these so broken or
    # aspirational links surface in the graph — without them we lose ~50 edges
    # in the kepano vault (refs to "Authors", "Cities", "Apps", "Active", etc).
    phantom_ids: dict[str, int] = {}
    phantom_display: dict[int, str] = {}
    next_phantom_id = -1

    def resolve_target(ref_name: str) -> int:
        nonlocal next_phantom_id
        key = ref_name.lower()
        existing = by_name.get(key)
        if existing is not None:
            return existing
        if key in phantom_ids:
            return phantom_ids[key]
        pid = next_phantom_id
        next_phantom_id -= 1
        phantom_ids[key] = pid
        phantom_display[pid] = ref_name
        return pid

    links: list[GraphLink] = []
    seen: set[tuple[int, int]] = set()
    for it in items:
        if not it.content:
            continue
        for ref_name in _extract_outgoing_names(it.content, it.kind):
            target_id = resolve_target(ref_name)
            if target_id == it.id:
                continue
            key = (it.id, target_id)
            if key in seen:
                continue
            seen.add(key)
            links.append(GraphLink(source=it.id, target=target_id))

    nodes = [
        GraphNode(id=it.id, name=it.name, kind=it.kind)  # type: ignore[arg-type]
        for it in items
    ]
    for pid, display_name in phantom_display.items():
        nodes.append(GraphNode(id=pid, name=display_name, kind="phantom"))

    return GraphResponse(nodes=nodes, links=links)


@router.get("/bookmarks", response_model=BookmarksResponse)
def list_bookmarks(
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> BookmarksResponse:
    groups = list(
        db.execute(
            select(BookmarkGroup)
            .where(BookmarkGroup.vault_id == active_vault_id)
            .order_by(BookmarkGroup.order_index.asc(), BookmarkGroup.id.asc())
        ).scalars()
    )
    bookmarks = list(
        db.execute(
            select(Bookmark)
            .where(Bookmark.vault_id == active_vault_id)
            .order_by(Bookmark.order_index.asc(), Bookmark.id.asc())
        ).scalars()
    )
    return BookmarksResponse(
        groups=[BookmarkGroupSchema.model_validate(g) for g in groups],
        bookmarks=[BookmarkSchema.model_validate(b) for b in bookmarks],
    )


@router.post(
    "/bookmarks",
    response_model=BookmarkSchema,
    status_code=status.HTTP_201_CREATED,
)
def create_bookmark(
    payload: BookmarkCreate,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> Bookmark:
    # Branch on kind. File bookmarks require a vault item; search bookmarks
    # require a query string; graph-view bookmarks need neither — they're
    # a marker that "the Graph view tab is bookmarked" since Graph isn't a
    # vault item. The unused field(s) must be null/absent.
    if payload.kind == "file":
        if payload.vault_item_id is None:
            raise HTTPException(
                status_code=422, detail="vault_item_id is required for file bookmarks"
            )
        item = db.get(VaultItem, payload.vault_item_id)
        if item is None or item.vault_id != active_vault_id:
            raise HTTPException(status_code=404, detail="Vault item not found")
        bound_item_id: Optional[int] = payload.vault_item_id
        bound_query: Optional[str] = None
    elif payload.kind == "search":
        query_text = (payload.query or "").strip()
        if not query_text:
            raise HTTPException(
                status_code=422, detail="query is required for search bookmarks"
            )
        bound_item_id = None
        bound_query = query_text
    elif payload.kind == "graph":
        # Graph-view bookmark — no backing item, no query. Title is the
        # only persisted field (plus group_id / order_index). Mirrors how
        # real Obsidian stores a "graph" entry in bookmarks.json.
        bound_item_id = None
        bound_query = None
    else:
        raise HTTPException(status_code=422, detail=f"Unknown bookmark kind: {payload.kind}")

    if payload.group_id is not None:
        group = db.get(BookmarkGroup, payload.group_id)
        if group is None or group.vault_id != active_vault_id:
            raise HTTPException(status_code=404, detail="Bookmark group not found")

    next_order = (
        db.execute(
            select(func.coalesce(func.max(Bookmark.order_index), -1)).where(
                Bookmark.vault_id == active_vault_id
            )
        ).scalar_one() + 1
    )

    bookmark = Bookmark(
        vault_id=active_vault_id,
        kind=payload.kind,
        vault_item_id=bound_item_id,
        query=bound_query,
        group_id=payload.group_id,
        title=payload.title.strip() if payload.title else None,
        order_index=next_order,
    )
    db.add(bookmark)
    db.commit()
    db.refresh(bookmark)
    return bookmark


@router.patch("/bookmarks/{bookmark_id}", response_model=BookmarkSchema)
def update_bookmark(
    bookmark_id: int,
    payload: BookmarkUpdate,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> Bookmark:
    bookmark = db.get(Bookmark, bookmark_id)
    if bookmark is None or bookmark.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Bookmark not found")

    fields = payload.model_dump(exclude_unset=True)
    if "group_id" in fields:
        if fields["group_id"] is not None:
            group = db.get(BookmarkGroup, fields["group_id"])
            if group is None or group.vault_id != active_vault_id:
                raise HTTPException(status_code=404, detail="Bookmark group not found")
        bookmark.group_id = fields["group_id"]
    if "title" in fields:
        bookmark.title = fields["title"].strip() if fields["title"] else None

    # Drag-and-drop reorder. We compute the new ordering from `order_index`,
    # which the client treats as the target slot. Rebuild the contiguous
    # 0..N-1 sequence so subsequent inserts/sorts stay deterministic. Scoped
    # to the dragged bookmark's group (or the ungrouped pool) so reordering
    # one group doesn't disturb another.
    if "order_index" in fields and fields["order_index"] is not None:
        target_slot = int(fields["order_index"])
        peers = list(
            db.execute(
                select(Bookmark)
                .where(
                    Bookmark.vault_id == active_vault_id,
                    Bookmark.group_id.is_(bookmark.group_id),
                    Bookmark.id != bookmark.id,
                )
                .order_by(Bookmark.order_index.asc(), Bookmark.id.asc())
            ).scalars()
        )
        # Insert the dragged bookmark at the requested slot, clamped to the
        # group's bounds, then rewrite order_index across the group.
        clamped = max(0, min(target_slot, len(peers)))
        reordered: list[Bookmark] = peers[:clamped] + [bookmark] + peers[clamped:]
        for idx, b in enumerate(reordered):
            b.order_index = idx

    db.commit()
    db.refresh(bookmark)
    return bookmark


@router.delete("/bookmarks/{bookmark_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bookmark(
    bookmark_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> Response:
    bookmark = db.get(Bookmark, bookmark_id)
    if bookmark is None or bookmark.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Bookmark not found")
    db.delete(bookmark)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/bookmark-groups",
    response_model=BookmarkGroupSchema,
    status_code=status.HTTP_201_CREATED,
)
def create_bookmark_group(
    payload: BookmarkGroupCreate,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> BookmarkGroup:
    next_order = (
        db.execute(
            select(func.coalesce(func.max(BookmarkGroup.order_index), -1)).where(
                BookmarkGroup.vault_id == active_vault_id
            )
        ).scalar_one() + 1
    )
    name = (payload.name or "Untitled group").strip() or "Untitled group"
    group = BookmarkGroup(vault_id=active_vault_id, name=name, order_index=next_order)
    db.add(group)
    db.commit()
    db.refresh(group)
    return group


@router.patch("/bookmark-groups/{group_id}", response_model=BookmarkGroupSchema)
def update_bookmark_group(
    group_id: int,
    payload: BookmarkGroupUpdate,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> BookmarkGroup:
    group = db.get(BookmarkGroup, group_id)
    if group is None or group.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Bookmark group not found")
    if payload.name is not None:
        new_name = payload.name.strip()
        group.name = new_name or "Untitled group"
    db.commit()
    db.refresh(group)
    return group


@router.delete("/bookmark-groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bookmark_group(
    group_id: int,
    db: Session = Depends(get_db),
    active_vault_id: int = Depends(get_active_vault_id),
) -> Response:
    group = db.get(BookmarkGroup, group_id)
    if group is None or group.vault_id != active_vault_id:
        raise HTTPException(status_code=404, detail="Bookmark group not found")
    # SQLite doesn't enforce ON DELETE CASCADE without `PRAGMA foreign_keys = ON`,
    # so clear the group's bookmarks explicitly. We delete one row at a time
    # for the same reason `delete_vault_item` does (see the long comment
    # there): a single bulk `DELETE ... WHERE ... IN (..)` would fire every
    # AFTER DELETE trigger inside one SQL statement, and the trigger's
    # `(SELECT MAX(order_executed) + 1 FROM dbchangelog)` subquery would
    # return the same value for every row → duplicate `change_id` → IntegrityError.
    doomed_bookmarks = (
        db.execute(
            select(Bookmark).where(
                Bookmark.group_id == group_id,
                Bookmark.vault_id == active_vault_id,
            )
        ).scalars().all()
    )
    for b in doomed_bookmarks:
        db.delete(b)
    db.delete(group)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
