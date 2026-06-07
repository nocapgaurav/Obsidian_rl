from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_PATH = "Notes/Evergreen notes turn ideas into objects that you can manipulate.md"
TARGET_PROPERTY_KEY = "zettel-role"
TARGET_LINK_NAME = "Obsidian"
TARGET_EDITING_MODE = "Source mode"
TARGET_ZOOM_LEVEL = 110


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


def _find_note_by_path(state: Dict[str, Any], path: str) -> dict:
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return {}


def _parse_frontmatter(content: str) -> dict:
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def eval_zettel_role_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    note = _find_note_by_path(state, TARGET_NOTE_PATH)
    if not note:
        return 0.0
    fm = _parse_frontmatter(note.get("content") or "")
    return 1.0 if TARGET_PROPERTY_KEY in fm else 0.0


def eval_obsidian_mention_promoted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    note = _find_note_by_path(state, TARGET_NOTE_PATH)
    if not note:
        return 0.0
    content = note.get("content") or ""
    wikilink = f"[[{TARGET_LINK_NAME}]]"
    return 1.0 if wikilink in content else 0.0


def eval_default_editing_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_EDITING_MODE) else 0.0


def eval_strict_line_breaks(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == True else 0.0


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


def eval_search_show_more_context(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_more_context") == True else 0.0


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
