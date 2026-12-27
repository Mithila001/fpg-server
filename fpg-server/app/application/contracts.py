"""Typed contracts for directly callable generation jobs and progress."""
from dataclasses import dataclass
from enum import StrEnum
from typing import Callable

from fpg_core.domain import FloorPlan
from app.configuration import GenerationPolicyConfiguration
from app.services.contracts import ServiceResult
from app.services.floor_plan.contracts import FloorPlanGenerationInput, GenerationResult


class ProgressKind(StrEnum):
    RUN_STARTED = "run_started"
    PREPROCESSING = "requirements_preprocessing"
    SOLVER_ATTEMPT = "solver_attempt"
    INITIAL_GEOMETRY = "initial_geometry"
    REFINEMENT = "refinement"
    REFINED_GEOMETRY = "refined_geometry"
    POST_PROCESSED_GEOMETRY = "post_processed_geometry"
    OPENINGS_GEOMETRY = "openings_geometry"
    EVALUATION = "architectural_evaluation"
    RUN_OUTCOME = "run_outcome"
    QUALITY = "quality_assessment"
    RETRY = "additional_run"
    FINISHED = "finished"


@dataclass(frozen=True, slots=True)
class ProgressEvent:
    kind: ProgressKind
    run: int = 0
    number: int | None = None
    outcome: str | None = None
    score: float | None = None
    geometry: FloorPlan | None = None


ProgressReporter = Callable[[ProgressEvent], None]


@dataclass(frozen=True, slots=True)
class GenerationJobRequirements:
    generation: FloorPlanGenerationInput
    budget_seconds: float | None = None


@dataclass(frozen=True, slots=True)
class GenerationRunOutcome:
    number: int
    result: ServiceResult[GenerationResult]
    score: float | None
    acceptable: bool


class TerminationReason(StrEnum):
    TARGET_REACHED = "target_reached"
    BUDGET_EXHAUSTED = "budget_exhausted"
    ERROR = "error"


@dataclass(frozen=True, slots=True)
class GenerationJobResult:
    policy: GenerationPolicyConfiguration
    budget_seconds: float
    runs: tuple[GenerationRunOutcome, ...]
    selected: GenerationRunOutcome | None
    termination: TerminationReason
