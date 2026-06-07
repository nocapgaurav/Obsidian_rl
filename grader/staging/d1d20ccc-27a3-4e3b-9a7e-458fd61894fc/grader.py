from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Cortex"
TARGET_VAULT_ID = 2
TARGET_DAILY_NOTES_LOCATION = "Journal"
TARGET_TEMPLATES_FOLDER = "Templates"
TARGET_DEFAULT_FILE_TO_OPEN = "Daily note"
TARGET_DEFAULT_EDITING_MODE = "Source mode"
TARGET_INDENT_WIDTH = 2
TARGET_ZOOM_LEVEL = 120
TARGET_BACKLINKS_AT_BOTTOM = False
TARGET_TAB_HEADER = False
TARGET_BASE_FILE_NAME = "Capture Inbox"
TARGET_BOOKMARK_GROUP_NAME = "Evergreen Notes"


# --- Helpers ------------------------------------------------------------
def _unwrap_state(current_state: Dict[str, Any]) -> Dict[str, Any]:
    """Handle both wrapped {"state": {...}} and flat state dicts."""
    if not isinstance(current_state, dict):
        return {}
    state = current_state.get("state")
    if isinstance(state, dict):
        return state
    return current_state


def _rows(state: Dict[str, Any], table: str) -> list:
    """Get rows from a state table, returning empty list if missing."""
    return state.get(table) or []


def _normalize_text(value: Any) -> str:
    """Normalize text for case-insensitive, whitespace-tolerant comparison."""
    text = str(value or "").strip()
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.lower()


def _to_bool(value: Any) -> bool:
    """Convert a value to boolean, handling ints, strings, and bools."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.lower() in ("true", "1", "yes", "on")
    return False


# --- Eval Functions (one per criterion) ---------------------------------
def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME) else 0.0
    return 0.0


def eval_daily_notes_location(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_file_location")) == _normalize_text(TARGET_DAILY_NOTES_LOCATION) else 0.0


def eval_templates_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("folder")) == _normalize_text(TARGET_TEMPLATES_FOLDER) else 0.0


def eval_default_file_to_open(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_file_to_open")) == _normalize_text(TARGET_DEFAULT_FILE_TO_OPEN) else 0.0


def eval_default_editing_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_DEFAULT_EDITING_MODE) else 0.0


def eval_indent_visual_width(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("indent_visual_width")) == TARGET_INDENT_WIDTH else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_zoom_level(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("zoom_level")) == TARGET_ZOOM_LEVEL else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_backlinks_at_bottom(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "backlinks_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("show_at_bottom_of_notes")) == TARGET_BACKLINKS_AT_BOTTOM else 0.0


def eval_tab_header_preview(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("tab_header")) == TARGET_TAB_HEADER else 0.0


def eval_base_file_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_BASE_FILE_NAME)
            and item.get("kind") == "base"
        ):
            return 1.0
    return 0.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for grp in _rows(state, "bookmark_groups"):
        if _normalize_text(grp.get("name")) == _normalize_text(TARGET_BOOKMARK_GROUP_NAME):
            return 1.0
    return 0.0


# --- Entry Point --------------------------------------------------------
def grader_fn(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> Dict[str, Any]:
    return run_evaluation_criteria(
        model_response=model_response,
        current_state=current_state,
        eval_globals=globals(),
        **kwargs,
    )


__all__ = ["grader_fn"]
