from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_README_PATH = "Readme.md"
TARGET_HANDOVER_KEYWORDS = ["handover", "hand over", "hand-over", "transition", "transfer"]
TARGET_CONTACT_TEAM = "Knowledge Management"
TARGET_PROPERTY_NAME = "aliases"
TARGET_PROPERTY_TYPE = "tags"
TARGET_VAULT_NAME = "Voidashi"
TARGET_BOOKMARK_GROUP_NAME = "Onboarding Resources"
TARGET_DEFAULT_VIEW = "Reading view"
TARGET_AUTO_UPDATES = False
TARGET_DEFAULT_LOCATION = "In the folder specified below"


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


def _find_readme(state: Dict[str, Any]) -> dict | None:
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_README_PATH:
            return item
    return None


# --- Eval Functions -----------------------------------------------------

def eval_readme_mentions_handover(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    readme = _find_readme(state)
    if not readme:
        return 0.0
    content = _normalize_text(readme.get("content"))
    return 1.0 if any(kw in content for kw in TARGET_HANDOVER_KEYWORDS) else 0.0


def eval_readme_mentions_contact(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    readme = _find_readme(state)
    if not readme:
        return 0.0
    content = _normalize_text(readme.get("content"))
    return 1.0 if _normalize_text(TARGET_CONTACT_TEAM) in content else 0.0


def eval_property_type_changed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 1.0 if _normalize_text(pt.get("type")) == _normalize_text(TARGET_PROPERTY_TYPE) else 0.0
    return 0.0


def eval_vault_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 0.0
    return 1.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for grp in _rows(state, "bookmark_groups"):
        if _normalize_text(grp.get("name")) == _normalize_text(TARGET_BOOKMARK_GROUP_NAME):
            return 1.0
    return 0.0


def eval_default_view_new_tabs(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_view_new_tabs")) == _normalize_text(TARGET_DEFAULT_VIEW) else 0.0


def eval_auto_updates_disabled(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "user_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("auto_updates_enabled") == TARGET_AUTO_UPDATES else 0.0


def eval_default_location_new_notes(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("default_location_new_notes")) == _normalize_text(TARGET_DEFAULT_LOCATION) else 0.0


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
