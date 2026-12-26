"""Generation input extends Core preprocessing with optional floor placement."""

from dataclasses import dataclass

from fpg_core.domain import (
    FloorPlan,
    FloorPlanGenerationSpec,
    FloorWidthAlignment,
    Point,
)
from fpg_core.floor_plan_preprocessing.config import PreprocessingConfig
from fpg_core.floor_plan_preprocessing.contracts import (
    FloorLimits,
    PreprocessingExecution,
    PreprocessingReport,
    PreprocessingRequest,
    PreparedGenerationInput,
    RequestedRoom,
)
from fpg_core.floor_plan_solver.config import FloorPlanSolverConfig
from fpg_core.floor_plan_solver.contracts import FloorPlanSolveExecution

from app.configuration import ExecutionConfiguration
from app.services.contracts import ServiceError


@dataclass(frozen=True, slots=True)
class FloorPlanGenerationInput:
    floor_limits: FloorLimits
    aspect_ratio: float | str
    rooms: tuple[RequestedRoom, ...]
    placement_origin: Point | None = None
    floor_width_alignment: FloorWidthAlignment | None = None

    def to_core_request(self) -> PreprocessingRequest:
        return PreprocessingRequest(self.floor_limits, self.aspect_ratio, self.rooms)


@dataclass(frozen=True, slots=True)
class EffectiveGenerationConfiguration:
    preprocessing: PreprocessingConfig
    initial_solver: FloorPlanSolverConfig
    refinement_solver: FloorPlanSolverConfig
    execution: ExecutionConfiguration


@dataclass(frozen=True, slots=True)
class GenerationStageRecord:
    stage: str
    duration_seconds: float
    outcome: str
    seed: int | None = None


@dataclass(frozen=True, slots=True)
class SolverAttemptRecord:
    attempt: int
    seed: int
    config: FloorPlanSolverConfig
    execution: FloorPlanSolveExecution


@dataclass(frozen=True, slots=True)
class RefinementRoundRecord:
    round_number: int
    seed: int
    specification: FloorPlanGenerationSpec
    config: FloorPlanSolverConfig
    execution: FloorPlanSolveExecution
    accepted: bool


@dataclass(frozen=True, slots=True)
class IntermediateGenerationResult:
    """Generation-stage output, not a fully evaluated architectural result."""

    request: FloorPlanGenerationInput
    preprocessing: PreprocessingExecution
    prepared_requirements: PreparedGenerationInput
    preprocessing_details: PreprocessingReport | None
    active_specification: FloorPlanGenerationSpec
    initial_attempts: tuple[SolverAttemptRecord, ...]
    initial_successful_geometry: FloorPlan
    refinement_rounds: tuple[RefinementRoundRecord, ...]
    latest_successful_geometry: FloorPlan
    effective_configuration: EffectiveGenerationConfiguration
    base_seed: int
    stage_records: tuple[GenerationStageRecord, ...]
    elapsed_seconds: float
    deadline_monotonic: float
    structured_errors: tuple[ServiceError, ...]
    deadline_notes: tuple[str, ...]
    completion_error: ServiceError | None = None


__all__ = [
    "EffectiveGenerationConfiguration",
    "FloorLimits",
    "FloorPlanGenerationInput",
    "GenerationStageRecord",
    "IntermediateGenerationResult",
    "RefinementRoundRecord",
    "RequestedRoom",
    "SolverAttemptRecord",
]
