#!/usr/bin/env bash
# UserPromptSubmit hook: re-inject the `rl_components` rules from CLAUDE.md
# into Claude's context on every prompt, so the "check rl_components first"
# rule isn't forgotten across long conversations.
set -euo pipefail

CLAUDE_MD="${CLAUDE_PROJECT_DIR:-.}/CLAUDE.md"
[ -f "$CLAUDE_MD" ] || exit 0

awk '/^## Reusable Components/{p=1;print;next} p && /^## /{p=0} p' "$CLAUDE_MD"
