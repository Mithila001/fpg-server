"""Explicit adapters between HTTP models and service/Core contracts."""
from collections import Counter
from dataclasses import fields, is_dataclass
from enum import Enum
import math

from fpg_core.domain import Point, Polygon, RoadAttachment, RoomType
from fpg_core.floor_plan_preprocessing.config import canonical_aspect_ratio, ExcessAttachedBathroomPolicy
from fpg_core.usable_land.transform import RoadAlignedTransform
from fpg_core.geometry_analysis import analyze_wall_topology, WallAnalysisConfig, room_polygon, measure_room_shape
from fpg_core.floor_plan_scoring.evaluators.natural_ventilation import NaturalVentilationEvaluation
from app.api import models
from app.application.contracts import GenerationJobRequirements
from app.services.floor_plan.contracts import FloorLimits, FloorPlanGenerationInput, RequestedRoom
from app.services.spatial.contracts import SpatialPreparationInput


def placement_to_core(p):
    if p is None:
        return None
    x, y = p.x_axis, p.y_axis
    if not (math.isclose(math.hypot(*x), 1, abs_tol=1e-7) and math.isclose(math.hypot(*y), 1, abs_tol=1e-7)
            and math.isclose(x[0]*y[0]+x[1]*y[1], 0, abs_tol=1e-7) and x[0]*y[1]-x[1]*y[0] > 0):
        raise ValueError("placement axes must be positive-handed and orthonormal")
    return RoadAlignedTransform(Point(p.origin.x, p.origin.y), x, y)


def spatial_request(request, config):
    limits = config.spatial.buildable_space.validation_limits
    if not limits.minimum_vertex_count <= len(request.land_boundary) <= limits.maximum_vertex_count:
        raise ValueError("land vertex count is outside configured limits")
    if any(abs(v) > limits.maximum_absolute_coordinate for p in request.land_boundary for v in (p.x, p.y)):
        raise ValueError("land coordinate exceeds the configured limit")
    if any(r.boundary_edge_index >= len(request.land_boundary) for r in request.roads):
        raise ValueError("road references an unknown boundary edge")
    return SpatialPreparationInput(Polygon(tuple(Point(p.x, p.y) for p in request.land_boundary)),
        tuple(RoadAttachment(r.boundary_edge_index, r.role, r.road_type) for r in request.roads))


def generation_request(request, config):
    prep = config.computational.preprocessing
    counts = Counter(r.room_type for r in request.rooms)
    rules = {r.room_type: r for r in prep.room_count_rules}
    for room_type, count in counts.items():
        if room_type not in rules or not rules[room_type].client_selectable or count > rules[room_type].maximum:
            raise ValueError("unsupported room type or room count")
    if any(counts[r.room_type] < r.minimum for r in prep.room_count_rules if r.client_selectable):
        raise ValueError("required room counts are not satisfied")
    if any(counts[t] == 0 for t in prep.mandatory_room_types):
        raise ValueError("mandatory room types are missing")
    if any(r.requested_size is not None and not any(s.room_type == r.room_type and s.size == r.requested_size for s in prep.room_sizes) for r in request.rooms):
        raise ValueError("unsupported room size")
    if prep.excess_attached_bathrooms is ExcessAttachedBathroomPolicy.REJECT and counts[RoomType.ATTACHED_BATHROOM] > counts[RoomType.BEDROOM]:
        raise ValueError("attached bathrooms cannot outnumber bedrooms")
    ids = [r.id for r in request.rooms if r.id is not None]
    if len(ids) != len(set(ids)):
        raise ValueError("room identifiers must be unique")
    if request.budget_seconds is not None and request.budget_seconds > config.generation_policy.maximum_budget_seconds:
        raise ValueError("generation budget exceeds the configured maximum")
    ratio = request.aspect_ratio
    if isinstance(ratio, str):
        if ratio not in {r.label for r in prep.supported_aspect_ratios}:
            raise ValueError("unsupported aspect ratio")
    elif (not math.isfinite(ratio) or not prep.min_aspect_ratio <= ratio <= prep.max_aspect_ratio
          or canonical_aspect_ratio(ratio, prep.supported_aspect_ratios) is None):
        raise ValueError("aspect ratio is outside the configured range")
    generation = FloorPlanGenerationInput(FloorLimits(request.floor_limits.max_width, request.floor_limits.max_length),
        ratio, tuple(RequestedRoom(r.room_type, r.id, r.name, r.requested_size) for r in request.rooms),
        placement_to_core(request.placement))
    return GenerationJobRequirements(generation, request.budget_seconds)


def point(p):
    return models.Point(x=p.x, y=p.y)


def polygon(p):
    return [point(x) for x in p.points]


def placement(p):
    return None if p is None else models.Placement(origin=point(p.origin), x_axis=p.x_axis, y_axis=p.y_axis)


def spatial_response(output):
    return models.SpatialResponse(buildable_boundary=polygon(output.buildable.buildable_land.boundary),
        usable_boundary=polygon(output.usable.usable_land.boundary), floor_width=output.floor_width,
        floor_length=output.floor_length, floor_width_alignment=output.floor_width_alignment.value,
        placement=placement(output.placement), duration_seconds=output.duration_seconds)


def job_response(job):
    return models.JobResponse(id=job.id, state=job.state.value, termination=job.termination.value if job.termination else None,
        submitted_at=job.submitted_at, started_at=job.started_at, finished_at=job.finished_at,
        progress=job.progress.kind.value if job.progress else None)


def _json(value):
    """Serialize selected Core analytical payloads, replacing unbounded values with null."""
    if isinstance(value, Enum):
        return value.value
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if is_dataclass(value):
        return {f.name: _json(getattr(value, f.name)) for f in fields(value)}
    if isinstance(value, dict):
        return {str(k): _json(v) for k, v in value.items()}
    if isinstance(value, (tuple, list)):
        return [_json(v) for v in value]
    raise TypeError(f"unsupported analytical value: {type(value).__name__}")


def visualization(key, payload):
    if isinstance(payload, NaturalVentilationEvaluation):
        analysis = payload.analysis
        result = {"type": "ventilation", "status": payload.status, "overall_score": payload.overall_score,
                  "rooms": payload.rooms, "weakest_room_id": payload.weakest_room_id}
        if analysis is not None:
            result["analysis"] = {"status": analysis.status, "scenario": analysis.scenario,
                "ceiling_height_m": analysis.ventilation_config.ceiling_height_m,
                "reference_wind_speed_mps": analysis.ventilation_config.reference_wind_speed_mps,
                "directional_weights": analysis.directional_weights,
                "nodes": analysis.prepared_network.nodes, "connections": analysis.prepared_network.connections,
                "directions": [{"wind_direction": d.wind_direction, "weight": d.weight, "status": d.status,
                    "flows": d.pressure_solution.connections,
                    "physical_metrics": ({"status": d.physical_metrics.status, "airflows": d.physical_metrics.airflows,
                         "nodes": d.physical_metrics.nodes, "rooms": d.physical_metrics.rooms}
                         if d.physical_metrics else None)} for d in analysis.directions],
                "rooms": analysis.rooms, "hallway_sections": analysis.hallway_sections}
        return models.VentilationVisualization.model_validate(_json(result))
    if not isinstance(payload, dict):
        return None
    if key in ("architectural_floor_traffic_quality", "floor_traffic_quality"):
        data = {k: v for k, v in payload.items() if k in ("rooms", "clearance", "components", "hallway_utilization", "heatmap")}
        data["type"] = "traffic"
        data["rules"] = [{"rule_id": r["rule"].rule_id, "weight": r["rule"].weight,
                          "score": r["score"], "routes": r["routes"]} for r in payload.get("rules", [])]
        return models.TrafficVisualization.model_validate(_json(data))
    if key in ("private_zone_quality", "architectural_private_zone_quality"):
        return models.PrivacyVisualization.model_validate(_json({"type": "privacy", "routes": payload.get("routes", []), "clearance": payload.get("clearance")}))
    return None


def generation_result(job):
    run = job.selected
    result = run.result.value
    plan = result.final_available_floor_plan
    topology = analyze_wall_topology(plan, WallAnalysisConfig())
    scale = topology.scale
    walls = []
    for w in topology.walls:
        if w.orientation.value == "horizontal":
            start, end = (w.start / scale, w.fixed_coordinate / scale), (w.end / scale, w.fixed_coordinate / scale)
        else:
            start, end = (w.fixed_coordinate / scale, w.start / scale), (w.fixed_coordinate / scale, w.end / scale)
        walls.append(models.Wall(id=w.id, start=models.Point(x=start[0], y=start[1]), end=models.Point(x=end[0], y=end[1]),
            kind=w.kind.value, room_ids=list(w.room_ids), length=w.length / scale,
            exterior_side=w.exterior_side.value if w.exterior_side else None))
    rooms = []
    for room in plan.rooms:
        shape = room_polygon((p.x, p.y) for p in room.boundary.points)
        measured = measure_room_shape(shape)
        rooms.append(models.Room(id=room.id, room_type=room.room_type, name=room.name, boundary=polygon(room.boundary),
            parent_room_id=room.parent_room_id, width=measured.width, length=measured.height,
            area=shape.area, area_square_metres=shape.area / 100, edge_lengths=list(measured.edge_lengths)))
    openings = [models.Opening(id=o.id, opening_type=o.opening_type.value, purpose=o.purpose.value,
        start=point(o.start), end=point(o.end), connected_room_ids=list(o.connected_room_ids)) for o in plan.openings]
    floor = result.active_specification.floor
    mapped_plan = models.FloorPlan(boundary=polygon(plan.boundary), width=floor.width, length=floor.length,
        rooms=rooms, walls=walls, openings=openings, placement=placement(result.request.placement))
    evaluations = []
    details = result.architectural_evaluation.details
    for item in details.evaluator_results if details else ():
        evaluations.append(models.Evaluation(key=item.evaluator_key, group=item.group_key, status=item.status.value,
            score=item.raw_score, contribution=item.contribution,
            findings=[models.Finding(code=f.code, message=f.message, severity=f.severity.value, subject_ids=list(f.subject_ids),
                metrics=[models.Metric(name=m.name, value=m.value, unit=m.unit) for m in f.metrics]) for f in item.findings],
            metrics=[models.Metric(name=m.name, value=m.value, unit=m.unit) for m in item.metrics],
            visualization=visualization(str(item.evaluator_key), item.visualization_payload)))
    return models.GenerationResultResponse(job_id=job.id, termination=job.termination.value,
        duration_seconds=max(0, job.finished_at-job.started_at), score=run.score, warnings=list(result.warnings),
        floor_plan=mapped_plan, evaluations=evaluations)
