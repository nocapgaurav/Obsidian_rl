"""Core helpers for loading tasks and grading results."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict
from urllib.request import urlopen


GRADER_ROOT = Path(__file__).resolve().parent


def get_task_search_dirs(*, grader_root: Path | None = None) -> tuple[Path, ...]:
    """Return task search directories in priority order (approved -> staging -> mcp)."""

    root = grader_root or GRADER_ROOT
    return (root / "tasks", root / "staging", root / "mcp")


def _coerce_grader_root(tasks_dir: Path | None) -> Path:
    """Infer the grader root from a caller-provided tasks_dir, if any."""

    if tasks_dir is None:
        return GRADER_ROOT

    # Accept either the grader root itself, or a concrete tasks/staging/mcp directory.
    if tasks_dir.name in {"tasks", "staging", "mcp"}:
        return tasks_dir.parent
    return tasks_dir


def resolve_task_dir(*, task_id: str, tasks_dir: Path | None = None) -> Path:
    """Resolve a task directory by searching `tasks/`, then `staging/`, then `mcp/`."""

    grader_root = _coerce_grader_root(tasks_dir)
    search_dirs = get_task_search_dirs(grader_root=grader_root)

    for search_dir in search_dirs:
        candidate = search_dir / task_id
        if candidate.exists():
            return candidate

    raise FileNotFoundError(
        f"Task '{task_id}' not found in {', '.join(str(d) for d in search_dirs)}"
    )


def fetch_environment_state(state_url: str) -> Dict[str, Any]:
    """Fetch the current environment state from the backend."""

    try:
        with urlopen(state_url) as response:  # type: ignore[arg-type]
            payload = response.read()
        data = json.loads(payload)
        if isinstance(data, dict) and "state" in data and isinstance(data["state"], dict):
            return data["state"]
        return data
    except Exception:
        return _export_state_locally()


def _export_state_locally() -> Dict[str, Any]:
    """Fallback export using the backend state service directly."""

    backend_root = Path(__file__).resolve().parents[1] / "backend"
    if backend_root.exists() and str(backend_root) not in sys.path:
        sys.path.append(str(backend_root))

    os.environ.setdefault("ALEMBIC_RUNNING", "1")

    from app.services import state_service  # type: ignore

    loop = asyncio.new_event_loop()
    try:
        asyncio.set_event_loop(loop)
        exported = loop.run_until_complete(state_service.export_state())
    finally:
        loop.close()
        asyncio.set_event_loop(None)

    if isinstance(exported, dict) and isinstance(exported.get("state"), dict):
        return exported["state"]
    return exported


def _load_module(module_path: Path):
    spec = importlib.util.spec_from_file_location(module_path.stem, module_path)
    if not spec or not spec.loader:
        raise ImportError(f"Unable to load grader module from {module_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def grade_task(
    *,
    task_id: str,
    model_response: str,
    current_state: Dict[str, Any],
    tasks_dir: Path | None = None,
) -> Dict[str, Any]:
    """Execute a task's grader and return reward + metadata."""

    task_dir = resolve_task_dir(task_id=task_id, tasks_dir=tasks_dir)

    grader_path = task_dir / "grader.py"
    if not grader_path.exists():
        raise FileNotFoundError(f"Grader not found for task '{task_id}'")

    module = _load_module(grader_path)
    if not hasattr(module, "grader_fn"):
        raise AttributeError(f"Task '{task_id}' grader does not define grader_fn")

    grader_fn = getattr(module, "grader_fn")
    result = grader_fn(model_response=model_response, current_state=current_state)
    if isinstance(result, dict) and "reward" in result and "metadata" in result:
        return result

    score = float(result.get("score", result.get("reward", 0.0))) if isinstance(result, dict) else 0.0
    metadata = result.get("metadata", result) if isinstance(result, dict) else {"score": score}
    return {
        "reward": score,
        "metadata": metadata,
    }


__all__ = [
    "fetch_environment_state",
    "get_task_search_dirs",
    "grade_task",
    "resolve_task_dir",
]
