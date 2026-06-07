#!/usr/bin/env bash
set -euo pipefail

# Production desktop build (Tauri bundling a static export of the Next.js app).
#
# PREREQUISITE: requires `output: "export"` in frontend/next.config.mjs so
# `pnpm build` produces `frontend/out/`. CLAUDE.md currently forbids modifying
# next.config.mjs — until that lands, this script will error before bundling.
# Use ./desktop/dev.sh for day-to-day desktop dev (HMR via :3000).

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
OUT_DIR="$REPO_ROOT/frontend/out"

if ! command -v cargo >/dev/null 2>&1; then
    echo "Error: Rust/Cargo is required. Install from https://rustup.rs" >&2
    exit 1
fi

echo "=== 1/2 Building frontend (expects static export) ==="
cd "$REPO_ROOT/frontend"
pnpm build

if [ ! -d "$OUT_DIR" ]; then
    cat >&2 <<EOF
Error: $OUT_DIR was not produced.

To produce it, next.config.mjs must opt into static export, e.g.:
  const nextConfig = { output: 'export', images: { unoptimized: true }, ... };

Once that change is approved and merged, rerun ./desktop/build.sh.
EOF
    exit 1
fi

echo ""
echo "=== 2/2 Building Tauri bundle ==="
cd "$SCRIPT_DIR/src-tauri"
cargo tauri build

echo ""
echo "Done. Bundles in: $SCRIPT_DIR/src-tauri/target/release/bundle/"
