"""Generation input extends Core preprocessing with optional floor placement."""

from dataclasses import dataclass

from fpg_core.domain import (
    FloorPlan,
    FloorPlanGenerationSpec,
)
from fpg_core.usable_land.transform import RoadAlignedTransform
from fpg_core.floor_plan_preprocessing.config import PreprocessingConfig
from fpg_core.floor_plan_preprocessing.contracts import (
    FloorLimits,
    PreprocessingExecution,
    PreprocessingReport,
    PreprocessingRequest,
    PreparedGenerationInput,
    RequestedRoom,
)
from fpg_core.floor_plan_openings.config import FloorPlanOpeningsConfig, SolverConfig as OpeningSolverConfig
from fpg_core.floor_plan_openings.contracts import OpeningGenerationExecution
from fpg_core.floor_plan_post_processing.config import FloorPlanPostProcessingConfig
from fpg_core.floor_plan_post_processing.contracts import PostProcessingExecution
from fpg_core.floor_plan_scoring.config import FloorPlanScoringConfig
from fpg_core.floor_plan_scoring.contracts import FloorPlanScoringExecution
from fpg_core.floor_plan_solver.config import FloorPlanSolverConfig
from fpg_core.floor_plan_solver.contracts import FloorPlanSolveExecution

from app.configuration import ExecutionConfiguration


@dataclass(frozen=True, slots=True)
class FloorPlanGenerationInput:
    floor_limits: FloorLimits
    aspect_ratio: float | str
    rooms: tuple[RequestedRoom, ...]
    placement: RoadAlignedTransform | None = None

    def to_core_request(self) -> PreprocessingRequest:
        return PreprocessingRequest(self.floor_limits, self.aspect_ratio, self.rooms)


@dataclass(frozen=True, slots=True)
class EffectiveGenerationConfiguration:
    preprocessing: PreprocessingConfig
    initial_solver: FloorPlanSolverConfig
    refinement_solver: FloorPlanSolverConfig
    post_processing: FloorPlanPostProcessingConfig
    openings: FloorPlanOpeningsConfig
    architectural_evaluation: FloorPlanScoringConfig
    execution: ExecutionConfiguration


@dataclass(frozen=True, slots=True)
class GenerationStageRecord:
    stage: str
    duration_seconds: float
    outcome: str
    seed: int | None = None
    solver_configuration: FloorPlanSolverConfig | OpeningSolverConfig | None = None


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
class GenerationResult:
    """Complete internal generation result, including all Core stage details."""

    request: FloorPlanGenerationInput
    preprocessing: PreprocessingExecution | None
    prepared_requirements: PreparedGenerationInput | None
    preprocessing_details: PreprocessingReport | None
    active_specification: FloorPlanGenerationSpec | None
    initial_attempts: tuple[SolverAttemptRecord, ...]
    initial_successful_geometry: FloorPlan | None
    refinement_rounds: tuple[RefinementRoundRecord, ...]
    latest_successful_geometry: FloorPlan | None
    post_processing: PostProcessingExecution | None
    opening_generation: OpeningGenerationExecution | None
    architectural_evaluation: FloorPlanScoringExecution | None
    final_available_floor_plan: FloorPlan | None
    latest_completed_stage: str | None
    effective_configuration: EffectiveGenerationConfiguration | None
    base_seed: int
    stage_records: tuple[GenerationStageRecord, ...]
    elapsed_seconds: float
    deadline_monotonic: float | None
    deadline_notes: tuple[str, ...]
    warnings: tuple[str, ...]


IntermediateGenerationResult = GenerationResult


__all__ = [
    "EffectiveGenerationConfiguration",
    "FloorLimits",
    "FloorPlanGenerationInput",
    "GenerationStageRecord",
    "GenerationResult",
    "IntermediateGenerationResult",
    "RefinementRoundRecord",
    "RequestedRoom",
    "SolverAttemptRecord",
]
