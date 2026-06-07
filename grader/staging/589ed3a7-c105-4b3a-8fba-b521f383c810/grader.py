from __future__ import annotations

import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_PATH = "References/Blade Runner.md"
TARGET_PROPERTY_KEY = "rating"
TARGET_PROPERTY_VALUE = "9"
TARGET_DELETE_PATH = "References/The Machine Stops.md"
TARGET_VAULT_NAME = "Sprint 9"
TARGET_DAILY_NOTES_TEMPLATE = "Templates/Daily Note Template"
TARGET_BASE_PATH = "Templates/Bases/Board games.base"
TARGET_VIEW_NAME = "Table"
TARGET_SORT_PROPERTY = "rating"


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


def _to_bool(value: Any) -> bool:
    """Convert various boolean representations to Python bool."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        return value.lower() in ("true", "1", "yes")
    return False


def _find_item_by_path(state: Dict[str, Any], path: str) -> dict:
    """Find a vault item by its path."""
    for item in _rows(state, "vault_items"):
        if item.get("path") == path:
            return item
    return {}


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


# --- Evaluation Functions -----------------------------------------------
def eval_property_value_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_NOTE_PATH)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    actual = fm.get(TARGET_PROPERTY_KEY)
    return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


def eval_vault_item_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_DELETE_PATH:
            return 0.0
    return 1.0


def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 1.0
    return 0.0


def eval_daily_notes_template(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    actual = _normalize_text(rows[0].get("template_file_location"))
    expected = _normalize_text(TARGET_DAILY_NOTES_TEMPLATE)
    return 1.0 if actual == expected else 0.0


def eval_base_sort_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_BASE_PATH)
    if not item:
        return 0.0
    try:
        data = yaml.safe_load(item.get("content") or "") or {}
    except Exception:
        return 0.0
    for v in data.get("views", []) or []:
        if v.get("name") == TARGET_VIEW_NAME:
            sort_list = v.get("sort", []) or []
            for s in sort_list:
                if isinstance(s, dict):
                    sort_by = s.get("by") or s.get("column") or s.get("property") or ""
                    if TARGET_SORT_PROPERTY in _normalize_text(sort_by):
                        return 1.0
            return 0.0
    return 0.0


def eval_line_numbers_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _to_bool(rows[0].get("line_numbers")) else 0.0


def eval_tab_title_bar_hidden(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if not _to_bool(rows[0].get("show_tab_title_bar")) else 0.0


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
