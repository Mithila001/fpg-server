"""HTTP routes for spatial preparation and generation jobs."""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from fpg_core.domain import RoadRole, RoadType

from app.api import mapping, models
from app.application.jobs import JobState, QueueFullError
from app.services.contracts import ServiceStatus
from app.services.spatial.service import prepare_spatial


router = APIRouter()
ERRORS = {code: {"model": models.Error} for code in (404, 409, 422, 500, 503)}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def _job(request: Request, job_id: str):
    try:
        return request.app.state.generation_jobs.get(job_id)
    except KeyError:
        raise ApiError(404, "job_not_found", "The job does not exist or has expired.")


@router.get("/configuration", response_model=models.ConfigurationResponse, responses=ERRORS)
def configuration(request: Request):
    config = request.app.state.server_configuration
    prep = config.computational.preprocessing
    limits = config.spatial.buildable_space.validation_limits
    return models.ConfigurationResponse(room_types=[models.RoomTypeOption(room_type=r.room_type, minimum=r.minimum,
        maximum=r.maximum, sizes=[models.RoomSizeOption(size=s.size, min_width=s.min_width, max_width=s.max_width, min_area=s.min_area, max_area=s.max_area) for s in prep.room_sizes if s.room_type == r.room_type])
        for r in prep.room_count_rules if r.client_selectable],
        aspect_ratios=[r.label for r in prep.supported_aspect_ratios], aspect_ratio_values=[r.canonical_value for r in prep.supported_aspect_ratios], minimum_aspect_ratio=prep.min_aspect_ratio,
        maximum_aspect_ratio=prep.max_aspect_ratio, road_types=list(RoadType), road_roles=list(RoadRole),
        minimum_land_vertices=limits.minimum_vertex_count, maximum_land_vertices=limits.maximum_vertex_count,
        maximum_absolute_coordinate=limits.maximum_absolute_coordinate,
        minimum_usable_width=config.spatial.buildable_space.usable_land_constraints.minimum_width,
        minimum_usable_length=config.spatial.buildable_space.usable_land_constraints.minimum_length,
        default_room_size=prep.default_room_size,
        default_budget_seconds=config.generation_policy.default_budget_seconds,
        maximum_budget_seconds=config.generation_policy.maximum_budget_seconds)


@router.post("/spatial/prepare", response_model=models.SpatialResponse, responses=ERRORS)
def spatial_prepare(body: models.SpatialRequest, request: Request):
    try:
        input_data = mapping.spatial_request(body, request.app.state.server_configuration)
    except ValueError as exc:
        raise ApiError(422, "invalid_request", str(exc))
    result = prepare_spatial(input_data)
    if result.status is not ServiceStatus.SUCCEEDED:
        if result.status in (ServiceStatus.INVALID_INPUT, ServiceStatus.UNSUCCESSFUL):
            raise ApiError(422, result.error.code.value.lower(), result.error.message)
        raise ApiError(500, "internal_error", "Spatial preparation could not be completed.")
    return mapping.spatial_response(result.value)


@router.post("/generation/jobs", status_code=202, response_model=models.JobResponse, responses=ERRORS)
def submit(body: models.GenerationRequest, request: Request):
    try:
        requirements = mapping.generation_request(body, request.app.state.server_configuration)
        manager = request.app.state.generation_jobs
        job_id = manager.submit(requirements)
    except ValueError as exc:
        raise ApiError(422, "invalid_request", str(exc))
    except QueueFullError:
        raise ApiError(503, "queue_full", "Generation capacity is exhausted. Try again later.")
    return mapping.job_response(manager.get(job_id))


@router.get("/generation/jobs/{job_id}", response_model=models.JobResponse, responses=ERRORS)
def status(job_id: str, request: Request):
    return mapping.job_response(_job(request, job_id))


@router.get("/generation/jobs/{job_id}/result", response_model=models.GenerationResultResponse, responses=ERRORS)
def result(job_id: str, request: Request):
    job = _job(request, job_id)
    if job.state in (JobState.QUEUED, JobState.RUNNING):
        raise ApiError(409, "result_pending", "The generation job is not complete.")
    if job.state is not JobState.SUCCEEDED or job.selected is None:
        raise ApiError(409, "result_unavailable", "The job did not produce a successful result.")
    return mapping.generation_result(job)


@router.post("/generation/jobs/{job_id}/cancel", response_model=models.JobResponse, responses=ERRORS)
def cancel(job_id: str, request: Request):
    _job(request, job_id)
    manager = request.app.state.generation_jobs
    try:
        cancelled = manager.cancel(job_id)
    except KeyError:
        raise ApiError(404, "job_not_found", "The job does not exist or has expired.")
    if not cancelled:
        raise ApiError(409, "job_terminal", "The job has already finished.")
    return mapping.job_response(manager.get(job_id))
