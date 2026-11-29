import type { BuildableSpaceResult, FloorLimits, FloorPlan, Point, UsableLand } from "../../../types";
import type { PlanDimension } from "../types/workspace.types";

const unit = (a: Point, b: Point): Point => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return length > 1e-8 ? { x: (b.x - a.x) / length, y: (b.y - a.y) / length } : { x: 0, y: 0 };
};
export type ProjectPoint = <T extends Point>(point: T) => T;
const identity: ProjectPoint = (point) => point;

// Inputs already use the inverted-Y display convention. Core emits usable
// corners in road-aligned order (left-bottom, right-bottom, right-top, left-top).
// Keep lengths unchanged, orient the axes according to Core's width assignment,
// and center the requested envelope. This is illustrative placement, not a
// validated site-placement or entrance-alignment result.
export const createSitePlacement = (usable: UsableLand | undefined, limits: FloorLimits | undefined): {
  project: ProjectPoint; frontAngle: number; center: Point;
} => {
  const fallback = { project: identity, frontAngle: 0, center: { x: 0, y: 0 } };
  if (!usable || !limits || usable.boundary.points.length !== 4) return fallback;
  const [a, b, c, d] = usable.boundary.points;
  const alongRoad = unit(a, b);
  const inward = unit(a, d);
  const parallel = usable.floorWidthAlignment === "parallel_to_entry_road";
  let x = parallel ? alongRoad : inward;
  const y = parallel ? inward : alongRoad;
  const determinant = x.x * y.y - x.y * y.x;
  if (Math.abs(determinant) < 0.99) return fallback;
  // The local screen uses negative Y for increasing model Y. Preserve
  // handedness (no mirrored floor plans), including clockwise site rectangles.
  if (determinant > 0) x = { x: -x.x, y: -x.y };
  const origin = {
    x: (a.x + c.x - x.x * limits.maxWidth - y.x * limits.maxLength) / 2,
    y: (a.y + c.y - x.y * limits.maxWidth - y.y * limits.maxLength) / 2,
  };
  return {
    project: (point) => ({ ...point, x: origin.x + x.x * point.x - y.x * point.y, y: origin.y + x.y * point.x - y.y * point.y }),
    frontAngle: Math.atan2(x.y, x.x) * 180 / Math.PI,
    center: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 },
  };
};

// Rigid rotation about the actual usable rectangle center. Keeping the
// center fixed makes the site-to-plan camera transition continuous.
export const rotateAround = (center: Point, degrees: number): ProjectPoint => {
  if (degrees === 0) return identity;
  const radians = degrees * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return (point) => {
    const x = point.x - center.x;
    const y = point.y - center.y;
    return { ...point, x: center.x + cos * x - sin * y, y: center.y + sin * x + cos * y };
  };
};

export const placeViewBuildable = (result: BuildableSpaceResult, project: ProjectPoint): BuildableSpaceResult => ({
  ...result,
  buildableLand: { ...result.buildableLand, boundary: { points: result.buildableLand.boundary.points.map(project) } },
  usableLand: { ...result.usableLand, boundary: { points: result.usableLand.boundary.points.map(project) } },
});

export const placeViewPlan = (plan: FloorPlan, project: ProjectPoint): FloorPlan => ({
  ...plan,
  boundary: { ...plan.boundary, points: plan.boundary.points.map(project) },
  rooms: plan.rooms.map((room) => ({ ...room, boundary: { ...room.boundary, points: room.boundary.points.map(project) } })),
  openings: plan.openings.map((opening) => ({ ...opening, start: project(opening.start), end: project(opening.end) })),
});
export const placeViewDimension = (dimension: PlanDimension, project: ProjectPoint): PlanDimension => ({
  ...dimension, start: project(dimension.start), end: project(dimension.end),
  compactAnchor: dimension.compactAnchor ? project(dimension.compactAnchor) : undefined,
});
