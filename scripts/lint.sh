#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")"/.. && pwd)"
BACKEND_DIR="${REPO_ROOT}/backend"

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required to run linting. Install uv and retry." >&2
  exit 1
fi

echo "Ensuring backend dependencies are installed..."
( cd "$BACKEND_DIR" && ./build.sh > /dev/null )

echo "Running Ruff..."
( cd "$BACKEND_DIR" && uv run ruff check app --config ruff.toml )

echo "Running mypy..."
( cd "$BACKEND_DIR" && uv run mypy app --config-file mypy.ini )

echo "Lint checks completed successfully."

