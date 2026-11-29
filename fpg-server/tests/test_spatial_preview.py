import unittest
from types import SimpleNamespace

from pydantic import TypeAdapter
from app.contracts import JobEvent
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


if __name__ == "__main__":
    unittest.main()
