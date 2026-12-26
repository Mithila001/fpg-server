"""Generation input extends Core preprocessing with optional floor placement."""

from dataclasses import dataclass

from fpg_core.domain import FloorWidthAlignment, Point
from fpg_core.floor_plan_preprocessing.contracts import (
    FloorLimits,
    PreprocessingRequest,
    RequestedRoom,
)


@dataclass(frozen=True, slots=True)
class FloorPlanGenerationInput:
    floor_limits: FloorLimits
    aspect_ratio: float | str
    rooms: tuple[RequestedRoom, ...]
    placement_origin: Point | None = None
    floor_width_alignment: FloorWidthAlignment | None = None

    def to_core_request(self) -> PreprocessingRequest:
        return PreprocessingRequest(self.floor_limits, self.aspect_ratio, self.rooms)


__all__ = ["FloorLimits", "FloorPlanGenerationInput", "RequestedRoom"]
