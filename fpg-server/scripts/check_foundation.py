"""Lightweight configuration and service-contract self-check."""

from __future__ import annotations

import tempfile
from pathlib import Path

from fpg_core.config import FpgCoreConfig
from fpg_core.domain import FloorWidthAlignment, Point, Polygon, RoomType, RoadAttachment, RoadRole, RoadType
from fpg_core.floor_plan_preprocessing.contracts import RequestedRoom

from app.configuration import load_configuration
from app.services.floor_plan.contracts import FloorLimits, FloorPlanGenerationInput
from app.services.spatial.contracts import SpatialPreparationInput


def main() -> None:
    config = load_configuration()
    assert isinstance(config.computational, FpgCoreConfig)
    assert config.spatial.project_units_per_meter == 10
    assert config.execution.total_time_budget_seconds == 120
    assert config.execution.maximum_initial_solving_attempts == 5
    assert config.execution.minimum_hallway_count == 1
    assert config.execution.maximum_hallway_count == 4
    assert config.execution.refinement_profile == "B"
    assert config.execution.maximum_refinement_rounds == 5
    assert len(config.computational.preprocessing.room_sizes) > 0

    with tempfile.TemporaryDirectory() as directory:
        invalid = Path(directory) / "invalid.toml"
        invalid.write_text(
            Path("app/config/server.toml").read_text(encoding="utf-8").replace(
                "maximum_initial_solving_attempts = 5",
                "maximum_initial_solving_attempts = 0",
            ),
            encoding="utf-8",
        )
        try:
            load_configuration(invalid)
        except ValueError:
            pass
        else:
            raise AssertionError("invalid execution configuration was accepted")

    polygon = Polygon((Point(0, 0), Point(100, 0), Point(100, 100), Point(0, 100)))
    spatial = SpatialPreparationInput(
        polygon, (RoadAttachment(0, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),)
    )
    assert spatial.to_core_request().land_boundary is polygon
    generation = FloorPlanGenerationInput(
        FloorLimits(70, 90),
        "4:3",
        (RequestedRoom(RoomType.BEDROOM, requested_size="medium"),),
        Point(10, 20),
        FloorWidthAlignment.PARALLEL_TO_ENTRY_ROAD,
    )
    request = generation.to_core_request()
    assert request.floor_limits.max_width == 70
    assert request.floor_limits.max_length == 90
    assert generation.placement_origin == Point(10, 20)
    print("Configuration and service-contract checks: OK")


if __name__ == "__main__":
    main()
