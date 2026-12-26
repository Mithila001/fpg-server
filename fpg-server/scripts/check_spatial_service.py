"""Focused caller-level verification for spatial preparation."""

from __future__ import annotations

import math

from fpg_core.domain import Point, Polygon, RoadAttachment, RoadRole, RoadType

from app.services.contracts import ServiceErrorCode, ServiceStatus
from app.services.spatial.contracts import SpatialPreparationInput
from app.services.spatial.service import prepare_spatial


def main() -> None:
    land = Polygon(
        (
            Point(0, 0),
            Point(300, 0),
            Point(300, 240),
            Point(0, 240),
        )
    )
    request = SpatialPreparationInput(
        land,
        (RoadAttachment(0, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),),
    )
    prepared = prepare_spatial(request)
    assert prepared.status is ServiceStatus.SUCCEEDED, prepared.error
    output = prepared.value
    assert output is not None
    buildable = output.buildable.buildable_land
    usable = output.usable.usable_land
    assert buildable is not None and usable is not None
    assert buildable.area > 0
    assert usable.width >= 60 and usable.length >= 60
    assert usable.area == usable.width * usable.length
    assert usable.entry_road_edge_index == 0
    assert output.project_units_per_meter == 10
    assert output.placement_origin == usable.boundary.points[0]
    assert output.floor_width_alignment is usable.floor_width_alignment
    assert output.duration_seconds > 0

    details = output.usable_details
    assert details.transform_origin is not None
    assert details.transform_x_axis != details.transform_y_axis
    for local, world in zip(details.selected_local_boundary.points, usable.boundary.points):
        expected_x = (
            details.transform_origin.x
            + details.transform_x_axis[0] * local.x
            + details.transform_y_axis[0] * local.y
        )
        expected_y = (
            details.transform_origin.y
            + details.transform_x_axis[1] * local.x
            + details.transform_y_axis[1] * local.y
        )
        assert math.isclose(world.x, expected_x, abs_tol=1e-7)
        assert math.isclose(world.y, expected_y, abs_tol=1e-7)

    invalid = prepare_spatial(
        SpatialPreparationInput(
            land,
            (RoadAttachment(99, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),),
        )
    )
    assert invalid.status is ServiceStatus.INVALID_INPUT
    assert invalid.error is not None
    assert invalid.error.code is ServiceErrorCode.INVALID_INPUT
    assert invalid.error.stage == "buildable_land"
    assert "core_code" in (invalid.error.details or {})

    small_land = Polygon(
        (Point(0, 0), Point(80, 0), Point(80, 80), Point(0, 80))
    )
    unavailable = prepare_spatial(
        SpatialPreparationInput(
            small_land,
            (RoadAttachment(0, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),),
        )
    )
    assert unavailable.status is ServiceStatus.UNSUCCESSFUL
    assert unavailable.error is not None
    assert unavailable.error.code is ServiceErrorCode.NO_BUILDABLE_SPACE
    assert unavailable.error.stage == "usable_land"
    print(
        "Spatial preparation caller check: "
        f"buildable_area={buildable.area:.0f} units², "
        f"usable={usable.width}x{usable.length} units, "
        f"origin={output.placement_origin}, "
        f"alignment={output.floor_width_alignment.value}, "
        f"duration={output.duration_seconds:.4f}s; failure checks=OK"
    )


if __name__ == "__main__":
    main()
