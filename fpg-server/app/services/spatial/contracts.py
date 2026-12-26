from dataclasses import dataclass

from fpg_core.domain import BuildableSpaceRequestData, Polygon, RoadAttachment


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
