"""Focused caller-level verification for spatial preparation."""

from __future__ import annotations

import math
from dataclasses import replace
from unittest.mock import patch

from fpg_core.domain import BuildableSpaceErrorCode, Point, Polygon, RoadAttachment, RoadRole, RoadType
from fpg_core.usable_land.exceptions import UsableLandExecutionError

from app.services.contracts import ServiceErrorCode, ServiceStatus
from app.services.spatial.contracts import SpatialPreparationInput
from app.services.spatial.service import prepare_spatial
from app.configuration import load_spatial_configuration


def main() -> None:
    rotated = Polygon((Point(0, 0), Point(96, 128), Point(-160, 320), Point(-256, 192)))
    for edge in (0, 2):
        for minimum_width in (60, 190):
            config = load_spatial_configuration()
            constraints = replace(config.buildable_space.usable_land_constraints, minimum_width=minimum_width)
            config = replace(config, buildable_space=replace(config.buildable_space, usable_land_constraints=constraints))
            with patch("app.services.spatial.service.load_spatial_configuration", return_value=config):
                result = prepare_spatial(SpatialPreparationInput(rotated,
                    (RoadAttachment(edge, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),)))
            assert result.status is ServiceStatus.SUCCEEDED, result.error
            output = result.value
            transform = output.placement
            local = (Point(0, 0), Point(output.floor_width, 0),
                     Point(output.floor_width, output.floor_length), Point(0, output.floor_length))
            mapped = tuple(transform.to_world_point(point) for point in local)
            corners = output.usable.usable_land.boundary.points
            u, v = output.usable_details.transform_x_axis, output.usable_details.transform_y_axis
            positive = u[0] * v[1] - u[1] * v[0] > 0
            order = ((0, 1, 2, 3) if positive else (1, 0, 3, 2)) if minimum_width == 60 else (
                (1, 2, 3, 0) if positive else (0, 3, 2, 1))
            assert all(math.hypot(p.x-corners[i].x, p.y-corners[i].y) < 1e-6 for p, i in zip(mapped, order))
            assert math.isclose(math.hypot(*transform.x_axis), 1, abs_tol=1e-7)
            assert math.isclose(math.hypot(*transform.y_axis), 1, abs_tol=1e-7)
            assert transform.x_axis[0] * transform.y_axis[1] - transform.x_axis[1] * transform.y_axis[0] > 0
            assert (output.floor_width_alignment.value == "perpendicular_to_entry_road") == (minimum_width == 190)
            small = transform.to_world_point(Point(output.floor_width / 2, output.floor_length / 2))
            assert math.isclose(transform.to_local_point(small).x, output.floor_width / 2, abs_tol=1e-7)
            road_frame = output.usable_details
            dx, dy = small.x - road_frame.transform_origin.x, small.y - road_frame.transform_origin.y
            local_x = dx * u[0] + dy * u[1]
            local_y = dx * v[0] + dy * v[1]
            bounds = road_frame.selected_local_boundary.points
            assert min(p.x for p in bounds) <= local_x <= max(p.x for p in bounds)
            assert min(p.y for p in bounds) <= local_y <= max(p.y for p in bounds)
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
    assert output.placement.origin in usable.boundary.points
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
    with patch("app.services.spatial.service.find_usable_land", side_effect=UsableLandExecutionError(
        BuildableSpaceErrorCode.SEARCH_LIMIT_EXCEEDED, "limit",
        details={"estimated_sweep_lines": 101, "maximum_sweep_lines": 100},
    )):
        limited = prepare_spatial(request)
    assert limited.status is ServiceStatus.UNSUCCESSFUL
    assert limited.error.code is ServiceErrorCode.SPATIAL_SEARCH_LIMIT_EXCEEDED
    assert limited.error.details["core_details"]["estimated_sweep_lines"] == 101
    print(
        "Spatial preparation caller check: "
        f"buildable_area={buildable.area:.0f} units², "
        f"usable={usable.width}x{usable.length} units, "
        f"origin={output.placement.origin}, "
        f"alignment={output.floor_width_alignment.value}, "
        f"duration={output.duration_seconds:.4f}s; failure checks=OK"
    )


if __name__ == "__main__":
    main()
