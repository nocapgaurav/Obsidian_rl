from __future__ import annotations

import json
import re
from typing import Any, Dict


from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Fall 2026 Semester"
TARGET_FOLDER_NAME = "Lecture Notes"
TARGET_DAILY_NOTES_LOCATION = "Lecture Notes"
TARGET_ATTACHMENTS_FOLDER = "Resources"
TARGET_LINE_NUMBERS = True
TARGET_COLOR_SCHEME = "Light"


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


# --- Evaluation functions ------------------------------------------------

def eval_vault_created(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_folder_created(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_FOLDER_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "folder":
            return 1.0
    return 0.0


def eval_daily_notes_location(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_file_location")) == _normalize_text(TARGET_DAILY_NOTES_LOCATION) else 0.0


def eval_attachments_folder(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_attachments_folder")) == _normalize_text(TARGET_ATTACHMENTS_FOLDER) else 0.0


def eval_line_numbers_on(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("line_numbers") == TARGET_LINE_NUMBERS else 0.0


def eval_base_color_scheme(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("base_color_scheme")) == _normalize_text(TARGET_COLOR_SCHEME) else 0.0


# --- Entry point ---------------------------------------------------------

def grader_fn(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> Dict[str, Any]:
    return run_evaluation_criteria(
        model_response=model_response,
        current_state=current_state,
        eval_globals=globals(),
        **kwargs,
    )


__all__ = ["grader_fn"]
