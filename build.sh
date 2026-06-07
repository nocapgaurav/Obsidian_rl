#!/usr/bin/env bash
# Calls pull_db.sh first (skips if DB exists, pulls from S3 if missing or --force-pull), then builds.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_CONFIG="${REPO_ROOT}/app.config"

if [[ "${1:-}" == "fp" || "${1:-}" == "--force-pull" ]]; then
    "$REPO_ROOT/scripts/pull_db.sh" --force-pull
else
    "$REPO_ROOT/scripts/pull_db.sh"
fi

PROJECT_INFO=$(APP_CONFIG_PATH="$APP_CONFIG" python3 - <<'PY'
import json, os, pathlib, re
config_path = pathlib.Path(os.environ.get("APP_CONFIG_PATH", "app.config"))
try:
    data = json.loads(config_path.read_text())
except (FileNotFoundError, json.JSONDecodeError):
    data = {}
name = data.get("project_name") or "rl-env"
slug = re.sub(r"[^a-z0-9_.-]+", "-", name.lower()).strip("-") or "rl-env"
print(f"{name}::{slug}")
PY
)
PROJECT_NAME="${PROJECT_INFO%%::*}"
PROJECT_SLUG="${PROJECT_INFO##*::}"
IMAGE_NAME="${PROJECT_SLUG}:latest"

echo ""
echo "Building Docker image '${IMAGE_NAME}' for project '${PROJECT_NAME}'..."
docker build -t "${IMAGE_NAME}" "${REPO_ROOT}"
echo "Done."
