"""Representative caller inputs shared by the Python verification entry points."""

from fpg_core.domain import Point, Polygon, RoadAttachment, RoadRole, RoadType, RoomType

from app.services.floor_plan.contracts import FloorLimits, FloorPlanGenerationInput, RequestedRoom
from app.services.spatial.contracts import SpatialPreparationInput, SpatialPreparationOutput


def representative_spatial_input() -> SpatialPreparationInput:
    boundary = Polygon(
        (
            Point(0, 0),
            Point(192, 256),
            Point(0, 400),
            Point(-192, 144),
        )
    )
    return SpatialPreparationInput(
        boundary,
        (RoadAttachment(0, RoadRole.MAIN_ENTRY, RoadType.MAIN_ROAD),),
    )


def representative_generation_input(
    spatial: SpatialPreparationOutput | None = None,
) -> FloorPlanGenerationInput:
    if spatial is None:
        floor_limits = FloorLimits(max_width=160, max_length=120)
        placement = None
    else:
        floor_limits = FloorLimits(
            max_width=spatial.floor_width,
            max_length=spatial.floor_length,
        )
        placement = spatial.placement

    rooms = tuple(
        RequestedRoom(room_type, id=room_id, requested_size="medium")
        for room_id, room_type in (
            ("bedroom-1", RoomType.BEDROOM),
            ("bathroom-1", RoomType.BATHROOM),
            ("living-room-1", RoomType.LIVING_ROOM),
            ("kitchen-1", RoomType.KITCHEN),
        )
    )
    return FloorPlanGenerationInput(
        floor_limits,
        "4:3",
        rooms,
        placement,
    )
