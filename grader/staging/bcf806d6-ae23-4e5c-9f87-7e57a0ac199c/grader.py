from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Weekly Reflection - June 2026"
TARGET_BOOK_NAME = "The Machine Stops"
TARGET_PROPERTY_KEY = "rating"
TARGET_PROPERTY_VALUE = "9"
TARGET_FONT_SIZE = 18
TARGET_SOURCE_NOTE = "Evergreen notes turn ideas into objects that you can manipulate"
TARGET_LINK_NAME = "Obsidian"
TARGET_COMMAND_ID = "editor:toggle-bold"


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
    """Parse YAML frontmatter from note content."""
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def eval_reflection_note_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_NOTE_NAME)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == target
            and item.get("kind") == "markdown"
        ):
            return 1.0
    return 0.0


def eval_book_rating_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_name = _normalize_text(TARGET_BOOK_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target_name:
            fm = _parse_frontmatter(item.get("content") or "")
            actual = fm.get(TARGET_PROPERTY_KEY)
            if actual is None:
                return 0.0
            return (
                1.0
                if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE)
                else 0.0
            )
    return 0.0


def eval_font_size_updated(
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


def eval_mention_promoted_to_wikilink(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_name = _normalize_text(TARGET_SOURCE_NOTE)
    wikilink = f"[[{TARGET_LINK_NAME}]]"
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target_name:
            content = item.get("content") or ""
            return 1.0 if wikilink in content else 0.0
    return 0.0


def eval_hotkey_binding_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for ho in _rows(state, "hotkey_overrides"):
        if ho.get("command_id") == TARGET_COMMAND_ID:
            raw = ho.get("bindings_json")
            if raw is None:
                return 0.0
            try:
                bindings = json.loads(raw) if isinstance(raw, str) else raw
            except (json.JSONDecodeError, TypeError):
                return 0.0
            return 1.0 if isinstance(bindings, list) and len(bindings) > 0 else 0.0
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
