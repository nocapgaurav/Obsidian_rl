#!/usr/bin/env bash
set -euo pipefail

# Desktop dev mode: HMR for frontend, no Docker.
#
# Terminal 1:  ./run.sh --dev          # backend :8000 + frontend :3000
# Terminal 2:  ./desktop/dev.sh        # builds Tauri, launches pointed at :3000

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEV_URL="${DEV_URL:-http://localhost:3000}"

if ! command -v cargo >/dev/null 2>&1; then
    echo "Error: Rust/Cargo is required. Install from https://rustup.rs" >&2
    exit 1
fi

if ! curl -sf --max-time 2 "$DEV_URL" > /dev/null 2>&1; then
    cat >&2 <<EOF
Error: frontend dev server is not reachable at ${DEV_URL}.

In a separate terminal, from the repo root, run:
  ./run.sh --dev

Or override the URL:
  DEV_URL=http://localhost:3001 ./desktop/dev.sh
EOF
    exit 1
fi

echo "=== Building Tauri (incremental) ==="
cd "$SCRIPT_DIR/src-tauri"
cargo build

echo ""
echo "=== Launching Tauri → ${DEV_URL} ==="
echo "Edit frontend/**/*.tsx → window reloads via Next.js HMR."
echo ""
exec ./target/debug/Obsidian --url "$DEV_URL"
