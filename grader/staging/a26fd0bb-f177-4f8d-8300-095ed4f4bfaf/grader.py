from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Review Sprint Tracker"
TARGET_TEMPLATE_LOCATION = "Templates/Journal Template"
TARGET_TIME_FORMAT = "HH:mm:ss"
TARGET_DEFAULT_VIEW = "Reading view"
TARGET_COLLAPSE_RESULTS = True
TARGET_INDENT_WIDTH = 2
TARGET_RATING = "9"
TARGET_AUTHOR = "Kevin Kelly"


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


def _find_book_by_author(state: Dict[str, Any], author_name: str) -> dict:
    """Find a book vault item by author name in frontmatter."""
    for item in _rows(state, "vault_items"):
        if item.get("kind") != "markdown":
            continue
        fm = _parse_frontmatter(item.get("content") or "")
        cats = fm.get("categories", [])
        if not isinstance(cats, list):
            cats = [cats]
        authors = fm.get("author", [])
        if not isinstance(authors, list):
            authors = [authors]
        is_book = any("Books" in str(c) for c in cats)
        has_author = any(author_name in str(a) for a in authors)
        if is_book and has_author:
            return item
    return {}


# --- Evaluation Functions -----------------------------------------------
def eval_tracker_note_created(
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


def eval_daily_notes_template_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("template_file_location") or ""
    return (
        1.0
        if _normalize_text(actual) == _normalize_text(TARGET_TEMPLATE_LOCATION)
        else 0.0
    )


def eval_templates_time_format_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("time_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_TIME_FORMAT).strip() else 0.0


def eval_default_view_reading(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("default_view_new_tabs") or ""
    return (
        1.0
        if _normalize_text(actual) == _normalize_text(TARGET_DEFAULT_VIEW)
        else 0.0
    )


def eval_search_collapse_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("collapse_results") == TARGET_COLLAPSE_RESULTS else 0.0


def eval_indent_width_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    try:
        return (
            1.0
            if int(rows[0].get("indent_visual_width")) == TARGET_INDENT_WIDTH
            else 0.0
        )
    except (TypeError, ValueError):
        return 0.0


def eval_book_rating_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    book = _find_book_by_author(state, TARGET_AUTHOR)
    if not book:
        return 0.0
    fm = _parse_frontmatter(book.get("content") or "")
    actual = fm.get("rating")
    return (
        1.0
        if _normalize_text(actual) == _normalize_text(TARGET_RATING)
        else 0.0
    )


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
