"""Pydantic schemas for the Files-and-links tab of the Settings modal."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

DefaultFileToOpen = Literal[
    "Last opened",
    "New note",
    "Specific file",
    "Daily note",
]
NewNoteLocation = Literal[
    "Vault folder",
    "Same folder as current file",
    "In the folder specified below",
]
NewAttachmentLocation = Literal[
    "Vault folder",
    "Same folder as current file",
    "In subfolder under current folder",
    "In the folder specified below",
]
NewLinkFormat = Literal[
    "Shortest path when possible",
    "Relative path",
    "Absolute path",
]
DeleteAttachmentsBehavior = Literal["Ask each time", "Always", "Never"]
DeletedFilesAction = Literal[
    "Move to system trash",
    "Move to Obsidian trash",
    "Permanently delete",
]


class FilesLinksSettingsResponse(BaseModel):
    """Full payload powering the Files and links page."""

    default_file_to_open: DefaultFileToOpen
    default_location_new_notes: NewNoteLocation
    # Vault-relative folder path used when the "In the folder specified
    # below" mode is active. Empty string otherwise.
    new_notes_folder: str = ""
    default_location_new_attachments: NewAttachmentLocation
    new_attachments_folder: str = ""

    new_link_format: NewLinkFormat
    auto_update_internal_links: bool
    use_wikilinks: bool
    show_all_file_types: bool

    confirm_before_delete: bool
    delete_attachments_behavior: DeleteAttachmentsBehavior
    deleted_files_action: DeletedFilesAction

    override_config_folder: str
    allow_uri_callbacks: bool

    model_config = ConfigDict(from_attributes=True)


class FilesLinksSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    default_file_to_open: Optional[DefaultFileToOpen] = None
    default_location_new_notes: Optional[NewNoteLocation] = None
    new_notes_folder: Optional[str] = Field(default=None, max_length=500)
    default_location_new_attachments: Optional[NewAttachmentLocation] = None
    new_attachments_folder: Optional[str] = Field(default=None, max_length=500)

    new_link_format: Optional[NewLinkFormat] = None
    auto_update_internal_links: Optional[bool] = None
    use_wikilinks: Optional[bool] = None
    show_all_file_types: Optional[bool] = None

    confirm_before_delete: Optional[bool] = None
    delete_attachments_behavior: Optional[DeleteAttachmentsBehavior] = None
    deleted_files_action: Optional[DeletedFilesAction] = None

    override_config_folder: Optional[str] = Field(default=None, max_length=200)
    allow_uri_callbacks: Optional[bool] = None
