from __future__ import annotations

import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_ID = 2
TARGET_VAULT_NAME = "2026 Resolutions"
TARGET_ACCENT_COLOR = "#00b386"
TARGET_NOTE_NAME = "2026 Resolution Overview"
TARGET_ITEM_NAME = "Minimal Theme"
TARGET_PROPERTY_KEY = "status"
TARGET_PROPERTY_VALUE = "Completed"
TARGET_SEARCH_QUERY = "tag:#resolution"
TARGET_DEFAULT_NOTE_LOCATION = "Same folder as current file"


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


def _strip_wikilinks(value: Any) -> str:
    """Remove [[ and ]] wikilink wrappers from a value."""
    text = str(value or "")
    return re.sub(r"\[\[|\]\]", "", text)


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


def _find_item_by_name(state: Dict[str, Any], name: str) -> dict:
    """Find a vault item by its name."""
    target = _normalize_text(name)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target:
            return item
    return {}


# --- Evaluation Functions ------------------------------------------------

def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME) else 0.0
    return 0.0


def eval_accent_color_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("accent_color")) == _normalize_text(TARGET_ACCENT_COLOR) else 0.0


def eval_note_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_NOTE_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "markdown":
            return 1.0
    return 0.0


def eval_property_status_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    item = _find_item_by_name(state, TARGET_ITEM_NAME)
    if not item:
        return 0.0
    fm = _parse_frontmatter(item.get("content") or "")
    status = fm.get(TARGET_PROPERTY_KEY)
    if status is None:
        return 0.0
    if isinstance(status, list):
        for val in status:
            if _normalize_text(_strip_wikilinks(val)) == _normalize_text(TARGET_PROPERTY_VALUE):
                return 1.0
        return 0.0
    return 1.0 if _normalize_text(_strip_wikilinks(status)) == _normalize_text(TARGET_PROPERTY_VALUE) else 0.0


def eval_search_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_SEARCH_QUERY)
    for bm in _rows(state, "bookmarks"):
        if bm.get("kind") == "search" and _normalize_text(bm.get("query")) == target:
            return 1.0
    return 0.0


def eval_default_note_location_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_location_new_notes")) == _normalize_text(TARGET_DEFAULT_NOTE_LOCATION) else 0.0


def eval_reading_view_preview_enabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "page_preview_settings")
    if not rows:
        return 0.0
    val = rows[0].get("reading_view")
    return 1.0 if val in (True, 1, "1", "true", "True") else 0.0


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
