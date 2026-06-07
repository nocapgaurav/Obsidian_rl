from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Property Audit Sandbox"

TARGET_README_PATH = "Readme.md"
TARGET_README_VAULT_ID = 1
TARGET_CONTENT_KEYWORDS = ["deprecated", "source", "url", "categories", "tags"]

TARGET_BUYWISE_PATH = "Clippings/Buy wisely.md"
TARGET_BUYWISE_VAULT_ID = 1
TARGET_PROPERTY_KEY = "source"

TARGET_BOOKS_BASE_PATH = "Templates/Bases/Books.base"
TARGET_BOOKS_VAULT_ID = 1
TARGET_VIEW_NAME = "Books"
TARGET_GROUP_BY = "genre"

TARGET_PROPERTIES_DISPLAY = "Source"
TARGET_SHOW_RIBBON = False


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
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


def _find_vault_item(state: Dict[str, Any], path: str, vault_id: int) -> dict:
    for item in _rows(state, "vault_items"):
        if item.get("path") == path and item.get("vault_id") == vault_id:
            return item
    return {}


def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


def eval_readme_content_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_vault_item(state, TARGET_README_PATH, TARGET_README_VAULT_ID)
    if not item:
        return 0.0
    content = _normalize_text(item.get("content"))
    return 1.0 if all(_normalize_text(kw) in content for kw in TARGET_CONTENT_KEYWORDS) else 0.0


def eval_property_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_vault_item(state, TARGET_BUYWISE_PATH, TARGET_BUYWISE_VAULT_ID)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    return 1.0 if TARGET_PROPERTY_KEY not in fm else 0.0


def eval_base_group_by_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_vault_item(state, TARGET_BOOKS_BASE_PATH, TARGET_BOOKS_VAULT_ID)
    if not item:
        return 0.0
    try:
        data = yaml.safe_load(item.get("content") or "") or {}
    except Exception:
        return 0.0
    for v in data.get("views", []) or []:
        if v.get("name") == TARGET_VIEW_NAME:
            return 1.0 if _normalize_text(v.get("groupBy")) == _normalize_text(TARGET_GROUP_BY) else 0.0
    return 0.0


def eval_properties_display_mode(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("properties_in_document")) == _normalize_text(TARGET_PROPERTIES_DISPLAY) else 0.0


def eval_ribbon_hidden(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    val = rows[0].get("show_ribbon")
    if val is None:
        return 0.0
    return 1.0 if val == TARGET_SHOW_RIBBON else 0.0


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
