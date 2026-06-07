from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_ID = 2
TARGET_VAULT_NAME = "Voidashi Q3"
TARGET_PROPERTY_NAME = "cssclasses"
TARGET_NEW_NOTES_FOLDER = "Research/Q3"
TARGET_FONT_SIZE = 18
TARGET_TAB_HEADER = False
TARGET_SNAP_TO_OBJECTS = False
TARGET_NOTE_ID = 1
TARGET_CONTENT_KEYWORDS = ["Q3 Deep Dive Research Phase"]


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


def _contains_keywords(text: Any, keywords: list) -> bool:
    if not text:
        return False
    normalized = _normalize_text(text)
    return all(_normalize_text(kw) in normalized for kw in keywords)


# --- Eval functions -----------------------------------------------------
def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME) else 0.0
    return 0.0


def eval_property_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 0.0
    return 1.0


def eval_new_notes_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_notes_folder")) == _normalize_text(TARGET_NEW_NOTES_FOLDER) else 0.0


def eval_font_size_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("font_size")) == TARGET_FONT_SIZE else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_tab_header_preview_off(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("tab_header") == TARGET_TAB_HEADER else 0.0


def eval_snap_to_objects_off(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "canvas_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("snap_to_objects") == TARGET_SNAP_TO_OBJECTS else 0.0


def eval_note_content_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("id") == TARGET_NOTE_ID:
            return 1.0 if _contains_keywords(item.get("content"), TARGET_CONTENT_KEYWORDS) else 0.0
    return 0.0


# --- Entry point --------------------------------------------------------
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
