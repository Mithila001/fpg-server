"""External HTTP contracts; coordinates use project units (10 per metre)."""
from __future__ import annotations

from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator
from fpg_core.domain import RoadRole, RoadType, RoomType
from app.application.jobs import JobState, JobTermination
from app.application.contracts import ProgressKind


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


FiniteNumber = Annotated[float, Field(strict=True, allow_inf_nan=False)]


class Point(Model):
    x: FiniteNumber
    y: FiniteNumber


class Placement(Model):
    origin: Point
    x_axis: tuple[FiniteNumber, FiniteNumber]
    y_axis: tuple[FiniteNumber, FiniteNumber]


class Road(Model):
    boundary_edge_index: int = Field(ge=0, strict=True)
    role: RoadRole
    road_type: RoadType


class SpatialRequest(Model):
    land_boundary: list[Point] = Field(min_length=4, max_length=100)
    roads: list[Road] = Field(min_length=1, max_length=100)


class SpatialResponse(Model):
    project_units_per_meter: Literal[10] = 10
    buildable_boundary: list[Point]
    usable_boundary: list[Point]
    floor_width: int
    floor_length: int
    floor_width_alignment: str
    placement: Placement
    duration_seconds: float


class FloorLimits(Model):
    max_width: float = Field(gt=0, strict=True)
    max_length: float = Field(gt=0, strict=True)


class RoomRequirement(Model):
    room_type: RoomType
    id: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    requested_size: str | None = Field(default=None, min_length=1, max_length=40)


class GenerationRequest(Model):
    floor_limits: FloorLimits
    aspect_ratio: float | str
    rooms: list[RoomRequirement] = Field(min_length=1, max_length=30)
    placement: Placement | None = None
    budget_seconds: float | None = Field(default=None, gt=0, le=600, strict=True)

    @field_validator("budget_seconds", "aspect_ratio", mode="before")
    @classmethod
    def reject_boolean(cls, value):
        if isinstance(value, bool):
            raise ValueError("boolean is not a valid numeric value")
        return value


class Error(Model):
    code: str
    message: str


class JobResponse(Model):
    id: str
    state: JobState
    termination: JobTermination | None
    submitted_at: float
    started_at: float | None
    finished_at: float | None
    progress: ProgressKind | None


class Room(Model):
    id: str
    room_type: RoomType
    name: str
    boundary: list[Point]
    parent_room_id: str | None
    width: float
    length: float
    area: float
    area_square_metres: float
    edge_lengths: list[float]


class Opening(Model):
    id: str
    opening_type: str
    purpose: str
    start: Point
    end: Point
    connected_room_ids: list[str]


class Wall(Model):
    id: str
    start: Point
    end: Point
    kind: str
    room_ids: list[str]
    length: float
    exterior_side: str | None


class FloorPlan(Model):
    boundary: list[Point]
    width: float
    length: float
    rooms: list[Room]
    walls: list[Wall]
    openings: list[Opening]
    placement: Placement | None
    project_units_per_meter: Literal[10] = 10


class Metric(Model):
    name: str
    value: float
    unit: str | None


class Finding(Model):
    code: str
    message: str
    severity: str
    subject_ids: list[str]
    metrics: list[Metric]


class TrafficRoute(Model):
    source_id: str
    destination_id: str
    distance: float | None
    direct_distance: float | None = None
    detour_ratio: float | None = None
    score: float
    distance_score: float | None = None
    detour_score: float | None = None
    points: list[tuple[float, float]]
    reason: str | None = None
    private_transit_ids: list[str] | None = None


class TrafficRule(Model):
    rule_id: str
    weight: float
    score: float
    routes: list[TrafficRoute]


class TrafficVisualization(Model):
    type: Literal["traffic"] = "traffic"
    rules: list[TrafficRule]
    rooms: list[dict[str, JsonValue]] | None = None
    clearance: float | None = None
    components: list[JsonValue] | None = None
    hallway_utilization: dict[str, JsonValue] | None = None
    heatmap: dict[str, JsonValue] | None = None


class VentilationVisualization(Model):
    type: Literal["ventilation"] = "ventilation"
    status: str
    overall_score: float | None
    weakest_room_id: str | None
    rooms: list[dict[str, JsonValue]]
    analysis: dict[str, JsonValue] | None = None


class PrivacyVisualization(Model):
    type: Literal["privacy"] = "privacy"
    routes: list[dict[str, JsonValue]]
    clearance: float | None = None


class Evaluation(Model):
    key: str
    group: str
    status: str
    score: float | None
    contribution: float
    findings: list[Finding]
    metrics: list[Metric]
    visualization: TrafficVisualization | VentilationVisualization | PrivacyVisualization | None = Field(default=None, discriminator="type")


class GenerationResultResponse(Model):
    job_id: str
    termination: JobTermination
    quality: Literal["accepted"] = "accepted"
    passed_critical: Literal[True] = True
    duration_seconds: float
    score: float
    warnings: list[str]
    floor_plan: FloorPlan
    evaluations: list[Evaluation]


class RoomSizeOption(Model):
    size: str
    min_width: float
    max_width: float
    min_area: float
    max_area: float


class RoomTypeOption(Model):
    room_type: RoomType
    minimum: int
    maximum: int
    sizes: list[RoomSizeOption]


class ConfigurationResponse(Model):
    project_units_per_meter: Literal[10] = 10
    room_types: list[RoomTypeOption]
    aspect_ratios: list[str]
    aspect_ratio_values: list[float]
    minimum_aspect_ratio: float
    maximum_aspect_ratio: float
    road_types: list[RoadType]
    road_roles: list[RoadRole]
    minimum_land_vertices: int
    maximum_land_vertices: int
    maximum_absolute_coordinate: int
    minimum_usable_width: int
    minimum_usable_length: int
    default_room_size: str
    default_budget_seconds: float
    maximum_budget_seconds: float

class StreamRoom(Model):
    id: str
    room_type: RoomType
    name: str
    boundary: list[Point]
    parent_room_id: str | None


class StreamProgressPayload(Model):
    kind: Literal["progress"] = "progress"
    state: JobState
    progress_kind: ProgressKind | None = None


class StreamGeometryPayload(Model):
    kind: Literal["geometry"] = "geometry"
    selected: bool
    boundary: list[Point]
    rooms: list[StreamRoom]
    openings: list[Opening]
    placement: Placement | None
    project_units_per_meter: Literal[10] = 10


class StreamAssessmentPayload(Model):
    kind: Literal["assessment"] = "assessment"
    progress_kind: ProgressKind
    score: float | None


class StreamTerminalPayload(Model):
    kind: Literal["terminal"] = "terminal"
    state: JobState
    termination: JobTermination
    result_available: bool
    result_url: str | None


class StreamEvent(Model):
    job_id: str
    type: Literal["progress", "geometry", "assessment", "terminal"]
    run: int | None = None
    stage: str
    iteration: int | None = None
    outcome: str | None = None
    elapsed_seconds: float
    payload: StreamProgressPayload | StreamGeometryPayload | StreamAssessmentPayload | StreamTerminalPayload = Field(discriminator="kind")
    message: str | None = None
