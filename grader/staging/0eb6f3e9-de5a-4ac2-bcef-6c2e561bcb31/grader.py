from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml
from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_DELETE_PATH = "Notes/Product usage analysis.md"
TARGET_PROPERTY_NOTE_PATH = "Notes/Minimal Theme.md"
TARGET_PROPERTY_KEY = "status"
TARGET_PROPERTY_VALUE = "Completed"
TARGET_BASE_PATH = "Templates/Bases/Ratings.base"
TARGET_VIEW_NAME = "Ratings"
TARGET_SORT_PROPERTY = "note.rating"
TARGET_VAULT_NAME = "Sprint 8 Workspace"
TARGET_TEMPLATE_LOCATION = "Templates/Daily Note Template"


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


def _strip_wikilinks(text: str) -> str:
    """Remove [[...]] wikilink brackets from text."""
    return text.replace("[[", "").replace("]]", "")


# ── eval: Delete Vault Item ────────────────────────────────────────────
def eval_vault_item_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) == _normalize_text(TARGET_DELETE_PATH):
            return 0.0
    return 1.0


# ── eval: Update Property Value on Note ─────────────────────────────────
def eval_property_value_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) == _normalize_text(TARGET_PROPERTY_NOTE_PATH):
            fm = _parse_frontmatter(item.get("content") or "")
            actual = fm.get(TARGET_PROPERTY_KEY)
            if actual is None:
                return 0.0
            target_norm = _normalize_text(_strip_wikilinks(TARGET_PROPERTY_VALUE))
            if isinstance(actual, list):
                for v in actual:
                    if _normalize_text(_strip_wikilinks(str(v))) == target_norm:
                        return 1.0
                return 0.0
            return 1.0 if _normalize_text(_strip_wikilinks(str(actual))) == target_norm else 0.0
    return 0.0


# ── eval: Update Base View Sort Order ──────────────────────────────────
def eval_base_sort_updated(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if _normalize_text(item.get("path")) == _normalize_text(TARGET_BASE_PATH):
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views", []) or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    sort_list = v.get("sort", []) or []
                    for s in sort_list:
                        if not isinstance(s, dict):
                            continue
                        prop = s.get("property") or s.get("column") or s.get("by") or ""
                        if _normalize_text(prop) == _normalize_text(TARGET_SORT_PROPERTY):
                            return 1.0
            return 0.0
    return 0.0


# ── eval: Create New Vault ─────────────────────────────────────────────
def eval_vault_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_VAULT_NAME)
    for v in _rows(state, "vaults"):
        if _normalize_text(v.get("name")) == target:
            return 1.0
    return 0.0


# ── eval: Set Daily Notes Template File Location ───────────────────────
def eval_daily_notes_template_set(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return 1.0 if _normalize_text(rows[0].get("template_file_location")) == _normalize_text(TARGET_TEMPLATE_LOCATION) else 0.0


# ── Grader entry point ─────────────────────────────────────────────────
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
