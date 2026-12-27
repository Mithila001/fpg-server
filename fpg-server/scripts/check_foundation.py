"""Lightweight configuration and service-contract self-check."""

from __future__ import annotations

import tempfile
from pathlib import Path
from unittest.mock import patch

from fpg_core.config import FpgCoreConfig
from fpg_core.domain import Point, Polygon, RoomType, RoadAttachment, RoadRole, RoadType
from fpg_core.usable_land.transform import RoadAlignedTransform
from fpg_core.floor_plan_preprocessing.contracts import RequestedRoom

from app.configuration import load_configuration, load_spatial_configuration
from app.services.contracts import ServiceStatus
from app.services.spatial.service import prepare_spatial
from app.services.floor_plan.contracts import FloorLimits, FloorPlanGenerationInput
from app.services.spatial.contracts import SpatialPreparationInput


def main() -> None:
    config = load_configuration()
    assert isinstance(config.computational, FpgCoreConfig)
    assert config.spatial.project_units_per_meter == 10
    assert config.execution.total_time_budget_seconds == 150
    assert config.generation_policy.default_budget_seconds == 150
    assert config.computational.floor_plan_solver.initial.solver.max_time_seconds == 30
    assert config.computational.floor_plan_solver.initial.preparation.coordinate_step == 2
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
        spatial_config = load_spatial_configuration(invalid)
        land = Polygon((Point(0, 0), Point(300, 0), Point(300, 240), Point(0, 240)))
        request = SpatialPreparationInput(land, (RoadAttachment(0, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),))
        with patch("app.services.spatial.service.load_spatial_configuration", return_value=spatial_config):
            assert prepare_spatial(request).status is ServiceStatus.SUCCEEDED
        defaults = Path("app/config/server.toml").read_text(encoding="utf-8")
        for key, old, new in (
            ("total_time_budget_seconds", 150, 180),
            ("maximum_initial_solving_attempts", 5, 6),
            ("maximum_hallway_count", 4, 5),
            ("maximum_refinement_rounds", 5, 6),
        ):
            original = f"{key} = {old}"
            assert original in defaults
            invalid.write_text(defaults.replace(original, f"{key} = {new}"), encoding="utf-8")
            assert getattr(load_configuration(invalid).execution, key) == new

        for old, new in (
            ("total_time_budget_seconds = 150", "total_time_budget_seconds = 0"),
            ("minimum_hallway_count = 1", "minimum_hallway_count = 0"),
            ("minimum_hallway_count = 1", "minimum_hallway_count = 5"),
            ("maximum_refinement_rounds = 5", "maximum_refinement_rounds = -1"),
        ):
            assert old in defaults
            invalid.write_text(defaults.replace(old, new), encoding="utf-8")
            try:
                load_configuration(invalid)
            except ValueError:
                pass
            else:
                raise AssertionError(f"invalid execution setting accepted: {new}")

    polygon = Polygon((Point(0, 0), Point(100, 0), Point(100, 100), Point(0, 100)))
    spatial = SpatialPreparationInput(
        polygon, (RoadAttachment(0, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),)
    )
    assert spatial.to_core_request().land_boundary is polygon
    generation = FloorPlanGenerationInput(
        FloorLimits(70, 90),
        "4:3",
        (RequestedRoom(RoomType.BEDROOM, requested_size="medium"),),
        RoadAlignedTransform(Point(10, 20), (1, 0), (0, 1)),
    )
    request = generation.to_core_request()
    assert request.floor_limits.max_width == 70
    assert request.floor_limits.max_length == 90
    assert generation.placement.origin == Point(10, 20)
    print("Configuration and service-contract checks: OK")


if __name__ == "__main__":
    main()
