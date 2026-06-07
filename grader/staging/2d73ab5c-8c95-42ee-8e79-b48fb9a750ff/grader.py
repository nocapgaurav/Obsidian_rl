from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_BOOK_NAME = "The Machine Stops"
TARGET_PROPERTY_KEY = "rating"
TARGET_PROPERTY_VALUE = "9"

TARGET_CANVAS_NAME = "Sci-Fi Themes"

TARGET_COLOR_SCHEME = "Light"

TARGET_SOURCE_ITEM_NAME = "Evergreen notes turn ideas into objects that you can manipulate"
TARGET_WIKILINK = "[[Obsidian]]"

TARGET_TIME_FORMAT = "hh:mm A"

TARGET_ATTACHMENT_LOCATION = "Same folder as current file"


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


def _get_frontmatter_value(content: str, key: str) -> str:
    """Extract a simple scalar value from YAML frontmatter."""
    if not content or not content.startswith("---"):
        return ""
    parts = content.split("---", 2)
    if len(parts) < 3:
        return ""
    fm_text = parts[1]
    pattern = rf"^{re.escape(key)}:\s*(.+)$"
    match = re.search(pattern, fm_text, re.MULTILINE)
    if match:
        val = match.group(1).strip().strip('"').strip("'")
        return val
    return ""


def _find_item_by_name(state: Dict[str, Any], name: str, kind: str = None) -> Dict[str, Any]:
    """Find a vault item by name, optionally filtering by kind."""
    target = _normalize_text(name)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target:
            if kind is None or item.get("kind") == kind:
                return item
    return {}


# --- Evaluation Functions -----------------------------------------------
def eval_book_rating_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_BOOK_NAME, kind="markdown")
    if not item:
        return 0.0
    content = item.get("content") or ""
    actual_rating = _get_frontmatter_value(content, TARGET_PROPERTY_KEY)
    return 1.0 if _normalize_text(actual_rating) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


def eval_canvas_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_CANVAS_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "canvas":
            return 1.0
    return 0.0


def eval_color_scheme_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("base_color_scheme") or ""
    return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_COLOR_SCHEME) else 0.0


def eval_mention_promoted_to_wikilink(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_SOURCE_ITEM_NAME, kind="markdown")
    if not item:
        return 0.0
    content = item.get("content") or ""
    return 1.0 if TARGET_WIKILINK in content else 0.0


def eval_templates_time_format_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = str(rows[0].get("time_format") or "").strip()
    return 1.0 if actual == TARGET_TIME_FORMAT else 0.0


def eval_attachment_location_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("default_location_new_attachments") or ""
    return 1.0 if _normalize_text(actual) == _normalize_text(TARGET_ATTACHMENT_LOCATION) else 0.0


# --- Grader Entry Point -------------------------------------------------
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
