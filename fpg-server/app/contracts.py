from typing import Annotated, Literal

from fpg_core.domain import RoomType
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


Positive = Annotated[float, Field(gt=0, allow_inf_nan=False, strict=True)]


class FloorLimits(Model):
    max_width: Positive
    max_length: Positive


class RequestedRoom(Model):
    room_type: RoomType
    id: str | None = Field(default=None, min_length=1)
    name: str | None = Field(default=None, min_length=1)
    requested_size: str | None = Field(default=None, min_length=1)


class GenerationRequest(Model):
    floor_limits: FloorLimits
    aspect_ratio: Positive | str
    rooms: list[RequestedRoom] = Field(min_length=1)


class Point(Model):
    x: float
    y: float


class Polygon(Model):
    points: list[Point]


class RoomGeometry(BaseModel):
    id: str
    room_type: RoomType
    name: str
    boundary: Polygon
    model_config = ConfigDict(extra="allow")


class OpeningGeometry(BaseModel):
    id: str
    opening_type: Literal["door", "window"]
    purpose: str
    start: Point
    end: Point
    connected_room_ids: list[str]
    model_config = ConfigDict(extra="allow")


class FloorGeometry(BaseModel):
    boundary: Polygon
    rooms: list[RoomGeometry]
    openings: list[OpeningGeometry]
    model_config = ConfigDict(extra="allow")


class PlanResult(Model):
    floor_plan: FloorGeometry
    score: float
    passed_critical: bool
    candidate_number: int
    attempt_number: int
    project_units_per_meter: Literal[10] = 10
    execution_summary: dict


class Error(Model):
    code: str
    message: str
    stage: str | None = None


class JobSnapshot(Model):
    job_id: str
    state: Literal["queued", "running", "cancellation_requested", "completed", "failed", "cancelled"]
    created_at: str
    updated_at: str
    outcome: Literal["ideal_plan_found", "best_plan_returned", "no_floor_plan_found"] | None = None
    stop_reason: str | None = None
    best_plan: PlanResult | None = None
    error: Error | None = None


class EventBase(Model):
    version: Literal[1] = 1
    job_id: str
    sequence: int = Field(ge=1)
    timestamp: str


class JobQueued(EventBase):
    type: Literal["job.queued"] = "job.queued"


class JobStarted(EventBase):
    type: Literal["job.started"] = "job.started"


class CancellationRequested(EventBase):
    type: Literal["job.cancellation_requested"] = "job.cancellation_requested"


class StageStarted(EventBase):
    type: Literal["stage.started"] = "stage.started"
    stage: str
    candidate_number: int | None = None
    attempt_number: int | None = None
    effective_config: dict | None = None


class StageFinished(EventBase):
    type: Literal["stage.finished"] = "stage.finished"
    stage: str
    duration_ms: int | None = None
    details: dict = Field(default_factory=dict)


class CandidateStarted(EventBase):
    type: Literal["candidate.started"] = "candidate.started"
    trial_number: int


class CandidateEvaluated(EventBase):
    type: Literal["candidate.evaluated"] = "candidate.evaluated"
    trial_number: int
    status: Literal["completed", "rejected", "failed"]
    score: float | None = None
    duration_ms: int | None = None
    error: Error | None = None


class CandidatePreviewPoint(Model):
    room_id: str
    room_type: RoomType | None = None
    x: FiniteFloat
    y: FiniteFloat


class CandidatePreview(EventBase):
    type: Literal["candidate.preview"] = "candidate.preview"
    trial_number: int = Field(ge=1)
    phase: Literal["search", "accepted"]
    points: list[CandidatePreviewPoint] = Field(min_length=1, max_length=64)


class CandidateAccepted(EventBase):
    type: Literal["candidate.accepted"] = "candidate.accepted"
    candidate_number: int
    reason: Literal["threshold", "fallback"]


class AttemptStarted(EventBase):
    type: Literal["attempt.started"] = "attempt.started"
    candidate_number: int
    attempt_number: int
    seed: int


class AttemptStageFinished(EventBase):
    type: Literal["attempt.stage_finished"] = "attempt.stage_finished"
    candidate_number: int
    attempt_number: int
    stage: str
    refinement_round: int | None = None
    duration_ms: int
    effective_config: dict | None = None


class AttemptPreview(EventBase):
    type: Literal["attempt.preview"] = "attempt.preview"
    candidate_number: int = Field(ge=1)
    attempt_number: int = Field(ge=1)
    stage: Literal["initial", "refinement", "post_processing", "openings"]
    refinement_round: int | None = Field(default=None, ge=1)
    floor_plan: FloorGeometry


class AttemptFinished(EventBase):
    type: Literal["attempt.finished"] = "attempt.finished"
    candidate_number: int
    attempt_number: int
    score: float
    passed_critical: bool
    duration_ms: int


class AttemptFailed(EventBase):
    type: Literal["attempt.failed"] = "attempt.failed"
    candidate_number: int
    attempt_number: int
    duration_ms: int
    error: Error


class BestPlanUpdated(EventBase):
    type: Literal["best_plan.updated"] = "best_plan.updated"
    result: PlanResult


class JobFinished(EventBase):
    type: Literal["job.finished"] = "job.finished"
    snapshot: JobSnapshot


JobEvent = Annotated[
    JobQueued | JobStarted | CancellationRequested | StageStarted | StageFinished
    | CandidateStarted | CandidateEvaluated | CandidatePreview | CandidateAccepted | AttemptStarted
    | AttemptStageFinished | AttemptPreview | AttemptFinished | AttemptFailed | BestPlanUpdated | JobFinished,
    Field(discriminator="type"),
]
