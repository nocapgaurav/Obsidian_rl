"""Pydantic schemas for the Command palette settings tab."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class CommandPaletteSettingsResponse(BaseModel):
    """Full payload powering the Command palette settings page.

    `pinned_command_ids` is the ordered list of command ids the user wants
    surfaced at the top of the palette. Order is meaningful and round-trips
    on every PATCH (the entire list is replaced — there's no per-row PATCH
    because reorder + add + remove all collapse to "set the whole list").
    """

    pinned_command_ids: list[str] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=False)


class CommandPaletteSettingsUpdate(BaseModel):
    """Partial update — only the pinned list for now."""

    pinned_command_ids: Optional[list[str]] = Field(default=None)
