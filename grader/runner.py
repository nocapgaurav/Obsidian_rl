#!/usr/bin/env python3
"""Runner for executing and grading a single task."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from core import grade_task, fetch_environment_state


def main() -> None:
    parser = argparse.ArgumentParser(description="Run and grade a single task")
    parser.add_argument("task_id", help="Task ID to run")
    parser.add_argument(
        "--state-url",
        default="http://localhost:8000/api/v2/state",
        help="URL to fetch environment state (default: http://localhost:80/api/v2/state)"
    )
    parser.add_argument(
        "--output",
        help="Output file to write results (optional)"
    )
    parser.add_argument(
        "--model-response",
        default="Task completed successfully.",
        help="Model response to grade (default: 'Task completed successfully.')"
    )
    parser.add_argument(
        "--scope",
        default="user",
        choices=["user", "global"],
        help="State scope to fetch (default: user)"
    )

    args = parser.parse_args()

    try:
        # Fetch current environment state
        print(f"Fetching state from {args.state_url}?scope={args.scope}...", file=sys.stderr)
        state_url = f"{args.state_url}?scope={args.scope}"
        current_state = fetch_environment_state(state_url)

        # Grade the task
        print(f"Grading task: {args.task_id}...", file=sys.stderr)
        tasks_dir = Path(__file__).parent / "tasks"
        result = grade_task(
            task_id=args.task_id,
            model_response=args.model_response,
            current_state=current_state,
            tasks_dir=tasks_dir
        )

        # Extract reward
        reward = result.get("reward", 0.0)
        metadata = result.get("metadata", {})

        # Build output
        output = {
            "task_id": args.task_id,
            "reward": reward,
            "metadata": metadata,
            "model_response": args.model_response,
        }

        # Write to file if specified
        if args.output:
            output_path = Path(args.output)
            output_path.write_text(json.dumps(output, indent=2))
            print(f"Results written to {output_path}", file=sys.stderr)

        # Print result
        print(json.dumps(output, indent=2))
        print(f"\nReward: {reward}", file=sys.stderr)

        sys.exit(0)

    except FileNotFoundError as e:
        print(f"Error: {e}", file=sys.stderr)
        print("Make sure the task exists in grader/tasks/ directory", file=sys.stderr)
        sys.exit(2)
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        import traceback
        traceback.print_exc(file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
