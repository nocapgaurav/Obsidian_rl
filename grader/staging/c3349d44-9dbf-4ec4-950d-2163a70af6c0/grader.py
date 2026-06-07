from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_ID = 2
TARGET_VAULT_NEW_NAME = "H2 Strategy Hub"

TARGET_GROUP_NAME = "H2 Initiatives"

TARGET_NOTE_NAME = "Minimal Theme"
TARGET_PROPERTY_KEY = "status"
TARGET_PROPERTY_VALUE = "Completed"

TARGET_ITEM_NAME = "2023 Japan Trip"
TARGET_PARENT_PATH = "References"

TARGET_COLOR_SCHEME = "Light"

TARGET_STRICT_LINE_BREAKS = True

TARGET_NEW_NOTES_FOLDER = "Notes"

TARGET_AUTO_UPDATES = False


# --- Helpers -------------------------------------------------------------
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
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def _extract_property_value(raw: Any) -> str:
    """Extract a scalar string from a property value that may be a list or wiki-link."""
    if isinstance(raw, list) and len(raw) > 0:
        raw = raw[0]
    raw_str = str(raw) if raw is not None else ""
    return raw_str.replace("[[", "").replace("]]", "")


# --- Evaluation Functions ------------------------------------------------
def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NEW_NAME) else 0.0
    return 0.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for grp in _rows(state, "bookmark_groups"):
        if _normalize_text(grp.get("name")) == _normalize_text(TARGET_GROUP_NAME):
            return 1.0
    return 0.0


def eval_property_value_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_NOTE_NAME) and item.get("vault_id") == 1:
            fm = _parse_frontmatter(item.get("content") or "")
            actual = _extract_property_value(fm.get(TARGET_PROPERTY_KEY))
            return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0
    return 0.0


def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == _normalize_text(TARGET_ITEM_NAME) and item.get("vault_id") == 1:
            return 1.0 if _normalize_text(item.get("parent_path")) == _normalize_text(TARGET_PARENT_PATH) else 0.0
    return 0.0


def eval_base_color_scheme(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("base_color_scheme")) == _normalize_text(TARGET_COLOR_SCHEME) else 0.0


def eval_strict_line_breaks(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == TARGET_STRICT_LINE_BREAKS else 0.0


def eval_new_notes_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_notes_folder")) == _normalize_text(TARGET_NEW_NOTES_FOLDER) else 0.0


def eval_auto_updates(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "user_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("auto_updates_enabled") == TARGET_AUTO_UPDATES else 0.0


# --- Entry Point ---------------------------------------------------------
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
