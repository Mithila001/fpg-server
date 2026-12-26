from dataclasses import dataclass

from fpg_core.domain import (
    BuildableSpaceRequestData,
    FloorWidthAlignment,
    Polygon,
    RoadAttachment,
)
from fpg_core.buildable_land.contracts import BuildableLandDetails, BuildableLandResult
from fpg_core.usable_land.contracts import UsableLandDetails, UsableLandResult
from fpg_core.usable_land.transform import RoadAlignedTransform


@dataclass(frozen=True, slots=True)
class SpatialPreparationInput:
    """Land boundary and road attachments to its indexed boundary edges.

    Core derives each road segment and its orientation from the attached edge
    in the canonical polygon; no second coordinate model is introduced here.
    """

    land_boundary: Polygon
    roads: tuple[RoadAttachment, ...]

    def to_core_request(self) -> BuildableSpaceRequestData:
        return BuildableSpaceRequestData(self.land_boundary, self.roads)


@dataclass(frozen=True, slots=True)
class SpatialPreparationOutput:
    """Core calculation results and the transform needed to place a floor."""

    buildable: BuildableLandResult
    buildable_details: BuildableLandDetails
    usable: UsableLandResult
    usable_details: UsableLandDetails
    project_units_per_meter: int
    duration_seconds: float

    @property
    def placement(self) -> RoadAlignedTransform:
        usable = self.usable.usable_land
        if usable is None:
            raise ValueError("successful spatial output must include usable land")
        u = self.usable_details.transform_x_axis
        v = self.usable_details.transform_y_axis
        positive = u[0] * v[1] - u[1] * v[0] > 0
        p0, p1 = usable.boundary.points[:2]
        minus_u = (-u[0], -u[1])
        if usable.floor_width_alignment is FloorWidthAlignment.PARALLEL_TO_ENTRY_ROAD:
            return RoadAlignedTransform(p0, u, v) if positive else RoadAlignedTransform(p1, minus_u, v)
        return RoadAlignedTransform(p1, v, minus_u) if positive else RoadAlignedTransform(p0, v, u)

    @property
    def floor_width(self) -> int:
        usable = self.usable.usable_land
        if usable is None:
            raise ValueError("successful spatial output must include usable land")
        return usable.width

    @property
    def floor_length(self) -> int:
        usable = self.usable.usable_land
        if usable is None:
            raise ValueError("successful spatial output must include usable land")
        return usable.length

    @property
    def floor_width_alignment(self) -> FloorWidthAlignment:
        usable = self.usable.usable_land
        if usable is None:
            raise ValueError("successful spatial output must include usable land")
        return usable.floor_width_alignment
