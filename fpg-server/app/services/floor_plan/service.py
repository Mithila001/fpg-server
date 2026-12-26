from __future__ import annotations

import secrets
import time
from dataclasses import dataclass, field, replace

from fpg_core.domain import FloorPlan, FloorPlanGenerationSpec

from fpg_core.floor_plan_preprocessing.api import prepare_generation_input
from fpg_core.floor_plan_preprocessing.config import PreprocessingConfig
from fpg_core.floor_plan_preprocessing.exceptions import (
    FloorPlanPreprocessingError,
    InvalidConfigurationError as PreprocessingConfigurationError,
    InvalidInputError as PreprocessingInputError,
    PreprocessingErrorCode,
)
from fpg_core.floor_plan_solver.api import generate_floor_plan
from fpg_core.floor_plan_solver.config import (
    FloorPlanSolverConfig,
    SeedPolicy,
    SeedSource,
)
from fpg_core.floor_plan_solver.contracts import FloorPlanSolveRequest, SolverStatus
from fpg_core.floor_plan_solver.exceptions import (
    FloorPlanSolverError,
    InvalidConfigurationError as SolverConfigurationError,
    InvalidInputError as SolverInputError,
)
from fpg_core.floor_plan_solver.inventory import (
    active_specification,
    prepare_refinement_request,
)

from app.configuration import ExecutionConfiguration, load_configuration
from app.services.contracts import (
    ServiceError,
    ServiceErrorCode,
    ServiceResult,
    ServiceStatus,
)
from app.services.floor_plan.contracts import (
    EffectiveGenerationConfiguration,
    FloorPlanGenerationInput,
    GenerationStageRecord,
    IntermediateGenerationResult,
    RefinementRoundRecord,
    SolverAttemptRecord,
)
from fpg_core.floor_plan_preprocessing.contracts import PreprocessingExecution


_MAX_CORE_SEED = 2**31 - 1


@dataclass(slots=True)
class _GenerationContext:
    started_at: float
    base_seed: int
    request: FloorPlanGenerationInput
    deadline: float | None = None
    effective_configuration: EffectiveGenerationConfiguration | None = None
    preprocessing_execution: PreprocessingExecution | None = None
    active_specification: FloorPlanGenerationSpec | None = None
    initial_attempts: list[SolverAttemptRecord] = field(default_factory=list)
    refinement_rounds: list[RefinementRoundRecord] = field(default_factory=list)
    initial_geometry: FloorPlan | None = None
    latest_geometry: FloorPlan | None = None
    stage_records: list[GenerationStageRecord] = field(default_factory=list)
    errors: list[ServiceError] = field(default_factory=list)
    solver_invocations: int = 0


def _next_seed(context: _GenerationContext) -> int:
    seed = (context.base_seed - 1 + context.solver_invocations) % _MAX_CORE_SEED + 1
    context.solver_invocations += 1
    return seed


def _remaining(context: _GenerationContext) -> float:
    if context.deadline is None:
        return 0.0
    return max(0.0, context.deadline - time.monotonic())


def _effective_configuration(
    preprocessing: PreprocessingConfig,
    initial: FloorPlanSolverConfig,
    refinement: FloorPlanSolverConfig,
    execution: ExecutionConfiguration,
) -> EffectiveGenerationConfiguration:
    bounded_preprocessing = replace(
        preprocessing,
        max_hallway_room_count=execution.maximum_hallway_count,
    )
    initial_solver = replace(
        initial,
        hallway_count_range=(
            execution.minimum_hallway_count,
            execution.maximum_hallway_count,
        ),
        seed=SeedPolicy(source=SeedSource.NONE),
    )
    return EffectiveGenerationConfiguration(
        preprocessing=bounded_preprocessing,
        initial_solver=initial_solver,
        refinement_solver=replace(refinement, hallway_count_range=None),
        execution=execution,
    )


def _diagnostic_details(context: _GenerationContext, stage: str) -> dict[str, object]:
    attempts = context.initial_attempts
    refinements = context.refinement_rounds
    return {
        "stage": stage,
        "base_seed": context.base_seed,
        "elapsed_seconds": max(0.0, time.monotonic() - context.started_at),
        "attempts": tuple(
            {
                "attempt": item.attempt,
                "seed": item.seed,
                "status": item.execution.result.status.value,
                "profile_name": item.execution.result.profile_name,
                "solver_message": item.execution.result.message,
                "duration_seconds": item.execution.metadata.duration_seconds,
                "solver_diagnostics": item.execution.details,
            }
            for item in attempts
        ),
        "refinement_rounds": tuple(
            {
                "round": item.round_number,
                "seed": item.seed,
                "status": item.execution.result.status.value,
                "accepted": item.accepted,
                "duration_seconds": item.execution.metadata.duration_seconds,
                "solver_diagnostics": item.execution.details,
            }
            for item in refinements
        ),
        "stage_records": tuple(context.stage_records),
        "preprocessing": context.preprocessing_execution,
    }


def _record_error(
    context: _GenerationContext,
    code: ServiceErrorCode,
    message: str,
    stage: str,
) -> ServiceError:
    error = ServiceError(
        code,
        message,
        stage=stage,
        details=_diagnostic_details(context, stage),
    )
    context.errors.append(error)
    return error


def _failure(
    context: _GenerationContext,
    error: ServiceError,
) -> ServiceResult[IntermediateGenerationResult]:
    if context.latest_geometry is not None:
        return ServiceResult(
            ServiceStatus.PARTIAL,
            value=_output(context, completion_error=error),
        )
    status = (
        ServiceStatus.INVALID_INPUT
        if error.code is ServiceErrorCode.INVALID_INPUT
        else ServiceStatus.INVALID_CONFIGURATION
        if error.code is ServiceErrorCode.INVALID_CONFIGURATION
        else ServiceStatus.FAILED
        if error.code is ServiceErrorCode.INTERNAL_ERROR
        else ServiceStatus.UNSUCCESSFUL
    )
    return ServiceResult(status, error=error)


def _output(
    context: _GenerationContext,
    *,
    completion_error: ServiceError | None = None,
) -> IntermediateGenerationResult:
    preprocessing = context.preprocessing_execution
    effective = context.effective_configuration
    active = context.active_specification
    geometry = context.latest_geometry
    initial_geometry = context.initial_geometry
    if (
        preprocessing is None
        or effective is None
        or active is None
        or geometry is None
        or initial_geometry is None
    ):
        raise RuntimeError("generation context is incomplete")
    prepared = preprocessing.result
    return IntermediateGenerationResult(
        request=context.request,
        preprocessing=preprocessing,
        prepared_requirements=prepared,
        preprocessing_details=preprocessing.details,
        active_specification=active,
        initial_attempts=tuple(context.initial_attempts),
        initial_successful_geometry=initial_geometry,
        refinement_rounds=tuple(context.refinement_rounds),
        latest_successful_geometry=geometry,
        effective_configuration=effective,
        base_seed=context.base_seed,
        stage_records=tuple(context.stage_records),
        elapsed_seconds=max(0.0, time.monotonic() - context.started_at),
        deadline_monotonic=context.deadline or context.started_at,
        structured_errors=tuple(context.errors or ()),
        deadline_notes=(
            "Core configuration validation, requirements preprocessing, solver model preparation, and result extraction are synchronous and cannot be interrupted; CP-SAT search time is capped by the remaining shared budget.",
        ),
        completion_error=completion_error,
    )


def _stage_config(
    profile: FloorPlanSolverConfig,
    *,
    remaining_seconds: float,
    seed: int,
) -> FloorPlanSolverConfig:
    return replace(
        profile,
        solver=replace(
            profile.solver,
            max_time_seconds=min(profile.solver.max_time_seconds, remaining_seconds),
            random_seed=seed,
        ),
    )


def _solver_failure(
    context: _GenerationContext,
    exc: Exception,
    stage: str,
) -> ServiceResult[IntermediateGenerationResult]:
    if isinstance(exc, SolverConfigurationError):
        code, message = ServiceErrorCode.INVALID_CONFIGURATION, "Floor-plan solver configuration is invalid."
    elif isinstance(exc, SolverInputError):
        code, message = ServiceErrorCode.INVALID_INPUT, "The prepared floor-plan specification is invalid."
    else:
        code, message = ServiceErrorCode.INTERNAL_ERROR, "Floor-plan solver execution failed unexpectedly."
    return _failure(context, _record_error(context, code, message, stage))


def _invalid_solver_result(
    context: _GenerationContext,
    stage: str,
) -> ServiceResult[IntermediateGenerationResult]:
    error = _record_error(
        context,
        ServiceErrorCode.INTERNAL_ERROR,
        "The solver returned a status and geometry combination that violates its result contract.",
        stage,
    )
    if context.latest_geometry is not None:
        return ServiceResult(
            ServiceStatus.PARTIAL,
            value=_output(context, completion_error=error),
        )
    return ServiceResult(ServiceStatus.INVALID_RESULT, error=error)


def prepare_and_generate(
    request: FloorPlanGenerationInput,
) -> ServiceResult[IntermediateGenerationResult]:
    """Preprocess, solve directly, and refine under one cooperative deadline.

    Seed records help reproduce request setup; parallel CP-SAT execution may
    still produce different search paths for the same seed.
    """
    started_at = time.monotonic()
    context = _GenerationContext(
        started_at=started_at,
        base_seed=secrets.randbelow(_MAX_CORE_SEED) + 1,
        request=request,
    )
    if not isinstance(request, FloorPlanGenerationInput):
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_INPUT,
                "A FloorPlanGenerationInput is required.",
                "request_validation",
            ),
        )

    try:
        server_config = load_configuration()
        context.deadline = started_at + server_config.execution.total_time_budget_seconds
        effective = _effective_configuration(
            server_config.computational.preprocessing,
            server_config.computational.floor_plan_solver.initial,
            server_config.computational.floor_plan_solver.refinement_b,
            server_config.execution,
        )
        context.effective_configuration = effective
    except Exception:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Floor-plan generation configuration is invalid.",
                "configuration",
            ),
        )

    if _remaining(context) <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The generation deadline expired before preprocessing began.",
                "requirements_preprocessing",
            ),
        )

    prep_started = time.monotonic()
    try:
        preprocessing = prepare_generation_input(
            request.to_core_request(),
            config=effective.preprocessing,
            include_details=True,
        )
    except PreprocessingConfigurationError:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Requirements preprocessing configuration is invalid.",
                "requirements_preprocessing",
            ),
        )
    except PreprocessingInputError as exc:
        code = (
            ServiceErrorCode.INFEASIBLE_REQUIREMENTS
            if getattr(exc, "code", None) is PreprocessingErrorCode.FLOOR_LIMITS_INSUFFICIENT
            else ServiceErrorCode.INVALID_INPUT
        )
        return _failure(
            context,
            _record_error(
                context,
                code,
                "Floor-plan requirements cannot be prepared.",
                "requirements_preprocessing",
            ),
        )
    except FloorPlanPreprocessingError:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Requirements preprocessing failed unexpectedly.",
                "requirements_preprocessing",
            ),
        )
    except Exception:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Requirements preprocessing failed unexpectedly.",
                "requirements_preprocessing",
            ),
        )
    context.preprocessing_execution = preprocessing
    prep_duration = time.monotonic() - prep_started
    context.stage_records.append(
        GenerationStageRecord("requirements_preprocessing", prep_duration, "completed")
    )
    context.active_specification = preprocessing.result.generation_spec
    if _remaining(context) <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired during requirements preprocessing.",
                "requirements_preprocessing",
            ),
        )

    initial_result = None
    for attempt_number in range(1, effective.execution.maximum_initial_solving_attempts + 1):
        remaining = _remaining(context)
        if remaining <= 0:
            return _failure(
                context,
                _record_error(
                    context,
                    ServiceErrorCode.GENERATION_TIMEOUT,
                    "The shared generation deadline expired before another initial solve.",
                    "initial_solving",
                ),
            )
        seed = _next_seed(context)
        remaining = _remaining(context)
        if remaining <= 0:
            return _failure(
                context,
                _record_error(
                    context,
                    ServiceErrorCode.GENERATION_TIMEOUT,
                    "The shared generation deadline expired before another initial solve.",
                    "initial_solving",
                ),
            )
        solver_config = _stage_config(
            effective.initial_solver,
            remaining_seconds=remaining,
            seed=seed,
        )
        solve_started = time.monotonic()
        if context.deadline is None or solve_started >= context.deadline:
            return _failure(
                context,
                _record_error(
                    context,
                    ServiceErrorCode.GENERATION_TIMEOUT,
                    "The shared generation deadline expired before another initial solve.",
                    "initial_solving",
                ),
            )
        solver_config = _stage_config(
            effective.initial_solver,
            remaining_seconds=context.deadline - solve_started,
            seed=seed,
        )
        try:
            execution = generate_floor_plan(
                # Use the preprocessor's complete inventory. Solver configuration
                # makes only the hallway inventory optional within the server range.
                FloorPlanSolveRequest(preprocessing.result.generation_spec),
                config=solver_config,
                include_details=True,
            )
        except FloorPlanSolverError as exc:
            return _solver_failure(context, exc, "initial_solving")
        except Exception as exc:
            return _solver_failure(context, exc, "initial_solving")
        context.initial_attempts.append(
            SolverAttemptRecord(attempt_number, seed, solver_config, execution)
        )
        duration = time.monotonic() - solve_started
        context.stage_records.append(
            GenerationStageRecord(
                "initial_solving",
                duration,
                execution.result.status.value,
                seed,
            )
        )
        if execution.result.status.has_solution != (execution.result.floor_plan is not None):
            return _invalid_solver_result(context, "initial_solving")
        if execution.result.solved:
            initial_result = execution.result
            context.initial_geometry = execution.result.floor_plan
            context.latest_geometry = execution.result.floor_plan
            context.active_specification = active_specification(
                preprocessing.result.generation_spec,
                execution.result.floor_plan,
            )
            break
        if execution.result.status is SolverStatus.INFEASIBLE:
            return _failure(
                context,
                _record_error(
                    context,
                    ServiceErrorCode.INFEASIBLE_REQUIREMENTS,
                    "The floor-plan requirements are infeasible under the initial solver profile.",
                    "initial_solving",
                ),
            )
        if execution.result.status is not SolverStatus.UNKNOWN:
            return _failure(
                context,
                _record_error(
                    context,
                    ServiceErrorCode.INTERNAL_ERROR,
                    "The solver returned an unsupported result status.",
                    "initial_solving",
                ),
            )
        if _remaining(context) <= 0:
            return _failure(
                context,
                _record_error(
                    context,
                    ServiceErrorCode.GENERATION_TIMEOUT,
                    "The shared generation deadline expired during initial solving.",
                    "initial_solving",
                ),
            )

    if initial_result is None:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.ATTEMPTS_EXHAUSTED,
                "The initial solver attempt limit was reached without a feasible floor plan.",
                "initial_solving",
            ),
        )

    for round_number in range(1, effective.execution.maximum_refinement_rounds + 1):
        remaining = _remaining(context)
        if remaining <= 0:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before refinement.",
                "refinement",
            )
            return ServiceResult(ServiceStatus.PARTIAL, value=_output(context, completion_error=error))
        request_for_refinement = prepare_refinement_request(
            context.active_specification,
            context.latest_geometry,
        )
        seed = _next_seed(context)
        remaining = _remaining(context)
        if remaining <= 0:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before refinement.",
                "refinement",
            )
            return ServiceResult(ServiceStatus.PARTIAL, value=_output(context, completion_error=error))
        solver_config = _stage_config(
            effective.refinement_solver,
            remaining_seconds=remaining,
            seed=seed,
        )
        solve_started = time.monotonic()
        if context.deadline is None or solve_started >= context.deadline:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before refinement.",
                "refinement",
            )
            return ServiceResult(ServiceStatus.PARTIAL, value=_output(context, completion_error=error))
        solver_config = _stage_config(
            effective.refinement_solver,
            remaining_seconds=context.deadline - solve_started,
            seed=seed,
        )
        try:
            execution = generate_floor_plan(
                request_for_refinement,
                config=solver_config,
                include_details=True,
            )
        except FloorPlanSolverError as exc:
            return _solver_failure(context, exc, "refinement")
        except Exception as exc:
            return _solver_failure(context, exc, "refinement")
        duration = time.monotonic() - solve_started
        accepted = execution.result.solved
        context.refinement_rounds.append(
            RefinementRoundRecord(
                round_number,
                seed,
                request_for_refinement.specification,
                solver_config,
                execution,
                accepted,
            )
        )
        context.stage_records.append(
            GenerationStageRecord("refinement", duration, execution.result.status.value, seed)
        )
        if execution.result.status.has_solution != (execution.result.floor_plan is not None):
            return _invalid_solver_result(context, "refinement")
        if accepted:
            context.latest_geometry = execution.result.floor_plan
            context.active_specification = active_specification(
                context.active_specification,
                execution.result.floor_plan,
            )
        elif execution.result.floor_plan is not None:
            error = _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "The solver returned geometry without a successful status; the previous geometry was retained.",
                "refinement",
            )
            return ServiceResult(ServiceStatus.PARTIAL, value=_output(context, completion_error=error))
        if _remaining(context) <= 0:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired during refinement.",
                "refinement",
            )
            return ServiceResult(ServiceStatus.PARTIAL, value=_output(context, completion_error=error))

    has_unsuccessful_refinement = any(not item.accepted for item in context.refinement_rounds)
    return ServiceResult(
        ServiceStatus.PARTIAL if has_unsuccessful_refinement else ServiceStatus.SUCCEEDED,
        value=_output(context),
    )
