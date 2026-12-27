"""Application-level, synchronous generation orchestration."""
import math
import secrets
import time
from typing import Callable

from app.configuration import GenerationPolicyConfiguration, load_configuration
from app.application.contracts import (
    GenerationJobRequirements, GenerationJobResult, GenerationRunOutcome,
    ProgressEvent, ProgressKind, ProgressReporter, TerminationReason,
)
from app.services.contracts import ServiceErrorCode, ServiceStatus
from app.services.floor_plan.service import prepare_and_generate


def generation_budget(request: GenerationJobRequirements, policy: GenerationPolicyConfiguration) -> float:
    if not isinstance(request, GenerationJobRequirements):
        raise ValueError("a GenerationJobRequirements is required")
    budget = policy.default_budget_seconds if request.budget_seconds is None else request.budget_seconds
    if type(budget) not in (int, float) or not math.isfinite(budget) or not 0 < budget <= policy.maximum_budget_seconds:
        raise ValueError("generation budget must be positive and within the configured maximum")
    return budget


def generate_job(request: GenerationJobRequirements, *, progress: ProgressReporter | None = None,
                 checkpoint: Callable[[GenerationRunOutcome], None] | None = None,
                 deadline: float | None = None, retain_runs: bool = True,
                 policy: GenerationPolicyConfiguration | None = None) -> GenerationJobResult:
    """Run complete pipelines under a cooperative monotonic deadline.

    Synchronous Core operations cannot be forcibly interrupted by this deadline.
    Invalid requests and configuration raise ValueError; service errors are retained
    in the final run outcome and terminate the job where appropriate.
    """
    started = time.monotonic()
    policy = policy or load_configuration().generation_policy
    budget = generation_budget(request, policy)
    deadline = min(deadline, started + budget) if deadline is not None else started + budget
    initial_seed = secrets.randbelow(2**31 - 1) + 1
    runs: list[GenerationRunOutcome] = []
    selected = None
    run_count = 0
    termination = TerminationReason.BUDGET_EXHAUSTED
    retryable = {ServiceErrorCode.INFEASIBLE_REQUIREMENTS, ServiceErrorCode.ATTEMPTS_EXHAUSTED,
                 ServiceErrorCode.EVALUATION_FAILED}
    while time.monotonic() < deadline:
        run_count += 1
        number = run_count
        if progress:
            progress(ProgressEvent(ProgressKind.RUN_STARTED, number))
        result = prepare_and_generate(request.generation, deadline=deadline, progress=progress, run_number=number,
                                      base_seed=(initial_seed + number - 2) % (2**31 - 1) + 1)
        score = None
        value = result.value
        if result.status is ServiceStatus.SUCCEEDED and value is not None and value.final_available_floor_plan is not None and value.latest_completed_stage == "architectural_evaluation" and value.architectural_evaluation is not None:
            evaluation = value.architectural_evaluation.result
            if evaluation.passed_critical and math.isfinite(evaluation.total_score):
                score = evaluation.total_score
        acceptable = score is not None and score >= policy.minimum_score
        run = GenerationRunOutcome(number, result, score, acceptable)
        if not retain_runs:
            runs.clear()
        runs.append(run)
        if acceptable and (selected is None or score > selected.score):
            selected = run
            if checkpoint is not None:
                checkpoint(run)
        if progress:
            progress(ProgressEvent(ProgressKind.RUN_OUTCOME, number,
                outcome=result.error.code.value.lower() if result.error else result.status.value))
            quality = ("invalid" if score is None else "below_minimum" if not acceptable
                       else "target_reached" if score >= policy.desired_score else "acceptable")
            progress(ProgressEvent(ProgressKind.QUALITY, number, outcome=quality, score=score))
        if acceptable and score >= policy.desired_score:
            termination = TerminationReason.TARGET_REACHED
            break
        if result.error is not None:
            if result.error.code is ServiceErrorCode.GENERATION_TIMEOUT:
                break
            if result.error.code not in retryable:
                termination = TerminationReason.ERROR
                break
        elif result.status is not ServiceStatus.SUCCEEDED:
            termination = TerminationReason.ERROR
            break
        if time.monotonic() < deadline and progress:
            progress(ProgressEvent(ProgressKind.RETRY, number + 1))
    if progress:
        progress(ProgressEvent(ProgressKind.FINISHED, run_count, outcome=termination.value, score=selected.score if selected else None))
    return GenerationJobResult(policy, budget, tuple(runs), selected, termination)
