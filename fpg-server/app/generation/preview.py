"""Bounded, optional spatial observations; never used for plan eligibility."""

import json
import logging

from app.contracts import CandidatePreviewPoint, FloorGeometry
from app.serialization import to_json_value

log = logging.getLogger(__name__)
CANDIDATE_PREVIEW_INTERVAL = 0.2
MAX_PREVIEW_BYTES = 64 * 1024


def _bounded(event):
    if len(json.dumps(event, separators=(",", ":"), allow_nan=False)) > MAX_PREVIEW_BYTES:
        return None
    return event


def candidate_preview(candidate, trial_number, phase):
    try:
        if not 1 <= len(candidate.points) <= 64:
            return None
        points = [
            CandidatePreviewPoint(
                room_id=str(point.room_id), room_type=point.room_type,
                x=point.x, y=point.y,
            ).model_dump(mode="json")
            for point in candidate.points
        ]
        return _bounded({"type": "candidate.preview", "trial_number": trial_number,
                         "phase": phase, "points": points})
    except (AttributeError, TypeError, ValueError):
        log.debug("Candidate preview omitted", exc_info=True)
        return None


def attempt_preview(plan, candidate_number, attempt_number, stage, refinement_round=None):
    try:
        # Send geometry and identities only, not solver internals or debug metadata.
        rooms = [
            {"id": room.id, "room_type": room.room_type, "name": room.name,
             "boundary": room.boundary, "role": room.role, "parent_room_id": room.parent_room_id}
            for room in plan.rooms
        ]
        openings = [
            {"id": opening.id, "opening_type": opening.opening_type, "purpose": opening.purpose,
             "start": opening.start, "end": opening.end,
             "connected_room_ids": opening.connected_room_ids}
            for opening in plan.openings
        ]
        geometry = FloorGeometry.model_validate(to_json_value({
            "boundary": plan.boundary, "rooms": rooms, "openings": openings,
        })).model_dump(mode="json")
        return _bounded({"type": "attempt.preview", "candidate_number": candidate_number,
                         "attempt_number": attempt_number, "stage": stage,
                         "refinement_round": refinement_round, "floor_plan": geometry})
    except (AttributeError, TypeError, ValueError):
        log.debug("Attempt preview omitted", exc_info=True)
        return None
