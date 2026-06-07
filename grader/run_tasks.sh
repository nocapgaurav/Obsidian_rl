#!/bin/bash
# Run task graders for RL environment
# Usage: ./run_tasks.sh [task_id]

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
TASKS_DIR="$SCRIPT_DIR/tasks"
STAGING_DIR="$SCRIPT_DIR/staging"

# Check if a specific task ID is provided
if [ -n "$1" ]; then
    TASK_ID="$1"
    # Try tasks first, then staging
    TASK_DIR="$TASKS_DIR/$TASK_ID"
    if [[ ! -d "$TASK_DIR" ]]; then
        TASK_DIR="$STAGING_DIR/$TASK_ID"
    fi

    if [ ! -d "$TASK_DIR" ]; then
        echo "Error: Task directory not found in tasks/ or staging/: $TASK_ID"
        exit 1
    fi

    echo "Running grader for task: $TASK_ID"
    cd "$REPO_ROOT"

    # Run the grader
    python3 -c "
import sys
import json
sys.path.insert(0, '$REPO_ROOT')

from pathlib import Path
from grader.core import grade_task, fetch_environment_state

task_id = '$TASK_ID'
# Search approved tasks first (grader/tasks), then staging tasks (grader/staging)
tasks_dir = Path('$SCRIPT_DIR')

# Try to fetch from API first, fall back to local export
try:
    current_state = fetch_environment_state('http://localhost:8000/api/state')
except Exception as e:
    print(f'Warning: Could not fetch from API: {e}')
    print('Using local state export...')
    from grader.core import _export_state_locally
    current_state = _export_state_locally()

result = grade_task(
    task_id=task_id,
    model_response='',
    current_state=current_state,
    tasks_dir=tasks_dir,
)

print(json.dumps(result, indent=2, default=str))
"
else
    # Run all tasks
    echo "Running all task graders..."

    # Run approved tasks first
    for task_dir in "$TASKS_DIR"/*/; do
        if [ -d "$task_dir" ] && [ -f "$task_dir/grader.py" ]; then
            task_id=$(basename "$task_dir")
            echo ""
            echo "=========================================="
            echo "Task: $task_id (approved)"
            echo "=========================================="
            "$0" "$task_id" || echo "FAILED: $task_id"
        fi
    done

    # Then run staging tasks (if staging directory exists)
    if [ -d "$STAGING_DIR" ]; then
        for task_dir in "$STAGING_DIR"/*/; do
            if [ -d "$task_dir" ] && [ -f "$task_dir/grader.py" ]; then
                task_id=$(basename "$task_dir")
                echo ""
                echo "=========================================="
                echo "Task: $task_id (staging)"
                echo "=========================================="
                "$0" "$task_id" || echo "FAILED: $task_id"
            fi
        done
    fi
fi
