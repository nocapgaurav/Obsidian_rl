from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NEW_NAME = "Emergent Cognition in Multi-Agent Systems"
TARGET_VAULT_ID = 2
TARGET_BASE_NAME = "Paper References"
TARGET_QUERY = "tag:#neuroscience"
TARGET_DATE_FORMAT = "DD-MMM-YYYY"
TARGET_BASE_PATH = "Templates/Bases/Books.base"
TARGET_VIEW_NAME = "Books"
TARGET_GROUP_BY = "genre"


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


def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_NEW_NAME) else 0.0
    return 0.0


def eval_base_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_BASE_NAME)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("name")) == target and item.get("kind") == "base":
            return 1.0
    return 0.0


def eval_search_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_QUERY)
    for bm in _rows(state, "bookmarks"):
        if bm.get("kind") == "search" and _normalize_text(bm.get("query")) == target:
            return 1.0
    return 0.0


def eval_use_wikilinks_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("use_wikilinks") == False else 0.0


def eval_inline_title_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("inline_title") == False else 0.0


def eval_auto_pair_markdown_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("auto_pair_markdown_syntax") == False else 0.0


def eval_readable_line_length_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("readable_line_length") == False else 0.0


def eval_templates_date_format(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    actual = rows[0].get("date_format") or ""
    return 1.0 if str(actual).strip() == str(TARGET_DATE_FORMAT).strip() else 0.0


def eval_base_group_by_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_BASE_PATH:
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views", []) or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    return 1.0 if _normalize_text(v.get("groupBy")) == _normalize_text(TARGET_GROUP_BY) else 0.0
            return 0.0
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
