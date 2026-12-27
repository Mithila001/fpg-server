"""Bounded live SSE delivery; computational work remains independent."""
import asyncio
import queue
import time
from collections.abc import AsyncIterator

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from app.api import mapping, models
from app.api.routes import ApiError, ERRORS
from app.application.contracts import ProgressKind
from app.application.jobs import JobState, QueueFullError


class EventStreamResponse(StreamingResponse):
    media_type = "text/event-stream"


router = APIRouter()
_TERMINAL = {JobState.SUCCEEDED, JobState.UNSUCCESSFUL, JobState.FAILED, JobState.CANCELLED}
_GEOMETRY = {ProgressKind.INITIAL_GEOMETRY, ProgressKind.REFINED_GEOMETRY,
             ProgressKind.POST_PROCESSED_GEOMETRY, ProgressKind.OPENINGS_GEOMETRY}
_ASSESSMENT = {ProgressKind.EVALUATION, ProgressKind.RUN_OUTCOME, ProgressKind.QUALITY}


def _geometry(plan, placement, selected):
    return models.StreamGeometryPayload(selected=selected, boundary=mapping.polygon(plan.boundary),
        rooms=[models.StreamRoom(id=r.id, room_type=r.room_type, name=r.name,
            boundary=mapping.polygon(r.boundary), parent_room_id=r.parent_room_id) for r in plan.rooms],
        openings=[models.Opening(id=o.id, opening_type=o.opening_type.value, purpose=o.purpose.value,
            start=mapping.point(o.start), end=mapping.point(o.end), connected_room_ids=list(o.connected_room_ids))
            for o in plan.openings], placement=mapping.placement(placement))


def _envelope(snapshot, elapsed, event=None, *, selected=False):
    if selected:
        selected_run = snapshot.selected
        plan = selected_run.result.value.final_available_floor_plan
        return models.StreamEvent(job_id=snapshot.id, type="geometry", run=selected_run.number,
            stage="selected_floor_plan", outcome="selected", elapsed_seconds=elapsed,
            payload=_geometry(plan, snapshot.placement, True))
    if event is None:
        if snapshot.state in _TERMINAL:
            available = snapshot.state is JobState.SUCCEEDED and snapshot.selected is not None
            return models.StreamEvent(job_id=snapshot.id, type="terminal", stage="job",
                outcome=snapshot.termination.value, elapsed_seconds=elapsed,
                payload=models.StreamTerminalPayload(state=snapshot.state, termination=snapshot.termination,
                    result_available=available,
                    result_url=f"/generation/jobs/{snapshot.id}/result" if available else None))
        return models.StreamEvent(job_id=snapshot.id, type="progress", stage="job", outcome=snapshot.state.value,
            elapsed_seconds=elapsed, payload=models.StreamProgressPayload(state=snapshot.state))
    kind = event.kind
    common = dict(job_id=snapshot.id, run=event.run or None, stage=kind.value, iteration=event.number,
                  outcome=event.outcome, elapsed_seconds=elapsed)
    if kind in _GEOMETRY and event.geometry is not None:
        return models.StreamEvent(type="geometry", payload=_geometry(event.geometry, snapshot.placement, False), **common)
    if kind in _ASSESSMENT:
        return models.StreamEvent(type="assessment", payload=models.StreamAssessmentPayload(
            progress_kind=kind, score=event.score), **common)
    return models.StreamEvent(type="progress", payload=models.StreamProgressPayload(
        state=snapshot.state, progress_kind=kind), **common)


def _frame(event: models.StreamEvent) -> str:
    return f"event: {event.type}\ndata: {event.model_dump_json()}\n\n"


@router.get("/generation/jobs/{job_id}/events", response_class=EventStreamResponse,
    responses={200: {"model": models.StreamEvent, "description": "Live SSE envelopes; no historical replay.",
                     "content": {"text/event-stream": {"schema": {"$ref": "#/components/schemas/StreamEvent"}}}}, **ERRORS})
def events(job_id: str, request: Request):
    manager = request.app.state.generation_jobs
    try:
        initial, updates, initial_elapsed = manager.subscribe(job_id)
    except KeyError:
        raise ApiError(404, "job_not_found", "The job does not exist or has expired.")
    except QueueFullError:
        raise ApiError(503, "stream_capacity", "Event stream capacity is exhausted. Try again later.")

    async def stream() -> AsyncIterator[str]:
        last_heartbeat = time.monotonic()
        try:
            if initial.state not in _TERMINAL:
                yield _frame(_envelope(initial, initial_elapsed))
                if initial.progress is not None:
                    yield _frame(_envelope(initial, initial_elapsed, initial.progress))
                if initial.geometry is not None and initial.geometry is not initial.progress:
                    yield _frame(_envelope(initial, initial_elapsed, initial.geometry))
            elif initial.state is not JobState.SUCCEEDED and initial.geometry is not None:
                yield _frame(_envelope(initial, initial_elapsed, initial.geometry))
            if initial.state in _TERMINAL:
                if initial.state is JobState.SUCCEEDED and initial.selected is not None:
                    yield _frame(_envelope(initial, initial_elapsed, selected=True))
                yield _frame(_envelope(initial, initial_elapsed))
                return
            while True:
                try:
                    kind, snapshot, elapsed = updates.get_nowait()
                except queue.Empty:
                    if time.monotonic() - last_heartbeat >= 15:
                        yield ": keep-alive\n\n"
                        last_heartbeat = time.monotonic()
                    await asyncio.sleep(0.1)
                    continue
                if kind == "progress":
                    yield _frame(_envelope(snapshot, elapsed, snapshot.progress))
                elif snapshot.state in _TERMINAL:
                    if snapshot.state is JobState.SUCCEEDED and snapshot.selected is not None:
                        yield _frame(_envelope(snapshot, elapsed, selected=True))
                    yield _frame(_envelope(snapshot, elapsed))
                    return
                else:
                    yield _frame(_envelope(snapshot, elapsed))
        finally:
            manager.unsubscribe(job_id, updates)

    return EventStreamResponse(stream(), headers={
        "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
        background=BackgroundTask(manager.unsubscribe, job_id, updates))
