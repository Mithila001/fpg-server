from __future__ import annotations

import secrets
import logging
import math
import tomllib
import time
from dataclasses import dataclass, field, replace

from fpg_core.domain import FloorPlan, FloorPlanGenerationSpec
from fpg_core.exceptions import InvalidConfigurationError as CoreConfigurationError
from fpg_core.usable_land.transform import RoadAlignedTransform

from fpg_core.floor_plan_openings.api import generate_openings
from fpg_core.floor_plan_openings.config import FloorPlanOpeningsConfig
from fpg_core.floor_plan_openings.contracts import (
    OpeningGenerationExecution,
    OpeningGenerationRequest,
    OpeningGenerationStatus,
)
from fpg_core.floor_plan_openings.exceptions import (
    OpeningConfigurationError,
    OpeningGenerationError,
)
from fpg_core.floor_plan_post_processing.api import post_process_floor_plan
from fpg_core.floor_plan_post_processing.config import FloorPlanPostProcessingConfig
from fpg_core.floor_plan_post_processing.contracts import (
    PipelineStatus,
    PostProcessingExecution,
    PostProcessingRequest,
)
from fpg_core.floor_plan_post_processing.exceptions import (
    ConfigurationError as PostProcessingConfigurationError,
    ExecutionError as PostProcessingExecutionError,
    PostProcessingError,
)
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
from fpg_core.floor_plan_scoring.api import (
    NATURAL_VENTILATION_KEY,
    score_floor_plan,
)
from fpg_core.floor_plan_scoring.config import FloorPlanScoringConfig
from fpg_core.floor_plan_scoring.contracts import FloorPlanScoringRequest
from fpg_core.floor_plan_scoring.contracts import FloorPlanScoringExecution
from fpg_core.floor_plan_scoring.exceptions import (
    ScoringConfigurationError,
    FloorPlanScoringError,
)
from fpg_core.floor_plan_scoring.evaluators.natural_ventilation import (
    NaturalVentilationEvaluation,
    VentilationEvaluationStatus,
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
    GenerationResult,
    RefinementRoundRecord,
    SolverAttemptRecord,
)
from fpg_core.floor_plan_preprocessing.contracts import PreprocessingExecution


logger = logging.getLogger(__name__)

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
    final_available_geometry: FloorPlan | None = None
    post_processing_execution: PostProcessingExecution | None = None
    opening_generation_execution: OpeningGenerationExecution | None = None
    architectural_evaluation: FloorPlanScoringExecution | None = None
    latest_completed_stage: str | None = None
    stage_records: list[GenerationStageRecord] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    solver_invocations: int = 0
    stage: str = "request_validation"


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
    post_processing: FloorPlanPostProcessingConfig,
    openings: FloorPlanOpeningsConfig,
    architectural_evaluation: FloorPlanScoringConfig,
    execution: ExecutionConfiguration,
) -> EffectiveGenerationConfiguration:
    if refinement.seed.source is not SeedSource.EXISTING_FLOOR_PLAN:
        raise ValueError("refinement seed source must be existing_floor_plan")
    if not any(
        str(rule.key) == str(NATURAL_VENTILATION_KEY) and rule.enabled
        for rule in architectural_evaluation.evaluators
    ):
        raise ValueError("architectural evaluation must include natural ventilation")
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
        post_processing=post_processing,
        openings=openings,
        architectural_evaluation=architectural_evaluation,
        execution=execution,
    )


def _record_error(
    context: _GenerationContext,
    code: ServiceErrorCode,
    message: str,
    stage: str,
    *,
    exception: Exception | None = None,
) -> ServiceError:
    details: dict[str, object] = {"stage": stage}
    if exception is not None:
        details["exception_type"] = type(exception).__name__
        core_code = getattr(exception, "code", None)
        if core_code is not None:
            details["core_code"] = getattr(core_code, "value", str(core_code))
        core_details = getattr(exception, "details", None)
        if core_details is not None:
            details["core_details"] = core_details
        if code is ServiceErrorCode.INTERNAL_ERROR:
            logger.error("Generation failed during %s", stage, exc_info=(type(exception), exception, exception.__traceback__))
    error = ServiceError(
        code,
        message,
        stage=stage,
        details=details,
    )
    return error


def _failure(
    context: _GenerationContext,
    error: ServiceError,
) -> ServiceResult[GenerationResult]:
    if (context.deadline is not None and error.code is not ServiceErrorCode.GENERATION_TIMEOUT
            and time.monotonic() >= context.deadline):
        error = ServiceError(ServiceErrorCode.GENERATION_TIMEOUT,
            "The shared generation deadline expired during " + (error.stage or "generation") + ".",
            stage=error.stage, details={"underlying_error": error})
    if context.latest_geometry is not None:
        return ServiceResult(
            ServiceStatus.PARTIAL,
            value=_output(context),
            error=error,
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
    return ServiceResult(status, value=_output(context) if isinstance(context.request, FloorPlanGenerationInput) else None, error=error)


def _output(
    context: _GenerationContext,
) -> GenerationResult:
    preprocessing = context.preprocessing_execution
    effective = context.effective_configuration
    active = context.active_specification
    geometry = context.latest_geometry
    initial_geometry = context.initial_geometry
    final_geometry = context.final_available_geometry
    prepared = getattr(preprocessing, "result", None)
    return GenerationResult(
        request=context.request,
        preprocessing=preprocessing,
        prepared_requirements=prepared,
        preprocessing_details=getattr(preprocessing, "details", None),
        active_specification=active,
        initial_attempts=tuple(context.initial_attempts),
        initial_successful_geometry=initial_geometry,
        refinement_rounds=tuple(context.refinement_rounds),
        latest_successful_geometry=geometry,
        post_processing=context.post_processing_execution,
        opening_generation=context.opening_generation_execution,
        architectural_evaluation=context.architectural_evaluation,
        final_available_floor_plan=final_geometry,
        latest_completed_stage=context.latest_completed_stage,
        effective_configuration=effective,
        base_seed=context.base_seed,
        stage_records=tuple(context.stage_records),
        elapsed_seconds=max(0.0, time.monotonic() - context.started_at),
        deadline_monotonic=context.deadline,
        deadline_notes=(
            "Core configuration validation, requirements preprocessing, post-processing, solver model preparation/result extraction, and architectural evaluation are synchronous and cannot be interrupted. Solver search time limits, including opening generation, are capped by the remaining shared budget where Core exposes a limit.",
        ),
        warnings=tuple(context.warnings),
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
    *,
    seed: int,
    config: FloorPlanSolverConfig,
    started_at: float,
) -> ServiceResult[GenerationResult]:
    context.stage_records.append(
        GenerationStageRecord(
            stage,
            time.monotonic() - started_at,
            "unexpected_failure",
            seed,
            config,
        )
    )
    if isinstance(exc, SolverConfigurationError):
        code, message = ServiceErrorCode.INVALID_CONFIGURATION, "Floor-plan solver configuration is invalid."
    elif isinstance(exc, SolverInputError):
        code, message = ServiceErrorCode.INVALID_INPUT, "The prepared floor-plan specification is invalid."
    else:
        code, message = ServiceErrorCode.INTERNAL_ERROR, "Floor-plan solver execution failed unexpectedly."
    return _failure(
        context,
        _record_error(context, code, message, stage, exception=exc),
    )


def _invalid_solver_result(
    context: _GenerationContext,
    stage: str,
) -> ServiceResult[GenerationResult]:
    error = _record_error(
        context,
        ServiceErrorCode.INTERNAL_ERROR,
        "The solver returned a status and geometry combination that violates its result contract.",
        stage,
    )
    if context.deadline is not None and _remaining(context) <= 0:
        return _failure(context, error)
    if context.latest_geometry is not None:
        return _failure(context, error)
    return ServiceResult(ServiceStatus.INVALID_RESULT, value=_output(context), error=error)


def _natural_ventilation_incomplete(execution: FloorPlanScoringExecution) -> bool:
    details = execution.details
    if details is None:
        return True
    payload = next((getattr(item, "visualization_payload", None) for item in (getattr(details, "evaluator_results", None) or ())
                    if str(getattr(item, "evaluator_key", "")) == str(NATURAL_VENTILATION_KEY)), None)
    return not (isinstance(payload, NaturalVentilationEvaluation) and payload.status in (
        VentilationEvaluationStatus.COMPLETED, VentilationEvaluationStatus.NOT_APPLICABLE,
    ))


def _valid_placement(placement: object) -> bool:
    if not isinstance(placement, RoadAlignedTransform):
        return False
    try:
        x, y = placement.x_axis, placement.y_axis
        values = (placement.origin.x, placement.origin.y, *x, *y)
        return (len(x) == len(y) == 2 and all(math.isfinite(value) for value in values)
                and math.isclose(math.hypot(*x), 1.0, abs_tol=1e-7)
                and math.isclose(math.hypot(*y), 1.0, abs_tol=1e-7)
                and math.isclose(x[0] * y[0] + x[1] * y[1], 0.0, abs_tol=1e-7)
                and x[0] * y[1] - x[1] * y[0] > 0)
    except (AttributeError, TypeError, ValueError, OverflowError):
        return False


def prepare_and_generate(
    request: FloorPlanGenerationInput,
) -> ServiceResult[GenerationResult]:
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
    try:
        return _run_generation(context)
    except Exception as exc:
        return _failure(context, _record_error(context, ServiceErrorCode.INTERNAL_ERROR,
            "Generation failed unexpectedly.", context.stage, exception=exc))


def _run_generation(context: _GenerationContext) -> ServiceResult[GenerationResult]:
    for stage in (_prepare_generation, _solve_initial, _refine_generation):
        result = stage(context)
        if result is not None:
            return result
    return _complete_generation(context)


def _prepare_generation(context: _GenerationContext) -> ServiceResult[GenerationResult] | None:
    request = context.request
    started_at = context.started_at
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

    if request.placement is not None and not _valid_placement(request.placement):
        return _failure(context, _record_error(context, ServiceErrorCode.INVALID_INPUT,
            "Placement must have a finite origin and positive-handed orthonormal axes.", "request_validation"))

    context.stage = "configuration"
    configuration_started = time.monotonic()
    try:
        server_config = load_configuration()
        context.deadline = started_at + server_config.execution.total_time_budget_seconds
        effective = _effective_configuration(
            server_config.computational.preprocessing,
            server_config.computational.floor_plan_solver.initial,
            (server_config.computational.floor_plan_solver.refinement_a
             if server_config.execution.refinement_profile == "A"
             else server_config.computational.floor_plan_solver.refinement_b),
            server_config.computational.post_processing,
            server_config.computational.openings,
            server_config.computational.floor_plan_scoring,
            server_config.execution,
        )
        context.effective_configuration = effective
        context.latest_completed_stage = "configuration"
        context.stage_records.append(GenerationStageRecord("configuration", time.monotonic() - configuration_started, "completed"))
    except (OSError, tomllib.TOMLDecodeError, KeyError, TypeError, ValueError, CoreConfigurationError):
        context.stage_records.append(GenerationStageRecord("configuration", time.monotonic() - configuration_started, "invalid_configuration"))
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Floor-plan generation configuration is invalid.",
                "configuration",
            ),
        )
    except Exception as exc:
        context.stage_records.append(GenerationStageRecord("configuration", time.monotonic() - configuration_started, "unexpected_failure"))
        return _failure(context, _record_error(context, ServiceErrorCode.INTERNAL_ERROR,
            "Floor-plan generation configuration failed unexpectedly.", "configuration", exception=exc))

    if _remaining(context) <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The generation deadline expired during configuration.",
                "configuration",
            ),
        )

    context.stage = "requirements_preprocessing"
    prep_started = time.monotonic()
    if context.deadline is None or prep_started >= context.deadline:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before requirements preprocessing.",
                "requirements_preprocessing",
            ),
        )
    try:
        preprocessing = prepare_generation_input(
            request.to_core_request(),
            config=effective.preprocessing,
            include_details=True,
        )
    except PreprocessingConfigurationError as exc:
        context.stage_records.append(GenerationStageRecord("requirements_preprocessing", time.monotonic() - prep_started, "invalid_configuration"))
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Requirements preprocessing configuration is invalid.",
                "requirements_preprocessing",
                exception=exc,
            ),
        )
    except PreprocessingInputError as exc:
        context.stage_records.append(GenerationStageRecord("requirements_preprocessing", time.monotonic() - prep_started, "invalid_input"))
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
                exception=exc,
            ),
        )
    except FloorPlanPreprocessingError as exc:
        context.stage_records.append(GenerationStageRecord("requirements_preprocessing", time.monotonic() - prep_started, "failed"))
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Requirements preprocessing failed unexpectedly.",
                "requirements_preprocessing",
                exception=exc,
            ),
        )
    except Exception as exc:
        context.stage_records.append(GenerationStageRecord("requirements_preprocessing", time.monotonic() - prep_started, "unexpected_failure"))
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Requirements preprocessing failed unexpectedly.",
                "requirements_preprocessing",
                exception=exc,
            ),
        )
    context.preprocessing_execution = preprocessing
    prep_duration = time.monotonic() - prep_started
    context.stage_records.append(
        GenerationStageRecord("requirements_preprocessing", prep_duration, "completed")
    )
    context.latest_completed_stage = "requirements_preprocessing"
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



def _solve_initial(context: _GenerationContext) -> ServiceResult[GenerationResult] | None:
    effective = context.effective_configuration
    preprocessing = context.preprocessing_execution
    assert effective is not None and preprocessing is not None
    context.stage = "initial_solving"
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
            return _solver_failure(
                context,
                exc,
                "initial_solving",
                seed=seed,
                config=solver_config,
                started_at=solve_started,
            )
        except Exception as exc:
            return _solver_failure(
                context,
                exc,
                "initial_solving",
                seed=seed,
                config=solver_config,
                started_at=solve_started,
            )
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
                solver_config,
            )
        )
        if execution.result.status.has_solution != (execution.result.floor_plan is not None):
            return _invalid_solver_result(context, "initial_solving")
        if execution.result.solved:
            initial_result = execution.result
            context.initial_geometry = execution.result.floor_plan
            context.latest_geometry = execution.result.floor_plan
            context.final_available_geometry = execution.result.floor_plan
            context.latest_completed_stage = "initial_solving"
            try:
                context.active_specification = active_specification(
                    preprocessing.result.generation_spec, execution.result.floor_plan
                )
            except Exception as exc:
                context.active_specification = None
                return _failure(context, _record_error(context, ServiceErrorCode.INTERNAL_ERROR,
                    "Initial inventory resolution failed.", "initial_solving", exception=exc))
            if _remaining(context) <= 0:
                return _failure(context, _record_error(context, ServiceErrorCode.GENERATION_TIMEOUT,
                    "The shared generation deadline expired during initial solving.", "initial_solving"))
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



def _refine_generation(context: _GenerationContext) -> ServiceResult[GenerationResult] | None:
    effective = context.effective_configuration
    assert effective is not None
    context.stage = "refinement"
    for round_number in range(1, effective.execution.maximum_refinement_rounds + 1):
        remaining = _remaining(context)
        if remaining <= 0:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before refinement.",
                "refinement",
            )
            return _failure(context, error)
        try:
            request_for_refinement = prepare_refinement_request(
                context.active_specification, context.latest_geometry
            )
        except Exception as exc:
            return _failure(context, _record_error(context, ServiceErrorCode.INTERNAL_ERROR,
                "Refinement request preparation failed.", "refinement", exception=exc))
        seed = _next_seed(context)
        remaining = _remaining(context)
        if remaining <= 0:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before refinement.",
                "refinement",
            )
            return _failure(context, error)
        solve_started = time.monotonic()
        if context.deadline is None or solve_started >= context.deadline:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before refinement.",
                "refinement",
            )
            return _failure(context, error)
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
            return _solver_failure(
                context,
                exc,
                "refinement",
                seed=seed,
                config=solver_config,
                started_at=solve_started,
            )
        except Exception as exc:
            return _solver_failure(
                context,
                exc,
                "refinement",
                seed=seed,
                config=solver_config,
                started_at=solve_started,
            )
        duration = time.monotonic() - solve_started
        context.refinement_rounds.append(
            RefinementRoundRecord(
                round_number,
                seed,
                request_for_refinement.specification,
                solver_config,
                execution,
                False,
            )
        )
        context.stage_records.append(
            GenerationStageRecord(
                "refinement",
                duration,
                execution.result.status.value,
                seed,
                solver_config,
            )
        )
        if execution.result.status.has_solution != (execution.result.floor_plan is not None):
            return _invalid_solver_result(context, "refinement")
        if execution.result.solved:
            try:
                specification = active_specification(context.active_specification, execution.result.floor_plan)
            except Exception as exc:
                context.refinement_rounds[-1] = replace(context.refinement_rounds[-1], accepted=False)
                return _failure(context, _record_error(context, ServiceErrorCode.INTERNAL_ERROR,
                    "Refinement inventory resolution failed.", "refinement", exception=exc))
            context.latest_geometry = execution.result.floor_plan
            context.final_available_geometry = execution.result.floor_plan
            context.active_specification = specification
            context.latest_completed_stage = "refinement"
            context.refinement_rounds[-1] = replace(context.refinement_rounds[-1], accepted=True)
        else:
            context.warnings.append(
                f"Refinement round {round_number} returned {execution.result.status.value}; the latest successful geometry was retained."
            )
        if _remaining(context) <= 0:
            error = _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired during refinement.",
                "refinement",
            )
            return _failure(context, error)



def _complete_generation(context: _GenerationContext) -> ServiceResult[GenerationResult]:
    effective = context.effective_configuration
    assert effective is not None
    if _remaining(context) <= 0:
        error = _record_error(
            context,
            ServiceErrorCode.GENERATION_TIMEOUT,
            "The shared generation deadline expired before post-processing.",
            "post_processing",
        )
        return _failure(context, error)

    context.stage = "post_processing"
    post_started = time.monotonic()
    if context.deadline is None or post_started >= context.deadline:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before post-processing.",
                "post_processing",
            ),
        )
    try:
        post_execution = post_process_floor_plan(
            PostProcessingRequest(
                context.latest_geometry,
                context.active_specification,
            ),
            config=effective.post_processing,
            include_details=True,
        )
    except PostProcessingConfigurationError as exc:
        context.stage_records.append(
            GenerationStageRecord("post_processing", time.monotonic() - post_started, "invalid_configuration")
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Post-processing configuration is invalid.",
                "post_processing",
                exception=exc,
            ),
        )
    except (PostProcessingError, PostProcessingExecutionError) as exc:
        context.stage_records.append(
            GenerationStageRecord("post_processing", time.monotonic() - post_started, "failed")
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.POST_PROCESSING_FAILED,
                "Geometric post-processing failed.",
                "post_processing",
                exception=exc,
            ),
        )
    except Exception as exc:
        context.stage_records.append(
            GenerationStageRecord("post_processing", time.monotonic() - post_started, "unexpected_failure")
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Geometric post-processing failed unexpectedly.",
                "post_processing",
                exception=exc,
            ),
        )
    context.post_processing_execution = post_execution
    post_result = post_execution.result
    context.stage_records.append(
        GenerationStageRecord(
            "post_processing",
            time.monotonic() - post_started,
            post_result.status.value,
        )
    )
    if post_result.status is not PipelineStatus.SUCCESS:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.POST_PROCESSING_FAILED,
                "Geometric post-processing did not produce a successful result.",
                "post_processing",
            ),
        )
    context.final_available_geometry = post_result.floor_plan
    context.latest_completed_stage = "post_processing"
    if _remaining(context) <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired after post-processing.",
                "post_processing",
            ),
        )

    context.stage = "opening_generation"
    opening_seed = _next_seed(context)
    opening_started = time.monotonic()
    opening_remaining = (context.deadline or opening_started) - opening_started
    if opening_remaining <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before opening generation.",
                "opening_generation",
            ),
        )
    opening_config = replace(
        effective.openings,
        solver=replace(
            effective.openings.solver,
            max_time_seconds=min(
                effective.openings.solver.max_time_seconds,
                opening_remaining,
            ),
            random_seed=opening_seed,
        ),
    )
    opening_call_started = time.monotonic()
    if context.deadline is None or opening_call_started >= context.deadline:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before opening generation.",
                "opening_generation",
            ),
        )
    opening_config = replace(
        opening_config,
        solver=replace(
            opening_config.solver,
            max_time_seconds=min(
                opening_config.solver.max_time_seconds,
                context.deadline - opening_call_started,
            ),
        ),
    )
    try:
        opening_execution = generate_openings(
            OpeningGenerationRequest(context.final_available_geometry),
            config=opening_config,
            include_details=True,
        )
    except OpeningConfigurationError as exc:
        context.stage_records.append(
            GenerationStageRecord("opening_generation", time.monotonic() - opening_started, "invalid_configuration", opening_seed, opening_config.solver)
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Opening-generation configuration is invalid.",
                "opening_generation",
                exception=exc,
            ),
        )
    except OpeningGenerationError as exc:
        context.stage_records.append(
            GenerationStageRecord("opening_generation", time.monotonic() - opening_started, "failed", opening_seed, opening_config.solver)
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.OPENING_GENERATION_FAILED,
                "Opening generation failed.",
                "opening_generation",
                exception=exc,
            ),
        )
    except Exception as exc:
        context.stage_records.append(
            GenerationStageRecord("opening_generation", time.monotonic() - opening_started, "unexpected_failure", opening_seed, opening_config.solver)
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Opening generation failed unexpectedly.",
                "opening_generation",
                exception=exc,
            ),
        )
    context.opening_generation_execution = opening_execution
    opening_result = opening_execution.result
    context.stage_records.append(
        GenerationStageRecord(
            "opening_generation",
            time.monotonic() - opening_started,
            opening_result.status.value,
            opening_seed,
            opening_config.solver,
        )
    )
    if opening_result.status.has_solution != (opening_result.floor_plan is not None) or not opening_result.solved:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.OPENING_GENERATION_FAILED,
                "Opening generation did not produce a complete floor plan.",
                "opening_generation",
            ),
        )
    context.final_available_geometry = opening_result.floor_plan
    context.latest_completed_stage = "opening_generation"
    if _remaining(context) <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired after opening generation.",
                "opening_generation",
            ),
        )

    context.stage = "architectural_evaluation"
    evaluation_started = time.monotonic()
    if context.deadline is None or evaluation_started >= context.deadline:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired before architectural evaluation.",
                "architectural_evaluation",
            ),
        )
    try:
        evaluation_execution = score_floor_plan(
            FloorPlanScoringRequest(
                context.final_available_geometry,
                context.active_specification,
            ),
            config=effective.architectural_evaluation,
            include_details=True,
        )
    except ScoringConfigurationError as exc:
        context.stage_records.append(
            GenerationStageRecord("architectural_evaluation", time.monotonic() - evaluation_started, "invalid_configuration")
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Architectural-evaluation configuration is invalid.",
                "architectural_evaluation",
                exception=exc,
            ),
        )
    except FloorPlanScoringError as exc:
        context.stage_records.append(
            GenerationStageRecord("architectural_evaluation", time.monotonic() - evaluation_started, "failed")
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.EVALUATION_FAILED,
                "Architectural evaluation could not complete.",
                "architectural_evaluation",
                exception=exc,
            ),
        )
    except Exception as exc:
        context.stage_records.append(
            GenerationStageRecord("architectural_evaluation", time.monotonic() - evaluation_started, "unexpected_failure")
        )
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.INTERNAL_ERROR,
                "Architectural evaluation failed unexpectedly.",
                "architectural_evaluation",
                exception=exc,
            ),
        )
    context.architectural_evaluation = evaluation_execution
    score_result = evaluation_execution.result
    ventilation_incomplete = _natural_ventilation_incomplete(evaluation_execution)
    evaluation_outcome = (
        "critical_validation_failed"
        if not score_result.passed_critical
        else "incomplete"
        if ventilation_incomplete
        else "completed"
    )
    context.stage_records.append(
        GenerationStageRecord(
            "architectural_evaluation",
            time.monotonic() - evaluation_started,
            evaluation_outcome,
        )
    )
    if _remaining(context) <= 0:
        return _failure(context, _record_error(context, ServiceErrorCode.GENERATION_TIMEOUT,
            "The shared generation deadline expired during architectural evaluation.", "architectural_evaluation"))
    if not score_result.passed_critical or not math.isfinite(score_result.total_score):
        error = _record_error(
            context,
            ServiceErrorCode.EVALUATION_FAILED,
            "Critical architectural validation failed or the score was not finite.",
            "architectural_evaluation",
        )
        return ServiceResult(
            ServiceStatus.INVALID_RESULT,
            value=_output(context),
            error=error,
        )
    if ventilation_incomplete:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.EVALUATION_FAILED,
                "Natural-ventilation evaluation did not complete.",
                "architectural_evaluation",
            ),
        )
    context.latest_completed_stage = "architectural_evaluation"
    if _remaining(context) <= 0:
        return _failure(
            context,
            _record_error(
                context,
                ServiceErrorCode.GENERATION_TIMEOUT,
                "The shared generation deadline expired during architectural evaluation.",
                "architectural_evaluation",
            ),
        )
    return ServiceResult(ServiceStatus.SUCCEEDED, value=_output(context))
