from __future__ import annotations

import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Japan Travel Series"
TARGET_BOOKMARK_NOTE_PATH = "Notes/2023-09-12 Meeting with Steph.md"
TARGET_PROPERTY_NAME = "aliases"
TARGET_PROPERTY_TYPE = "date"
TARGET_DATE_FORMAT = "YYYY/MM/DD"
TARGET_FOLDER_PATH = "Clippings"
TARGET_SHOW_RIBBON = False
TARGET_AUTO_PAIR_MARKDOWN = False
TARGET_SEARCH_MORE_CONTEXT = True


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


# --- Eval Functions (one per action) ------------------------------------

def eval_markdown_note_created(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_NOTE_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "markdown":
            return 1.0
    return 0.0


def eval_file_bookmark_created(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    target_id = None
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_BOOKMARK_NOTE_PATH:
            target_id = item.get("id")
            break
    if target_id is None:
        return 0.0
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == target_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


def eval_property_type_changed(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 1.0 if _normalize_text(pt.get("type")) == _normalize_text(TARGET_PROPERTY_TYPE) else 0.0
    return 0.0


def eval_templates_date_format(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("date_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_DATE_FORMAT).strip() else 0.0


def eval_new_notes_folder(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_notes_folder")) == _normalize_text(TARGET_FOLDER_PATH) else 0.0


def eval_show_ribbon(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_ribbon") == TARGET_SHOW_RIBBON else 0.0


def eval_auto_pair_markdown_syntax(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("auto_pair_markdown_syntax") == TARGET_AUTO_PAIR_MARKDOWN else 0.0


def eval_search_show_more_context(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "search_preferences")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("show_more_context") == TARGET_SEARCH_MORE_CONTEXT else 0.0


# --- Entry Point --------------------------------------------------------
def grader_fn(
    model_response: str,
    current_state: Dict[str, Any],
    **kwargs: Any,
) -> Dict[str, Any]:
    return run_evaluation_criteria(
        model_response=model_response,
        current_state=current_state,
        eval_globals=globals(),
        **kwargs,
    )


__all__ = ["grader_fn"]
