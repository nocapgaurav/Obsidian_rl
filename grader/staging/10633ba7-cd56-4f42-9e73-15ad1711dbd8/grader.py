from __future__ import annotations

import json
import re
import yaml
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_VAULT_ID = 2
TARGET_NEW_VAULT_NAME = "Meridian Project"

TARGET_NEW_ITEM_NAME = "Meridian Usage Report"
TARGET_ITEM_PARENT_PATH = "Notes"
TARGET_ITEM_VAULT_ID = 1

TARGET_PROPERTY_NOTE_PATH = "Notes/Minimal Theme.md"
TARGET_PROPERTY_KEY = "rebrand-status"

TARGET_SEARCH_QUERY = "Voidashi"

TARGET_MENTION_NOTE_PATH = "Notes/Evergreen notes turn ideas into objects that you can manipulate.md"
TARGET_WIKILINK_NAME = "Obsidian"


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
    if not content or not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


# --- Eval functions -----------------------------------------------------
def eval_vault_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for v in _rows(state, "vaults"):
        if v.get("id") == TARGET_VAULT_ID:
            return 1.0 if _normalize_text(v.get("name")) == _normalize_text(TARGET_NEW_VAULT_NAME) else 0.0
    return 0.0


def eval_vault_item_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_NEW_ITEM_NAME)
            and item.get("parent_path") == TARGET_ITEM_PARENT_PATH
            and item.get("vault_id") == TARGET_ITEM_VAULT_ID
        ):
            return 1.0
    return 0.0


def eval_property_added(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_PROPERTY_NOTE_PATH:
            fm = _parse_frontmatter(item.get("content") or "")
            return 1.0 if TARGET_PROPERTY_KEY in fm else 0.0
    return 0.0


def eval_search_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target = _normalize_text(TARGET_SEARCH_QUERY)
    for bm in _rows(state, "bookmarks"):
        if bm.get("kind") == "search" and _normalize_text(bm.get("query")) == target:
            return 1.0
    return 0.0


def eval_mention_promoted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if item.get("path") == TARGET_MENTION_NOTE_PATH:
            content = item.get("content") or ""
            wikilink = f"[[{TARGET_WIKILINK_NAME}]]"
            return 1.0 if wikilink in content else 0.0
    return 0.0


# --- Grader entry point -------------------------------------------------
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
