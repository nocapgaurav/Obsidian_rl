#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <task_uuid>" >&2
  exit 1
fi

TASK_ID="$1"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TASK_DIR="$SCRIPT_DIR/tasks/$TASK_ID"

if [[ ! -d "$TASK_DIR" ]]; then
  echo "Task directory not found: $TASK_DIR" >&2
  exit 1
fi

if [[ ! -f "$TASK_DIR/grader.py" ]]; then
  echo "grader.py missing in $TASK_DIR" >&2
  exit 1
fi

if [[ ! -f "$TASK_DIR/auxiliary_data.json" ]]; then
  echo "auxiliary_data.json missing in $TASK_DIR" >&2
  exit 1
fi

PYTHONPATH="$REPO_ROOT/backend" TASK_DIR="$TASK_DIR" python3 <<'PY'
import asyncio
import importlib.util
import json
import os
from pathlib import Path

from app.services import state_service


def load_grader(task_dir: Path):
    grader_path = task_dir / "grader.py"
    spec = importlib.util.spec_from_file_location(f"grader_{task_dir.name}", grader_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Failed to load grader from {grader_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_criteria(task_dir: Path):
    aux_path = task_dir / "auxiliary_data.json"
    data = json.loads(aux_path.read_text(encoding="utf-8"))
    return data.get("evaluation_criterias", [])


async def export_state():
    return await state_service.export_state()


def main() -> None:
    task_dir = Path(os.environ["TASK_DIR"]).resolve()
    module = load_grader(task_dir)
    criteria = load_criteria(task_dir)
    state_payload = asyncio.run(export_state())
    result = module.grader_fn(
        model_response="",
        current_state=state_payload,
        evaluation_criterias=criteria,
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
PY
