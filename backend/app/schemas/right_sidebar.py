"""Pydantic schemas for the right-sidebar features.

Lives in a dedicated module so the sidebar features (Properties, grouped
backlinks, unlinked mentions, tag tree) don't crowd `schemas/vault.py`.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.vault import VaultItemSchema

PropertyTypeLiteral = Literal[
    "text", "list", "number", "checkbox", "date", "datetime", "tags", "automatic"
]


class PropertySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    type: PropertyTypeLiteral
    count: int


class PropertyTypeUpdateRequest(BaseModel):
    type: PropertyTypeLiteral


class PropertyRenameRequest(BaseModel):
    new_name: str = Field(..., min_length=1, max_length=255)


class MentionSchema(BaseModel):
    """One occurrence of a link/mention inside a note's body."""

    # 0-based line index in the source markdown.
    line: int
    # Short one-line snippet (~120 chars) for the default view.
    snippet: str
    # Full surrounding paragraph (for "Show more context").
    context: str


class BacklinkGroupSchema(BaseModel):
    """Per-file group of mentions — works for both linked and unlinked."""

    model_config = ConfigDict(from_attributes=True)

    item: VaultItemSchema
    mentions: list[MentionSchema]


class PromoteMentionRequest(BaseModel):
    source_item_id: int
    target_item_id: int
    line: int = Field(..., ge=0)


class PromoteMentionResult(BaseModel):
    source_id: int
    target_id: int
    line: int
    replaced: str
    with_: str = Field(..., alias="with")

    model_config = ConfigDict(populate_by_name=True)


class TagNodeSchema(BaseModel):
    """Nested tag node — children share the same shape."""

    # Leaf segment for display (e.g. "ui" for #obsidian/ui).
    name: str
    # Full slash-joined path used for click → search.
    full_path: str
    # Includes own + every descendant's count.
    count: int
    children: list["TagNodeSchema"]


# Pydantic v2 doesn't need explicit `update_forward_refs()` for the
# self-referential type, but keep the import clean.
TagNodeSchema.model_rebuild()
