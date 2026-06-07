#!/usr/bin/env bash
set -euo pipefail

# This script lives at the repo root; run from there so relative paths resolve.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

# Several graders `import yaml`. PyYAML is installed only in the backend venv
# (declared in backend/pyproject.toml + uv.lock), NOT in the python:3.13-slim
# system interpreter that also sits on PATH inside the image. Pin to the venv
# interpreter so `import yaml` (and other backend deps) resolve.
VENV_PY="$REPO_ROOT/backend/.venv/bin/python"
if [[ -x "$VENV_PY" ]]; then
  exec "$VENV_PY" grader/run.py "$@"
fi

# Fallback when the venv isn't materialized (e.g. a fresh dev checkout):
# anchor uv to the backend project so it uses backend's locked dependencies.
exec uv run --project backend python grader/run.py "$@"
