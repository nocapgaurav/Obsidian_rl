from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NEW_NOTES_FOLDER = "Daily"
TARGET_EDITING_MODE = "Source mode"
TARGET_INDENT_WIDTH = 2
TARGET_QUICK_FONT = True
TARGET_SNAP_TO_OBJECTS = True
TARGET_PROTOCOL_NOTE_NAME = "Practical Usage Guide"
TARGET_PROTOCOL_KEYWORDS = [
    "specimens",
    "gps coordinates",
    "soil ph",
    "ambient temperature",
    "transport",
]
TARGET_PROPERTY_NOTE_NAME = "2023 Japan Trip"
TARGET_PROPERTY_KEY = "weather"
TARGET_SEARCH_QUERY = "specimen GPS coordinates"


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


def _find_note_by_name(state: Dict[str, Any], name: str):
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(name):
            return item
    return None


def _parse_frontmatter(content: str) -> dict:
    if not content:
        return {}
    content = content.strip()
    if not content.startswith("---"):
        return {}
    end = content.find("---", 3)
    if end == -1:
        return {}
    fm_str = content[3:end].strip()
    try:
        fm = yaml.safe_load(fm_str)
        return fm if isinstance(fm, dict) else {}
    except Exception:
        return {}


# --- Eval Functions -----------------------------------------------------
def eval_new_notes_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_notes_folder"))
        == _normalize_text(TARGET_NEW_NOTES_FOLDER)
        else 0.0
    )


def eval_default_editing_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("default_editing_mode"))
        == _normalize_text(TARGET_EDITING_MODE)
        else 0.0
    )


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


def eval_quick_font_size_adjustment(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("quick_font_size_adjustment") == TARGET_QUICK_FONT else 0.0


def eval_snap_to_objects(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "canvas_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("snap_to_objects") == TARGET_SNAP_TO_OBJECTS else 0.0


def eval_note_content_protocol(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    note = _find_note_by_name(state, TARGET_PROTOCOL_NOTE_NAME)
    if not note:
        return 0.0
    content = _normalize_text(note.get("content") or "")
    return 1.0 if all(kw in content for kw in TARGET_PROTOCOL_KEYWORDS) else 0.0


def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    note = _find_note_by_name(state, TARGET_PROPERTY_NOTE_NAME)
    if not note:
        return 0.0
    fm = _parse_frontmatter(note.get("content") or "")
    fm_keys_lower = [_normalize_text(k) for k in fm.keys()]
    return 1.0 if _normalize_text(TARGET_PROPERTY_KEY) in fm_keys_lower else 0.0


def eval_search_bookmark(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for bm in _rows(state, "bookmarks"):
        if (
            bm.get("kind") == "search"
            and _normalize_text(bm.get("query"))
            == _normalize_text(TARGET_SEARCH_QUERY)
        ):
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
