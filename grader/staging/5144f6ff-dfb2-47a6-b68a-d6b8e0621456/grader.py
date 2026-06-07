from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "2026 Resolution Tracker"
TARGET_NOTE_PARENT_PATH = "Notes"
TARGET_VAULT_NEW_NAME = "Voidashi 2026"
TARGET_ACCENT_COLOR = "#2ecc71"
TARGET_DEFAULT_LOCATION = "In the folder specified below"
TARGET_SEARCH_QUERY = "tag:#resolutions"
TARGET_BOOKMARK_QUERY = "tag:#goals"
TARGET_BOOK_PATH = "References/The Machine Stops.md"
TARGET_PROPERTY_KEY = "rating"
TARGET_PROPERTY_VALUE = "9"
TARGET_READING_VIEW = True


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
    if value is None:
        return ""
    text = str(value).strip()
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.lower()


def _parse_frontmatter(content: str) -> dict:
    """Extract YAML frontmatter from a markdown note's content."""
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


# --- Evaluation Functions -----------------------------------------------
def eval_resolution_note_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_name = _normalize_text(TARGET_NOTE_NAME)
    target_parent = _normalize_text(TARGET_NOTE_PARENT_PATH)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == target_name
            and item.get("kind") == "markdown"
            and _normalize_text(item.get("parent_path")) == target_parent
        ):
            return 1.0
    return 0.0


def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if not v.get("is_active"):
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NEW_NAME) else 0.0
    return 0.0


def eval_accent_color_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("accent_color")) == _normalize_text(TARGET_ACCENT_COLOR) else 0.0


def eval_default_location_new_notes(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_location_new_notes")) == _normalize_text(TARGET_DEFAULT_LOCATION) else 0.0


def eval_search_history_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_SEARCH_QUERY)
    for entry in _rows(state, "search_history"):
        if _normalize_text(entry.get("query")) == target:
            return 1.0
    return 0.0


def eval_search_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_BOOKMARK_QUERY)
    for bm in _rows(state, "bookmarks"):
        if bm.get("kind") == "search" and _normalize_text(bm.get("query")) == target:
            return 1.0
    return 0.0


def eval_book_rating_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_BOOK_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            actual = fm.get(TARGET_PROPERTY_KEY)
            return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0
    return 0.0


def eval_reading_view_preview_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("reading_view") == TARGET_READING_VIEW else 0.0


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
