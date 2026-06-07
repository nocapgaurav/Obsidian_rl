#!/usr/bin/env python3
"""Entry point for running automated grading tasks."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Add grader directory to path so we can import core
GRADER_ROOT = Path(__file__).resolve().parent
if str(GRADER_ROOT) not in sys.path:
    sys.path.insert(0, str(GRADER_ROOT))

from core import get_task_search_dirs


def list_tasks() -> None:
    tasks_dir, staging_dir = get_task_search_dirs(grader_root=GRADER_ROOT)

    def _list_task_ids(base: Path) -> list[str]:
        if not base.exists():
            return []
        task_ids: list[str] = []
        for task_dir in sorted(base.iterdir()):
            if not task_dir.is_dir() or task_dir.name.startswith("."):
                continue
            if (task_dir / "grader.py").exists() or (task_dir / "task.json").exists():
                task_ids.append(task_dir.name)
        return task_ids

    approved = _list_task_ids(tasks_dir)
    staging = [tid for tid in _list_task_ids(staging_dir) if tid not in set(approved)]

    if not approved and not staging:
        print("No grader tasks found. Add task folders under grader/tasks or grader/staging.")
        return
    print("Available tasks:")
    for task_id in approved:
        print(f"- {task_id} (approved)")
    for task_id in staging:
        print(f"- {task_id} (staging)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true", help="List available grader tasks and exit")
    args = parser.parse_args()

    if args.list:
        list_tasks()
    else:
        print("Implement grader task execution logic in grader/run.py")


if __name__ == "__main__":
    main()
