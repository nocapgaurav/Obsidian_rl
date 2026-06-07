from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_ZOOM_LEVEL = 150
TARGET_READABLE_LINE_LENGTH = False
TARGET_DEFAULT_FILE = "Daily note"
TARGET_DATE_FORMAT = "DD/MM/YYYY"
TARGET_PROPERTY_NAME = "tags"
TARGET_PROPERTY_TYPE = "text"
TARGET_NOTE_PATH = "02 - Knowledge/Computer/Algorithm_complexity.md"
TARGET_CONTENT_KEYWORDS = ["Amortized Analysis"]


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


def _contains_keywords(text: Any, keywords: list) -> bool:
    """Check if normalized text contains all specified keywords."""
    if not text:
        return False
    normalized = _normalize_text(text)
    return all(_normalize_text(kw) in normalized for kw in keywords)


def _to_bool(value: Any) -> bool:
    """Convert various truthy/falsy representations to bool."""
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value != 0
    if isinstance(value, str):
        return value.lower() in ("true", "1", "yes")
    return False


# --- Evaluation Functions -----------------------------------------------
def eval_zoom_level_changed(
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


def eval_readable_line_length_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    val = rows[0].get("readable_line_length")
    if val is None:
        return 0.0
    return 1.0 if _to_bool(val) == TARGET_READABLE_LINE_LENGTH else 0.0


def eval_default_file_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("default_file_to_open"))
        == _normalize_text(TARGET_DEFAULT_FILE)
        else 0.0
    )


def eval_templates_date_format_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("date_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_DATE_FORMAT).strip() else 0.0


def eval_property_type_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return (
                1.0
                if _normalize_text(pt.get("type"))
                == _normalize_text(TARGET_PROPERTY_TYPE)
                else 0.0
            )
    return 0.0


def eval_note_content_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_NOTE_PATH:
            return (
                1.0
                if _contains_keywords(item.get("content"), TARGET_CONTENT_KEYWORDS)
                else 0.0
            )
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
