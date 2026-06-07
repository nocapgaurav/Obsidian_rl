from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_ID = 2
TARGET_VAULT_NAME = "Cortex"
TARGET_BASE_FILE_NAME = "Capture Log"
TARGET_BOOKMARK_GROUP_NAME = "Evergreen Notes"
TARGET_TEMPLATE_FOLDER = "Templates"
TARGET_DAILY_NOTES_LOCATION = "Daily"
TARGET_EDITING_MODE = "Source mode"
TARGET_ZOOM_LEVEL = 80
TARGET_DEFAULT_FILE = "Daily note"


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
    if not isinstance(value, str):
        if value is None:
            return ""
        value = str(value)
    text = re.sub(r"<[^>]+>", " ", value)
    text = text.replace("\r", " ").replace("\n", " ")
    return " ".join(text.strip().split()).lower()


# --- Eval Functions (one per criterion) ---------------------------------

def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME) else 0.0
    return 0.0


def eval_base_file_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_BASE_FILE_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "base":
            return 1.0
    return 0.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_BOOKMARK_GROUP_NAME)
    for grp in _rows(state, "bookmark_groups"):
        if _normalize_text(grp.get("name")) == target:
            return 1.0
    return 0.0


def eval_template_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("folder")) == _normalize_text(TARGET_TEMPLATE_FOLDER) else 0.0


def eval_daily_notes_location_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_file_location")) == _normalize_text(TARGET_DAILY_NOTES_LOCATION) else 0.0


def eval_default_editing_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_EDITING_MODE) else 0.0


def eval_zoom_level_set(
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


def eval_default_file_on_startup(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_file_to_open")) == _normalize_text(TARGET_DEFAULT_FILE) else 0.0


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
