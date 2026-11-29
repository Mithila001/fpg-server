from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import re
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.sse import EventSourceResponse, ServerSentEvent, format_sse_event
from fpg_core.buildable_land import BuildableLandConfig, BuildableLandError, BuildableLandInput, calculate_buildable_land
from fpg_core.domain import BuildableSpaceRequestData, Point as CorePoint, Polygon as CorePolygon, RoadAttachment, RoadRole, RoadType
from fpg_core.usable_land import UsableLandConfig, UsableLandError, UsableLandInput, find_usable_land
from pydantic import Field, StrictInt, TypeAdapter
from starlette.background import BackgroundTask
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config.profile import load_profile
from app.contracts import Error, GenerationRequest, JobEvent, JobSnapshot, Model, Polygon
from app.database.store import JobStore
from app.generation.manager import JobManager
from app.serialization import to_json_value


class Settings:
    def __init__(self):
        self.database = Path(os.getenv("FPG_DATABASE_PATH", "data/generation.sqlite3"))
        self.workers = int(os.getenv("FPG_GENERATION_WORKERS", "1"))
        self.queue_size = int(os.getenv("FPG_QUEUE_SIZE", "16"))
        self.retention = int(os.getenv("FPG_RETENTION_SECONDS", "3600"))
        self.grace = float(os.getenv("FPG_CANCELLATION_GRACE_SECONDS", "2"))
        self.heartbeat = float(os.getenv("FPG_SSE_HEARTBEAT_SECONDS", "15"))
        self.origins = [x.strip() for x in os.getenv("FPG_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if x.strip()]
        if (min(self.workers, self.queue_size, self.retention, self.grace, self.heartbeat) <= 0
                or not math.isfinite(self.grace) or not math.isfinite(self.heartbeat)):
            raise ValueError("FPG service limits must be positive")


settings = Settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    document, config = load_profile()
    store = JobStore(settings.database)
    jobs = JobManager(store, document, settings.workers, settings.queue_size, settings.retention, settings.grace)
    try:
        await jobs.start()
        app.state.profile, app.state.core, app.state.manager = document, config, jobs
        app.state.ready = True
        yield
    finally:
        app.state.ready = False
        await jobs.shutdown()
        store.close()


app = FastAPI(title="FPG Server", version="1.0", lifespan=lifespan,
              responses={422: {"model": Error}, 404: {"model": Error}, 503: {"model": Error}})
app.add_middleware(CORSMiddleware, allow_origins=settings.origins, allow_credentials=True,
                   allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
                   allow_headers=["Content-Type", "Accept", "Last-Event-ID", "Authorization"])
log = logging.getLogger(__name__)


class JsonFormatter(logging.Formatter):
    def format(self, record):
        data = {"time": datetime.now(UTC).isoformat(), "level": record.levelname,
                "logger": record.name, "message": record.getMessage()}
        for field in ("job_id", "state", "reason"):
            if hasattr(record, field):
                data[field] = getattr(record, field)
        if record.exc_info:
            data["exception"] = self.formatException(record.exc_info)
        return json.dumps(data)


handler = logging.StreamHandler()
handler.setFormatter(JsonFormatter())
logging.getLogger("app").addHandler(handler)
logging.getLogger("app").setLevel(logging.INFO)
logging.getLogger("app").propagate = False


def error_response(status: int, code: str, message: str, stage: str | None = None):
    return JSONResponse(status_code=status, content=Error(code=code, message=message, stage=stage).model_dump())


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return error_response(422, "invalid_request", "The request is invalid.", "validation")


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    code = ("not_found" if exc.status_code == 404 else "invalid_request" if exc.status_code == 422
            else "service_unavailable" if exc.status_code == 503 else "http_error")
    return error_response(exc.status_code, code, str(exc.detail))


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    log.exception("Unhandled request error")
    return error_response(500, "internal_error", "The request could not be completed.")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/ready")
async def ready(request: Request):
    manager(request)
    return {"status": "ready"}


def manager(request: Request) -> JobManager:
    if not getattr(request.app.state, "ready", False):
        raise HTTPException(503, "Service is not ready.")
    jobs = request.app.state.manager
    if jobs.stopping or any(task.done() for task in jobs.tasks):
        raise HTTPException(503, "Service is not ready.")
    try:
        jobs.store.connection.execute("SELECT 1")
    except Exception:
        raise HTTPException(503, "Service is not ready.")
    return jobs


class RoomRequirement(Model):
    room_type: str
    minimum: int
    maximum: int
    client_selectable: bool


class RoomSize(Model):
    room_type: str
    size: str
    min_width: float
    max_width: float
    min_area: float
    max_area: float


class AspectRatio(Model):
    label: str
    canonical_value: float


class Metadata(Model):
    schema_version: int
    project_units_per_meter: int
    front_axis: str
    road_types: list[str]
    room_requirements: list[RoomRequirement]
    room_sizes: list[RoomSize]
    aspect_ratios: list[AspectRatio]


@app.get("/api/v1/metadata", response_model=Metadata)
async def metadata(request: Request):
    manager(request)
    profile = request.app.state.profile
    pre = profile["flow_configuration"]["preprocessing"]
    return Metadata(schema_version=9, project_units_per_meter=10, front_axis="-Y",
                    road_types=list(profile["buildable_space"]["active_profile"]["road_adjustments"]),
                    room_requirements=pre["room_count_rules"], room_sizes=pre["room_sizes"],
                    aspect_ratios=pre["supported_aspect_ratios"])


class LandPoint(Model):
    x: StrictInt
    y: StrictInt


class LandBoundary(Model):
    points: list[LandPoint] = Field(min_length=4)


class Road(Model):
    boundary_edge_index: StrictInt = Field(ge=0)
    role: RoadRole
    road_type: RoadType


class BuildableRequest(Model):
    land_boundary: LandBoundary
    roads: list[Road] = Field(min_length=1)


class EdgeSetback(Model):
    edge_index: int
    side: str
    base_setback: int
    road_adjustment: int
    final_setback: int
    road_type: RoadType | None


class BuildableLand(Model):
    boundary: Polygon
    area: float
    edge_setbacks: list[EdgeSetback]


class UsableLand(Model):
    boundary: Polygon
    width: int
    length: int
    area: int
    floor_width_alignment: str
    entry_road_edge_index: int


class BuildableResponse(Model):
    project_units_per_meter: int
    original_land_area: float
    buildable_land: BuildableLand
    usable_land: UsableLand
    reference_profile: str


def calculate_space(body: BuildableRequest, config):
    data = BuildableSpaceRequestData(
        land_boundary=CorePolygon(tuple(CorePoint(p.x, p.y) for p in body.land_boundary.points)),
        roads=tuple(RoadAttachment(r.boundary_edge_index, r.role, r.road_type) for r in body.roads),
    )
    build = calculate_buildable_land(BuildableLandInput(request=data, config=BuildableLandConfig(
        setback_profile=config.active_profile, validation_limits=config.validation_limits))).result
    usable = find_usable_land(UsableLandInput(buildable_land=build.buildable_land, land=build.normalized_land,
        config=UsableLandConfig.from_constraints(config.usable_land_constraints))).result
    points = build.normalized_land.boundary.points
    area = abs(sum(p.x * points[(i + 1) % len(points)].y - points[(i + 1) % len(points)].x * p.y
                   for i, p in enumerate(points))) / 2
    return BuildableResponse(project_units_per_meter=10, original_land_area=area,
                             buildable_land=to_json_value(build.buildable_land), usable_land=to_json_value(usable),
                             reference_profile=config.active_profile.name)


@app.post("/api/v1/buildable-space", response_model=BuildableResponse)
async def buildable_space(body: BuildableRequest, request: Request):
    manager(request)
    try:
        return await asyncio.to_thread(calculate_space, body, request.app.state.core.buildable_space)
    except (BuildableLandError, UsableLandError):
        return error_response(422, "invalid_land", "The land or road configuration cannot be used.", "buildable_space")


class JobCreated(Model):
    job_id: str
    state: str
    status_url: str
    events_url: str
    cancellation_url: str


@app.post("/api/v1/floor-plan-jobs", status_code=202, response_model=JobCreated)
async def create_job(body: GenerationRequest, request: Request):
    jobs = manager(request)
    pre = request.app.state.profile["flow_configuration"]["preprocessing"]
    if isinstance(body.aspect_ratio, str) and body.aspect_ratio not in {r["label"] for r in pre["supported_aspect_ratios"]}:
        return error_response(422, "invalid_request", "Unsupported aspect ratio.", "validation")
    selectable = {r["room_type"] for r in pre["room_count_rules"] if r["client_selectable"]}
    sizes = {(r["room_type"], r["size"]) for r in pre["room_sizes"]}
    if any(room.room_type.value not in selectable or
           (room.requested_size is not None and (room.room_type.value, room.requested_size) not in sizes)
           for room in body.rooms):
        return error_response(422, "invalid_request", "Unsupported room type or size.", "validation")
    snapshot = jobs.submit(body.model_dump(mode="json"))
    if snapshot is None:
        return error_response(503, "queue_full", "The generation queue is full.")
    base = f"/api/v1/floor-plan-jobs/{snapshot['job_id']}"
    return JobCreated(job_id=snapshot["job_id"], state=snapshot["state"], status_url=base,
                      events_url=base + "/events", cancellation_url=base)


def lookup(jobs: JobManager, job_id: str):
    try:
        canonical = str(UUID(job_id))
    except ValueError:
        raise HTTPException(422, "Invalid job identifier.")
    snapshot = jobs.snapshot(canonical)
    if snapshot is None:
        raise HTTPException(404, "No retained generation job was found.")
    return canonical, snapshot


@app.get("/api/v1/floor-plan-jobs/{job_id}", response_model=JobSnapshot)
async def get_job(job_id: str, request: Request):
    return lookup(manager(request), job_id)[1]


@app.delete("/api/v1/floor-plan-jobs/{job_id}", response_model=JobSnapshot)
async def cancel_job(job_id: str, request: Request):
    jobs = manager(request)
    canonical, _ = lookup(jobs, job_id)
    return jobs.cancel(canonical)


@app.get("/api/v1/floor-plan-jobs/{job_id}/events", response_model=None)
async def events(job_id: str, request: Request, last_event_id: str | None = Header(default=None, alias="Last-Event-ID")):
    jobs = manager(request)
    canonical, _ = lookup(jobs, job_id)
    raw = last_event_id if last_event_id is not None else request.query_params.get("after", "0")
    if not re.fullmatch(r"[0-9]+", raw):
        raise HTTPException(422, "Invalid event cursor.")
    normalized = raw.lstrip("0") or "0"
    if len(normalized) > 19:
        raise HTTPException(422, "Event cursor is ahead of the stream.")
    after = int(normalized)
    row = jobs.store.get(canonical)
    if after > row["last_sequence"]:
        raise HTTPException(422, "Event cursor is ahead of the stream.")
    if row["terminal"] and after == row["last_sequence"]:
        return Response(status_code=204)
    jobs.reservations[canonical] = jobs.reservations.get(canonical, 0) + 1
    released = False

    def release():
        nonlocal released
        if released:
            return
        released = True
        jobs.reservations[canonical] -= 1
        if not jobs.reservations[canonical]:
            del jobs.reservations[canonical]

    async def release_background():
        release()

    async def stream():
        cursor = after
        heartbeat = asyncio.get_running_loop().time() + settings.heartbeat
        try:
            while True:
                changed = jobs.events_changed
                rows = jobs.store.events(canonical, cursor)
                for item in rows:
                    cursor = item["sequence"]
                    event = ServerSentEvent(data=item, event="job_event", id=str(cursor))
                    yield format_sse_event(data_str=json.dumps(event.data, separators=(",", ":")), event=event.event, id=event.id)
                    if item["type"] == "job.finished":
                        return
                if asyncio.get_running_loop().time() >= heartbeat:
                    yield format_sse_event(comment=ServerSentEvent(comment="keep-alive").comment)
                    heartbeat = asyncio.get_running_loop().time() + settings.heartbeat
                # Drain replay batches immediately; otherwise wait for a committed
                # event or the existing heartbeat deadline, not a polling tick.
                if rows:
                    continue
                try:
                    await asyncio.wait_for(changed.wait(), timeout=max(0, heartbeat - asyncio.get_running_loop().time()))
                except TimeoutError:
                    pass
        finally:
            release()

    return EventSourceResponse(stream(), background=BackgroundTask(release_background),
                               headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


_openapi = app.openapi


def openapi_with_events():
    schema = _openapi()
    event = TypeAdapter(JobEvent).json_schema(ref_template="#/components/schemas/{model}")
    schemas = schema.setdefault("components", {}).setdefault("schemas", {})
    schemas.update(event.pop("$defs", {}))
    schemas["JobEvent"] = event
    response = schema["paths"]["/api/v1/floor-plan-jobs/{job_id}/events"]["get"]["responses"]["200"]
    response["content"] = {"text/event-stream": {"schema": {"$ref": "#/components/schemas/JobEvent"}}}
    return schema


app.openapi = openapi_with_events
