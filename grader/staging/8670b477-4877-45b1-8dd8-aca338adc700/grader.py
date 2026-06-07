from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Fall 2026 Courses"
TARGET_FOLDER_NAME = "Lecture Notes"
TARGET_DAILY_NOTES_LOCATION = "Daily Logs"
TARGET_ATTACHMENTS_FOLDER = "Course Materials"
TARGET_COLOR_SCHEME = "Light"
TARGET_LINE_NUMBERS = True
TARGET_INDENTATION_GUIDES = False
TARGET_WELCOME_NOTE_NAME = "Welcome"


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
    if not isinstance(value, str):
        if value is None:
            return ""
        value = str(value)
    text = re.sub(r"<[^>]+>", " ", value)
    text = text.replace("\r", " ").replace("\n", " ")
    return " ".join(text.strip().split()).lower()


def _find_vault_id(state: Dict[str, Any], vault_name: str) -> Any:
    """Find vault id by name, returning None if not found."""
    target = _normalize_text(vault_name)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return v.get("id")
    return None


# --- Evaluation Functions -----------------------------------------------
def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_folder_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault_id = _find_vault_id(state, TARGET_VAULT_NAME)
    if vault_id is None:
        return 0.0
    target = _normalize_text(TARGET_FOLDER_NAME)
    for item in _rows(state, "vault_items"):
        if (
            item.get("vault_id") == vault_id
            and _normalize_text(item.get("name")) == target
            and item.get("kind") == "folder"
        ):
            return 1.0
    return 0.0


def eval_daily_notes_location(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_file_location"))
        == _normalize_text(TARGET_DAILY_NOTES_LOCATION)
        else 0.0
    )


def eval_attachments_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_attachments_folder"))
        == _normalize_text(TARGET_ATTACHMENTS_FOLDER)
        else 0.0
    )


def eval_base_color_scheme(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("base_color_scheme"))
        == _normalize_text(TARGET_COLOR_SCHEME)
        else 0.0
    )


def eval_line_numbers(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("line_numbers") == TARGET_LINE_NUMBERS else 0.0


def eval_indentation_guides(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return (
        1.0 if rows[0].get("indentation_guides") == TARGET_INDENTATION_GUIDES else 0.0
    )


def eval_welcome_bookmark(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    vault_id = _find_vault_id(state, TARGET_VAULT_NAME)
    if vault_id is None:
        return 0.0
    welcome_item_id = None
    target_name = _normalize_text(TARGET_WELCOME_NOTE_NAME)
    for item in _rows(state, "vault_items"):
        if (
            item.get("vault_id") == vault_id
            and _normalize_text(item.get("name")) == target_name
        ):
            welcome_item_id = item.get("id")
            break
    if welcome_item_id is None:
        return 0.0
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == welcome_item_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


# --- Grader Entry Point -------------------------------------------------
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
