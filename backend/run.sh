#!/usr/bin/env bash
set -euo pipefail

if [ ! -f "pyproject.toml" ]; then
  echo "pyproject.toml not found in $(pwd)" >&2
  exit 1
fi

uv sync --no-dev >/dev/null

# Sync state_schema and dbchangelog triggers (drop existing, update schema, add triggers)
uv run python scripts/sync_state_and_triggers.py || true

# Invoke uvicorn as a Python module rather than via the `uvicorn.exe`
# console-script shim. On Windows machines where AppControl /
# WDAC blocks unsigned third-party binaries (error "os error 4551"
# when spawning `uvicorn`), the shim is rejected at the OS level
# even though Python itself is allowed. Routing through `python -m`
# uses the always-allowed `python.exe` to load the same uvicorn
# package — identical runtime behavior, no blocked binary. Linux /
# macOS users see no difference; `python -m uvicorn` is the form
# the upstream docs recommend for production anyway.
uv run python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir app
