import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from pydantic import TypeAdapter
from fpg_core.domain import CandidateMap, CandidatePoint, FloorPlan, FloorPlanRoom, Point, Polygon, ResolvedCandidateGrid, RoomId, RoomType
from app.contracts import JobEvent, JobSnapshot
from app.database.store import JobStore
from app.generation.manager import JobManager
from app.generation.preview import candidate_preview, attempt_preview


class SpatialPreviewTests(unittest.TestCase):
    def envelope(self, event):
        return TypeAdapter(JobEvent).validate_python({
            **event, "job_id": "test", "sequence": 1, "timestamp": "2026-01-01T00:00:00Z",
        })

    def test_candidate_preview_is_typed_and_bounded(self):
        point = SimpleNamespace(room_id="bedroom-1", room_type="bedroom", x=12, y=34)
        event = candidate_preview(SimpleNamespace(points=[point]), 1, "search")
        self.assertEqual(self.envelope(event).type, "candidate.preview")
        self.assertIsNone(candidate_preview(SimpleNamespace(points=[point] * 65), 1, "search"))
        self.assertIsNone(candidate_preview(SimpleNamespace(points=[SimpleNamespace(
            room_id="bad", room_type=None, x=float("nan"), y=2,
        )]), 1, "search"))

    def test_real_core_geometry_serializes(self):
        grid = ResolvedCandidateGrid((0, 10, 20, 30), (0, 10, 20, 30))
        room_id = RoomId("bedroom-1")
        candidate = CandidateMap(grid, (CandidatePoint(room_id, 10, 20, RoomType.BEDROOM),))
        candidate_event = self.envelope(candidate_preview(candidate, 1, "search"))
        self.assertEqual(candidate_event.points[0].room_id, room_id)
        self.assertEqual(candidate_event.points[0].x, 10)
        boundary = Polygon((Point(0, 0), Point(30, 0), Point(30, 30), Point(0, 30)))
        plan = FloorPlan(boundary, [FloorPlanRoom(room_id, RoomType.BEDROOM, "Bedroom", boundary)])
        geometry_event = self.envelope(attempt_preview(plan, 1, 1, "initial"))
        self.assertEqual(geometry_event.floor_plan.rooms[0].id, room_id)

    def test_attempt_preview_contains_geometry_not_result(self):
        boundary = {"points": [{"x": 0, "y": 0}, {"x": 20, "y": 0}, {"x": 20, "y": 20}, {"x": 0, "y": 20}]}
        room = SimpleNamespace(id="r", name="Room", room_type="bedroom", boundary=boundary,
                               role="standard", parent_room_id=None)
        plan = SimpleNamespace(boundary=boundary, rooms=[room], openings=[])
        event = attempt_preview(plan, 1, 1, "refinement", 1)
        parsed = self.envelope(event)
        self.assertEqual(parsed.type, "attempt.preview")
        self.assertEqual(parsed.refinement_round, 1)
        self.assertNotIn("score", event)
        self.assertNotIn("result", event)
        room.name = "x" * (70 * 1024)
        self.assertIsNone(attempt_preview(plan, 1, 1, "initial"))


class PreviewNotificationTests(unittest.IsolatedAsyncioTestCase):
    async def test_committed_preview_and_terminal_events_wake_replay(self):
        with TemporaryDirectory() as directory:
            store = JobStore(Path(directory) / "jobs.db")
            try:
                manager = JobManager(store, {}, 1, 1, 3600, 2)
                timestamp = "2026-01-01T00:00:00Z"
                snapshot = JobSnapshot(job_id="test", state="running",
                                       created_at=timestamp, updated_at=timestamp).model_dump(mode="json")
                store.create("test", timestamp, {}, {}, snapshot, {"type": "job.started"})
                waiting = manager.events_changed
                point = SimpleNamespace(room_id="r", room_type="bedroom", x=10, y=20)
                manager.emit(snapshot, candidate_preview(SimpleNamespace(points=[point]), 1, "search"))
                self.assertTrue(waiting.is_set())
                self.assertFalse(manager.events_changed.is_set())
                self.assertEqual(store.events("test", 1)[0]["type"], "candidate.preview")
                waiting = manager.events_changed
                manager.finish(snapshot, "completed", "candidate_trial_limit_reached")
                self.assertTrue(waiting.is_set())
                self.assertEqual([item["sequence"] for item in store.events("test", 0)], [1, 2, 3])
                self.assertEqual(store.events("test", 2)[0]["type"], "job.finished")
            finally:
                store.close()


if __name__ == "__main__":
    unittest.main()
