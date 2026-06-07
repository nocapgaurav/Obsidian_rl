from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_EVERGREEN_PATH = "Categories/Evergreen.md"
TARGET_PROPERTY_KEY = "role"
TARGET_CONTENT_KEYWORDS = ["entry point", "knowledge graph"]
TARGET_BASE_PATH = "Templates/Bases/Journal.base"
TARGET_VIEW_NAME = "Table"
TARGET_SORT_PROPERTY = "created"
TARGET_SOURCE_PATH = "Readme.md"
TARGET_LINK_NAME = "Obsidian"
TARGET_EDITING_MODE = "Source mode"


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


def _contains_keywords(text: Any, keywords: list) -> bool:
    """Check if normalized text contains all keywords."""
    if not text:
        return False
    normalized = _normalize_text(text)
    return all(_normalize_text(kw) in normalized for kw in keywords)


# --- Eval Functions -----------------------------------------------------
def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_EVERGREEN_PATH)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    return 1.0 if TARGET_PROPERTY_KEY in fm else 0.0


def eval_note_content_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_EVERGREEN_PATH)
    if not item:
        return 0.0
    return 1.0 if _contains_keywords(item.get("content"), TARGET_CONTENT_KEYWORDS) else 0.0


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


def eval_mention_promoted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_path(state, TARGET_SOURCE_PATH)
    if not item:
        return 0.0
    content = item.get("content") or ""
    wikilink = f"[[{TARGET_LINK_NAME}]]"
    return 1.0 if wikilink in content else 0.0


def eval_strict_line_breaks(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("strict_line_breaks") == 1 or rows[0].get("strict_line_breaks") is True else 0.0


def eval_default_editing_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_editing_mode")) == _normalize_text(TARGET_EDITING_MODE) else 0.0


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
