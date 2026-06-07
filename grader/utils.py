"""Helper utilities for running grader evaluation criteria."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional
import json


class EvaluationConfigError(RuntimeError):
    """Raised when evaluation criteria configuration cannot be loaded."""


def _load_evaluation_criterias(
    eval_globals: Dict[str, Any],
    override: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    """Return evaluation criteria configuration.

    Prefers the provided override list; otherwise loads auxiliary_data.json that
    lives alongside the grader module file determined via eval_globals.
    """

    if override is not None:
        return override

    grader_file = eval_globals.get("__file__")
    if not grader_file:
        raise EvaluationConfigError("Unable to determine grader file path for auxiliary data lookup.")

    aux_path = Path(grader_file).with_name("auxiliary_data.json")
    if not aux_path.exists():
        raise EvaluationConfigError(f"Auxiliary data file not found at {aux_path}")

    try:
        data = json.loads(aux_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:  # pragma: no cover - configuration error
        raise EvaluationConfigError(f"Unable to parse JSON from {aux_path}: {exc}") from exc

    criterias = data.get("evaluation_criterias")
    if not isinstance(criterias, list):
        raise EvaluationConfigError(
            "Auxiliary data must include an 'evaluation_criterias' list."
        )

    return criterias


def run_evaluation_criteria(
    *,
    model_response: str,
    current_state: Dict[str, Any],
    eval_globals: Dict[str, Any],
    evaluation_criterias: Optional[List[Dict[str, Any]]] = None,
    **kwargs: Any,
) -> Dict[str, Any]:
    """Execute each evaluation criterion and return aggregated rewards."""

    criterias = _load_evaluation_criterias(eval_globals, evaluation_criterias)
    if not criterias:
        raise EvaluationConfigError("No evaluation criteria configured for grader.")

    evaluation_results: List[Dict[str, Any]] = []
    passed_count = 0
    total_score = 0.0

    for criterion in criterias:
        name = criterion.get("name", "Unnamed Criterion")
        fn_name = criterion.get("eval_function_name")
        if not isinstance(fn_name, str):
            raise EvaluationConfigError(
                f"Invalid eval_function_name for criterion '{name}': {fn_name!r}"
            )

        fn = eval_globals.get(fn_name)
        if not callable(fn):
            raise EvaluationConfigError(
                f"Evaluation function '{fn_name}' is not defined or not callable."
            )

        raw_score = fn(model_response=model_response, current_state=current_state, **kwargs)
        try:
            score = 1.0 if float(raw_score) == 1.0 else 0.0
        except Exception as exc:  # pragma: no cover - guard unexpected return values
            raise EvaluationConfigError(
                f"Evaluation function '{fn_name}' returned non-numeric result: {raw_score!r}"
            ) from exc

        passed = score == 1.0
        if passed:
            passed_count += 1
        total_score += score

        evaluation_results.append(
            {
                "name": name,
                "eval_function": fn_name,
                "score": score,
                "passed": passed,
            }
        )

    average_score = total_score / len(criterias)

    return {
        "reward": average_score,
        "metadata": {
            "evaluation_results": evaluation_results,
            "total_evaluations": len(criterias),
            "passed_evaluations": passed_count,
            "average_score": average_score,
        },
    }


__all__ = ["run_evaluation_criteria", "EvaluationConfigError"]

