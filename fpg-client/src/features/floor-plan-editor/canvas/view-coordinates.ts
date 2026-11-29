import type { BuildableSpaceResult, FloorPlan, Point, Polygon } from "../../../types";
import type { PlanDimension } from "../types/workspace.types";

// Reflection is its own inverse. Keep domain state, requests, edge indices,
// measurements and room identities unchanged; transform only render inputs.
export const flipViewY = <T extends Point>(point: T): T => ({
  ...point, y: point.y === 0 ? 0 : -point.y,
});
export const toViewPolygon = (polygon: Polygon): Polygon => ({
  ...polygon, points: polygon.points.map(flipViewY),
});
export const toViewPlan = (plan: FloorPlan): FloorPlan => ({
  ...plan,
  boundary: toViewPolygon(plan.boundary),
  rooms: plan.rooms.map((room) => ({ ...room, boundary: toViewPolygon(room.boundary) })),
  openings: plan.openings.map((opening) => ({ ...opening, start: flipViewY(opening.start), end: flipViewY(opening.end) })),
});
export const toViewBuildable = (result: BuildableSpaceResult): BuildableSpaceResult => ({
  ...result,
  buildableLand: { ...result.buildableLand, boundary: toViewPolygon(result.buildableLand.boundary) },
  usableLand: { ...result.usableLand, boundary: toViewPolygon(result.usableLand.boundary) },
});
export const toViewDimension = (dimension: PlanDimension): PlanDimension => ({
  ...dimension,
  start: flipViewY(dimension.start),
  end: flipViewY(dimension.end),
  compactAnchor: dimension.compactAnchor ? flipViewY(dimension.compactAnchor) : undefined,
  // Reflection reverses the perpendicular normal's handedness.
  side: dimension.side === "left" ? "right" : dimension.side === "right" ? "left" : dimension.side,
});
