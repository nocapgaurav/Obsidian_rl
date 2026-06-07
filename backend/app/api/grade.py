"""Grade API routes.

Provides endpoint for grading tasks using the internal grader infrastructure.
"""

from __future__ import annotations

import json
import sys
import traceback
from pathlib import Path
from typing import Any, Dict

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services import state_service

# Ensure grader is importable
# The grader directory is at the root level of the project
# Find root directory (where grader/ exists)
_current_file = Path(__file__).resolve()
_root_dir = _current_file.parents[3]  # backend/app/api -> root
if str(_root_dir) not in sys.path:
    sys.path.insert(0, str(_root_dir))

try:
    from grader.core import get_task_search_dirs, grade_task, resolve_task_dir
except ImportError as e:
    print(f"Failed to import grader: {e}")
    raise


router = APIRouter(prefix="/grade", tags=["grade"])


class GradeRequest(BaseModel):
    """Request model for grading a task."""

    task_key: str = Field(..., description="The ID of the task to grade")
    model_response: str = Field(default="", description="The response from the model to evaluate")


class GradeResponse(BaseModel):
    """Response model for grading result."""

    reward: float | int = Field(..., description="The calculated reward/score for the task")
    metadata: Dict[str, Any] = Field(default_factory=dict, description="Additional grading metadata")


def _load_auxiliary_data(task_id: str, *, tasks_dir: Path) -> Dict[str, Any]:
    """Load auxiliary data for a task."""
    task_dir = resolve_task_dir(task_id=task_id, tasks_dir=tasks_dir)
    aux_data_path = task_dir / "auxiliary_data.json"
    if not aux_data_path.exists():
        return {}
    try:
        with open(aux_data_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


@router.post("", response_model=GradeResponse)
async def grade_endpoint(request: GradeRequest):
    """
    Grade a task based on the current environment state.

    This endpoint:
    1. Fetches the current database state
    2. Invokes the task-specific grader
    3. Returns the reward and any metadata

    Args:
        request: GradeRequest containing task_id and model_response

    Returns:
        GradeResponse with reward and metadata

    Raises:
        HTTPException: 404 if task not found, 500 for grading errors
    """
    try:
        # Fetch current state using the state service
        state_result = await state_service.export_state()
        
        # Extract the 'state' portion (which contains table data)
        if isinstance(state_result, dict) and "state" in state_result:
            current_state = state_result["state"]
        else:
            current_state = state_result

        # Determine grader root directory (where grader/tasks and grader/staging live)
        # Search approved tasks first, then staging tasks
        tasks_dir = _root_dir / "grader"

        # Load auxiliary data to get evaluation criteria mapping
        auxiliary_data = _load_auxiliary_data(request.task_key, tasks_dir=tasks_dir)
        evaluation_criterias = auxiliary_data.get("evaluation_criterias", [])

        # Create mapping from name to eval_function_name
        name_to_function = {
            criterion.get("name"): criterion.get("eval_function_name", "")
            for criterion in evaluation_criterias
        }

        # Run grading
        # The grade_task function loads the specific grader for the task_key
        # and evaluates the model_response against the current_state
        result = grade_task(
            task_id=request.task_key,
            model_response=request.model_response,
            current_state=current_state,
            tasks_dir=tasks_dir,
        )

        # Extract reward and metadata from grader result
        reward = result.get("reward", 0.0)
        metadata = result.get("metadata", {})

        if "details" in metadata and "evaluation_results" not in metadata:
            details_list = metadata.get("details", [])
            
            # Create reverse mapping: eval_function_name -> criterion name
            function_to_name = {
                criterion.get("eval_function_name", ""): criterion.get("name", "")
                for criterion in evaluation_criterias
            }

            evaluation_results = []
            for detail in details_list:
                function_name = detail.get("name", "")
                criterion_name = function_to_name.get(function_name, function_name)
                score = float(detail.get("score", 0.0))
                passed = score > 0.0

                evaluation_results.append({
                    "name": criterion_name,
                    "eval_function": function_name,
                    "score": score,
                    "passed": passed,
                })

            total_evaluations = len(evaluation_results)
            passed_evaluations = sum(1 for e in evaluation_results if e["passed"])
            average_score = (
                sum(e["score"] for e in evaluation_results) / total_evaluations 
                if total_evaluations > 0 else 0.0
            )

            metadata = {
                "evaluation_results": evaluation_results,
                "total_evaluations": total_evaluations,
                "passed_evaluations": passed_evaluations,
                "average_score": average_score,
            }

        return GradeResponse(reward=reward, metadata=metadata)

    except FileNotFoundError as e:
        # Task or grader not found
        raise HTTPException(status_code=404, detail=str(e))
    except AttributeError as e:
        # grader_fn not found in module
        raise HTTPException(status_code=400, detail=f"Invalid grader module: {str(e)}")
    except Exception as e:
        # Other errors (e.g. import error, runtime error in grader)
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Grading failed: {str(e)}")


@router.get("/health")
async def grade_health():
    """
    Health check endpoint for the grading system.

    Verifies that the grader infrastructure is properly configured.
    """
    try:
        grader_root = _root_dir / "grader"
        tasks_dir, staging_dir = get_task_search_dirs(grader_root=grader_root)

        return {
            "status": "healthy",
            "grader_available": True,
            "tasks_directory": str(tasks_dir),
            "tasks_directory_exists": tasks_dir.exists(),
            "staging_directory": str(staging_dir),
            "staging_directory_exists": staging_dir.exists(),
        }
    except Exception as e:
        return {"status": "unhealthy", "grader_available": False, "error": str(e)}