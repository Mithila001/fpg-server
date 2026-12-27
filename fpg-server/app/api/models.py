"""External HTTP contracts; coordinates use project units (10 per metre)."""
from __future__ import annotations

from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator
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


class TrafficRoom(Model):
    room_id: str
    name: str
    coverage_ratio: float
    mean_trip_coverage: float
    private_transit_ratio: float


class HallwayTrafficRoom(Model):
    room_id: str
    name: str
    area: float
    ring: list[tuple[float, float]]
    used: bool
    traffic_trip_count: int
    privacy_trip_count: int


class HallwayUtilization(Model):
    score: float | None
    rooms: list[HallwayTrafficRoom]


class TrafficHeatmap(Model):
    cell_size: float
    cells: list[tuple[float, float, float]]


class TrafficVisualization(Model):
    type: Literal["traffic"] = "traffic"
    rules: list[TrafficRule]
    rooms: list[TrafficRoom] | None = None
    clearance: float | None = None
    components: list[tuple[str, float, float]] | None = None
    hallway_utilization: HallwayUtilization | None = None
    heatmap: TrafficHeatmap | None = None


class PrivacyIntermediateRoom(Model):
    room_id: str
    room_name: str
    room_type: RoomType
    penalty: float


class PrivacyRoute(Model):
    rule_id: str
    source_id: str
    destination_id: str
    distance: float | None
    direct_distance: float | None
    points: list[tuple[float, float]]
    reason: str | None
    score: float
    penalty: float
    intermediate_rooms: list[PrivacyIntermediateRoom]


class PrivacyVisualization(Model):
    type: Literal["privacy"] = "privacy"
    routes: list[PrivacyRoute]
    clearance: float | None = None


class AnalysisPolygon(Model):
    points: list[Point]


class AirflowNode(Model):
    id: str
    kind: str
    room_id: str | None
    room_type: RoomType | None
    geometry: AnalysisPolygon | None
    volume_m3: float | None
    area_m2: float | None
    section_index: int | None
    exposure_directions: list[str]


class AirflowConnection(Model):
    id: str
    start_node_id: str
    end_node_id: str
    category: str
    opening_id: str | None
    width_m: float
    height_m: float
    physical_area_m2: float
    availability_factor: float
    effective_area_m2: float
    discharge_coefficient: float | None
    passage_resistance_coefficient: float | None
    bend_count: int
    orientation: str | None
    geometry: tuple[Point, Point] | None
    is_virtual: bool
    is_synthetic: bool
    passage_length_m: float | None


class PhysicalMetrics(Model):
    room_id: str
    room_type: RoomType
    volume_m3: float | None
    incoming_airflow_m3_s: float | None
    outgoing_airflow_m3_s: float | None
    direct_outdoor_inflow_m3_s: float | None
    enclosed_room_inflow_m3_s: float | None
    outgoing_exterior_airflow_m3_s: float | None
    total_ach: float | None
    direct_outdoor_ach: float | None
    mean_air_age_s: float | None
    age_based_ach: float | None
    incoming_source_fractions: list[tuple[RoomType, float | None]]
    outgoing_source_fractions: list[tuple[RoomType, float | None]]
    metric_status: str
    air_age_status: str
    source_status: str


class RoomPhysicalMetrics(PhysicalMetrics):
    section_node_ids: list[str]


class NodePhysicalMetrics(PhysicalMetrics):
    node_id: str


class DirectionalRoomScore(Model):
    wind_direction: str
    weight: float
    direction_status: str
    age_based_ach: float | None
    target_age_based_ach: float | None
    score: float | None
    meets_reliability_threshold: bool | None
    physical_metric_status: str
    physical_metrics: RoomPhysicalMetrics | None


class VentilationRoomScore(Model):
    room_id: str
    room_type: RoomType
    eligible: bool
    target_age_based_ach: float | None
    importance_weight: float | None
    directional_scores: list[DirectionalRoomScore]
    weighted_mean_directional_score: float | None
    worst_direction_score: float | None
    worst_direction: str | None
    reliability_score: float | None
    reliable_directions: list[str]
    unreliable_directions: list[str]
    unavailable_directions: list[str]
    score: float | None
    complete: bool
    findings: list[Finding]


class AggregateMetric(Model):
    weighted_mean: float | None
    minimum: float | None
    maximum: float | None
    minimum_direction: str | None
    maximum_direction: str | None
    coverage_weight: float
    status: str
    weighted_mean_unbounded: bool
    maximum_unbounded: bool


class SourceAttribution(Model):
    source_type: RoomType
    conditional_weighted_mean_fraction: float | None
    maximum_fraction: float | None
    maximum_direction: str | None
    coverage_weight: float
    status: str


class DirectionalRoomMetrics(Model):
    wind_direction: str
    weight: float
    metrics: RoomPhysicalMetrics | None


class DirectionalNodeMetrics(Model):
    wind_direction: str
    weight: float
    metrics: NodePhysicalMetrics | None


class AggregatedVentilationRoom(Model):
    room_id: str
    room_type: RoomType
    section_node_ids: list[str]
    section_geometries: list[tuple[str, AnalysisPolygon | None]]
    directional_metrics: list[DirectionalRoomMetrics]
    metric_summaries: list[tuple[str, AggregateMetric]]
    source_attribution: list[SourceAttribution]
    stagnant_directions: list[str]
    failed_directions: list[str]
    status: str


class AggregatedHallwaySection(Model):
    node_id: str
    room_id: str
    room_type: RoomType
    geometry: AnalysisPolygon | None
    directional_metrics: list[DirectionalNodeMetrics]
    metric_summaries: list[tuple[str, AggregateMetric]]
    source_attribution: list[SourceAttribution]
    stagnant_directions: list[str]
    failed_directions: list[str]
    status: str


class ConnectionFlow(Model):
    connection_id: str
    start_node_id: str
    end_node_id: str
    effective_area_m2: float
    pressure_difference_pa: float | None
    airflow_m3_s: float | None
    active: bool


class DirectedAirflow(Model):
    connection_id: str
    source_node_id: str
    target_node_id: str
    airflow_m3_s: float
    opening_id: str | None
    is_virtual: bool
    outdoor_source: bool


class DirectionPhysicalMetrics(Model):
    status: str
    airflows: list[DirectedAirflow]
    nodes: list[NodePhysicalMetrics]
    rooms: list[RoomPhysicalMetrics]


class VentilationDirection(Model):
    wind_direction: str
    weight: float
    status: str
    flows: list[ConnectionFlow]
    physical_metrics: DirectionPhysicalMetrics | None


class VentilationAnalysis(Model):
    status: str
    scenario: str
    ceiling_height_m: float
    reference_wind_speed_mps: float
    directional_weights: list[tuple[str, float]]
    nodes: list[AirflowNode]
    connections: list[AirflowConnection]
    directions: list[VentilationDirection]
    rooms: list[AggregatedVentilationRoom]
    hallway_sections: list[AggregatedHallwaySection]


class VentilationVisualization(Model):
    type: Literal["ventilation"] = "ventilation"
    status: str
    overall_score: float | None
    weakest_room_id: str | None
    rooms: list[VentilationRoomScore]
    analysis: VentilationAnalysis | None = None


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
