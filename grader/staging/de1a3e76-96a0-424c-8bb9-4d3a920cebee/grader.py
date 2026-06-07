from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_DELETE_NAME = "Untitled"
TARGET_INDENT_WIDTH = 2
TARGET_AUTO_PAIR_BRACKETS = False
TARGET_READING_VIEW = True
TARGET_NEW_NOTES_FOLDER = "Notes"
TARGET_NOTE_NAME = "Buy wisely"
TARGET_PROPERTY_KEY = "status"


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


def _parse_frontmatter(content: str) -> dict:
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        fm = yaml.safe_load(parts[1])
        return fm if isinstance(fm, dict) else {}
    except yaml.YAMLError:
        return {}


# --- Evaluation Functions ------------------------------------------------

def eval_vault_item_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_DELETE_NAME):
            return 0.0
    return 1.0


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


def eval_auto_pair_brackets(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("auto_pair_brackets") == TARGET_AUTO_PAIR_BRACKETS else 0.0


def eval_reading_view_preview(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("reading_view") == TARGET_READING_VIEW else 0.0


def eval_new_notes_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_notes_folder")) == _normalize_text(TARGET_NEW_NOTES_FOLDER) else 0.0


def eval_status_property_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_NOTE_NAME):
            content = item.get("content") or ""
            fm = _parse_frontmatter(content)
            if TARGET_PROPERTY_KEY in fm:
                return 0.0
            return 1.0
    return 0.0


# --- Grader Entry Point --------------------------------------------------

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
