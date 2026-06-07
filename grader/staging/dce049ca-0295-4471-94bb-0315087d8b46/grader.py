from __future__ import annotations

import json
import re
from typing import Any, Dict

try:
    import yaml
except ImportError:
    yaml = None

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_INLINE_TITLE = False
TARGET_PROPERTIES_VIEW = False
TARGET_DATE_FORMAT = "MMMM Do, YYYY"
TARGET_PROPERTY_KEY = "status"
TARGET_NOTE_PATH = "Clippings/Buy wisely.md"
TARGET_NEW_NOTE_NAME = "Deep Work Session Notes"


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
    """Parse YAML frontmatter from markdown content."""
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    if yaml is not None:
        try:
            return yaml.safe_load(parts[1]) or {}
        except Exception:
            return {}
    keys = {}
    for line in parts[1].strip().split("\n"):
        if ":" in line and not line.startswith(" ") and not line.startswith("-"):
            key = line.split(":", 1)[0].strip()
            if key:
                keys[key] = True
    return keys


def eval_inline_title_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("inline_title") == TARGET_INLINE_TITLE else 0.0


def eval_properties_view_preview_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("properties_view") == TARGET_PROPERTIES_VIEW else 0.0


def eval_templates_date_format_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = str(rows[0].get("date_format") or "").strip()
    return 1.0 if actual == TARGET_DATE_FORMAT else 0.0


def eval_property_removed_from_note(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_NOTE_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            return 1.0 if TARGET_PROPERTY_KEY not in fm else 0.0
    return 0.0


def eval_markdown_note_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_NEW_NOTE_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "markdown":
            return 1.0
    return 0.0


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
