from __future__ import annotations

import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_NAME = "Engineering Docs"
TARGET_FOLDER_NAME = "Runbooks"
TARGET_OLD_PROPERTY_NAME = "cssclasses"
TARGET_NEW_PROPERTY_NAME = "styles"
TARGET_BASE_PATH = "Templates/Bases/Books.base"
TARGET_GROUP_BY = "genre"
TARGET_ATTACHMENTS_FOLDER = "Media"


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


def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == _normalize_text(TARGET_VAULT_NAME):
            return 1.0
    return 0.0


def eval_folder_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_FOLDER_NAME)
            and item.get("kind") == "folder"
        ):
            return 1.0
    return 0.0


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_NEW_PROPERTY_NAME):
            new_found = True
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_OLD_PROPERTY_NAME):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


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
                if _normalize_text(v.get("groupBy") or "") == _normalize_text(TARGET_GROUP_BY):
                    return 1.0
            return 0.0
    return 0.0


def eval_attachments_folder_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("new_attachments_folder")) == _normalize_text(TARGET_ATTACHMENTS_FOLDER) else 0.0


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
