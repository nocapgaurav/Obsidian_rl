"""Pydantic schemas for vault items, search results, and bookmarks."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

VaultKind = Literal["folder", "markdown", "canvas", "base"]


class VaultItemSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    path: str
    name: str
    parent_path: str
    kind: VaultKind
    created_at: datetime
    updated_at: datetime


class VaultItemDetailSchema(VaultItemSchema):
    content: Optional[str] = None


# Hard cap on vault item names. Kept in lock-step with the frontend's
# `MAX_VAULT_NAME_LENGTH` (lib/vaultName.ts) — Windows MAX_PATH headroom.
# Any name longer than this gets rejected by Pydantic with a 422 before the
# request reaches the rename / create logic, so the client receives a clean
# error instead of an OS-level ENOENT after the file-system call fails.
_MAX_NAME_LENGTH = 250


class VaultItemCreate(BaseModel):
    """Create a new vault item. If `name` collides, the server auto-suffixes (e.g. 'Untitled 1')."""

    kind: VaultKind
    name: Optional[str] = Field(
        default=None,
        max_length=_MAX_NAME_LENGTH,
        description="Display name without extension. Defaults to 'Untitled'.",
    )
    parent_path: str = Field(default="", description="Parent folder path. '' = vault root.")


class VaultItemUpdate(BaseModel):
    """Patch an existing vault item — used by the editor for auto-save + renames."""

    name: Optional[str] = Field(default=None, max_length=_MAX_NAME_LENGTH)
    content: Optional[str] = None
    # New parent folder path (vault root is the empty string ""). Only set when
    # the client is moving the item; omitted on rename/content saves.
    parent_path: Optional[str] = None


class PropertiesPatchRequest(BaseModel):
    """Per-key YAML frontmatter mutation. All fields optional and combinable
    in a single request; operations apply in the order: remove → rename → set.
    Comments, key order, quoting, and the note body are preserved.
    """

    # Upsert keys to these values. New keys are appended after existing ones.
    set: Optional[dict[str, Any]] = None
    # Remove these keys entirely.
    remove: Optional[list[str]] = None
    # Rename old key → new key, preserving the property's position.
    rename: Optional[dict[str, str]] = None


class SearchResultSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    path: str
    name: str
    kind: VaultKind
    snippet: Optional[str] = None
    # Timestamps mirror VaultItem so the search panel can sort results by
    # Modified / Created time without a second round-trip to /api/vault/items.
    created_at: datetime
    updated_at: datetime


BookmarkKind = Literal["file", "search", "graph"]


class BookmarkSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: int
    kind: BookmarkKind = "file"
    order_index: int
    group_id: Optional[int] = None
    title: Optional[str] = None
    # Present for `kind="file"` bookmarks; null for `kind="search"`.
    item: Optional[VaultItemSchema] = Field(default=None, validation_alias="vault_item")
    # Present for `kind="search"` bookmarks; null for `kind="file"`.
    query: Optional[str] = None


class BookmarkGroupSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    order_index: int


class BookmarkCreate(BaseModel):
    """Create either a file or search bookmark.

    For `kind="file"`: `vault_item_id` is required. For `kind="search"`:
    `query` is required.
    """

    kind: BookmarkKind = "file"
    vault_item_id: Optional[int] = None
    query: Optional[str] = None
    group_id: Optional[int] = None
    title: Optional[str] = None


class BookmarkUpdate(BaseModel):
    group_id: Optional[int] = None
    title: Optional[str] = None
    # Drag-and-drop reorder: callers send the new 0-based slot the bookmark
    # should occupy after moving. The backend shifts every other bookmark
    # to keep `order_index` values contiguous.
    order_index: Optional[int] = None


class BookmarkGroupCreate(BaseModel):
    name: Optional[str] = None


class BookmarkGroupUpdate(BaseModel):
    name: Optional[str] = None


class BookmarksResponse(BaseModel):
    groups: list[BookmarkGroupSchema]
    bookmarks: list[BookmarkSchema]


class GraphNode(BaseModel):
    id: int
    name: str
    # `phantom` = a referenced name with no matching vault item (e.g. a wikilink
    # to a note that doesn't exist yet). Obsidian renders these as outlined
    # ghost nodes; phantoms have negative ids and can't be opened.
    kind: Literal["folder", "markdown", "canvas", "base", "phantom"]


class GraphLink(BaseModel):
    source: int
    target: int


class GraphResponse(BaseModel):
    nodes: list[GraphNode]
    links: list[GraphLink]
