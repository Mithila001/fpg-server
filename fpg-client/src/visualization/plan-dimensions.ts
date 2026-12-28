import type { FloorPlan, Point } from "./floor-plan";

const COORDINATE_TOLERANCE = 0.0001;
const MIN_DETAIL_LENGTH = 5;
const MAX_DETAILS_PER_AXIS = 5;

export interface PlanDimension {
  id: string;
  category: "overall" | "exterior" | "room";
  start: Point;
  end: Point;
  axis: "x" | "y";
  length: number;
  references: [Point, Point];
  priority: number;
  roomId?: string;
}

const near = (a: number, b: number) => Math.abs(a - b) <= COORDINATE_TOLERANCE;
const samePoint = (a: Point, b: Point) => near(a.x, b.x) && near(a.y, b.y);

function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

/** Return a cleaned copy while preserving every non-collinear footprint corner. */
export function normalizeBoundary(boundary: readonly Point[]): Point[] {
  const points: Point[] = [];
  for (const point of boundary) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    if (!points.length || !samePoint(points[points.length - 1], point)) points.push({ x: point.x, y: point.y });
  }
  while (points.length > 1 && samePoint(points[0], points[points.length - 1])) points.pop();

  let changed = true;
  while (changed && points.length >= 3) {
    changed = false;
    for (let i = 0; i < points.length; i++) {
      const previous = points[(i + points.length - 1) % points.length];
      const current = points[i];
      const next = points[(i + 1) % points.length];
      const ab = Math.hypot(current.x - previous.x, current.y - previous.y);
      const bc = Math.hypot(next.x - current.x, next.y - current.y);
      const ac = Math.hypot(next.x - previous.x, next.y - previous.y);
      if (ab <= COORDINATE_TOLERANCE || bc <= COORDINATE_TOLERANCE ||
          (Math.abs(cross(previous, current, next)) <= COORDINATE_TOLERANCE * Math.max(1, ab + bc) &&
           near(ab + bc, ac))) {
        points.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return points;
}

function dimension(id: string, category: PlanDimension["category"], axis: PlanDimension["axis"], start: Point, end: Point, references: [Point, Point], priority: number): PlanDimension {
  return { id, category, start, end, axis, length: axis === "x" ? Math.abs(end.x - start.x) : Math.abs(end.y - start.y), references, priority };
}

function roundedKey(axis: "x" | "y", a: Point, b: Point) {
  const coordinate = axis === "x" ? "y" : "x";
  const along = axis === "x" ? "x" : "y";
  const first = a[along] <= b[along] ? a : b;
  const second = first === a ? b : a;
  const snap = (value: number) => Math.round(value / COORDINATE_TOLERANCE);
  return `${axis}:${snap(first[coordinate])}:${snap(first[along])}:${snap(second[along])}`;
}

function almostOverall(length: number, extent: number) {
  return extent > 0 && extent - length <= Math.max(MIN_DETAIL_LENGTH, extent * .1);
}

function exteriorDimensions(boundary: Point[], minX: number, maxX: number, minY: number, maxY: number): PlanDimension[] {
  const xCoordinates = new Set(boundary.map(point => Math.round(point.x / COORDINATE_TOLERANCE)));
  const yCoordinates = new Set(boundary.map(point => Math.round(point.y / COORDINATE_TOLERANCE)));
  if (xCoordinates.size === 2 && yCoordinates.size === 2) return [];

  const candidates = new Map<string, PlanDimension>();
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i], b = boundary[(i + 1) % boundary.length];
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    if (dx <= COORDINATE_TOLERANCE && dy <= COORDINATE_TOLERANCE) continue;
    if (dx > COORDINATE_TOLERANCE && dy > COORDINATE_TOLERANCE) continue;
    const axis = dy <= COORDINATE_TOLERANCE ? "x" : "y";
    const length = axis === "x" ? dx : dy;
    if (length < MIN_DETAIL_LENGTH) continue;
    const axisExtent = axis === "x" ? maxX - minX : maxY - minY;
    if (almostOverall(length, axisExtent)) continue;
    const key = roundedKey(axis, a, b);
    const low = axis === "x" ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
    const high = axis === "x" ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
    const side = axis === "x" ? a.y : a.x;
    const onOuterExtent = near(side, axis === "x" ? minY : minX) || near(side, axis === "x" ? maxY : maxX);
    const priority = Math.round(length * 100) + (onOuterExtent ? 100000 : 0);
    const start = axis === "x" ? { x: low, y: side } : { x: side, y: low };
    const end = axis === "x" ? { x: high, y: side } : { x: side, y: high };
    candidates.set(key, dimension(`exterior-${key}`, "exterior", axis, start, end, [{ ...a }, { ...b }], priority));
  }

  const selected: PlanDimension[] = [];
  for (const axis of ["x", "y"] as const) {
    const intervals: PlanDimension[] = [];
    for (const item of [...candidates.values()]
      .filter(item => item.axis === axis)
      .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))) {
      const low = axis === "x" ? item.start.x : item.start.y;
      const high = axis === "x" ? item.end.x : item.end.y;
      if (intervals.some(existing => {
        const otherLow = axis === "x" ? existing.start.x : existing.start.y;
        const otherHigh = axis === "x" ? existing.end.x : existing.end.y;
        return near(low, otherLow) && near(high, otherHigh);
      })) continue;
      intervals.push(item);
      if (intervals.length === MAX_DETAILS_PER_AXIS) break;
    }
    selected.push(...intervals);
  }
  return selected;
}

/** Calculate axis aligned overall and supported exterior dimensions from the plan footprint. */
export function calculatePlanDimensions(plan: Pick<FloorPlan, "boundary">): PlanDimension[] {
  const boundary = normalizeBoundary(plan.boundary);
  if (boundary.length < 3) return [];
  const xs = boundary.map(point => point.x), ys = boundary.map(point => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const left = boundary.filter(point => near(point.x, minX)).sort((a, b) => a.y - b.y)[0];
  const right = boundary.filter(point => near(point.x, maxX)).sort((a, b) => a.y - b.y)[0];
  const front = boundary.filter(point => near(point.y, minY)).sort((a, b) => a.x - b.x)[0];
  const back = boundary.filter(point => near(point.y, maxY)).sort((a, b) => a.x - b.x)[0];
  const overall = [
    dimension("overall-x", "overall", "x", { x: minX, y: 0 }, { x: maxX, y: 0 }, [{ ...left }, { ...right }], 1000),
    dimension("overall-y", "overall", "y", { x: 0, y: minY }, { x: 0, y: maxY }, [{ ...front }, { ...back }], 1000),
  ];
  return [...overall, ...exteriorDimensions(boundary, minX, maxX, minY, maxY)];
}

export interface RoomDimensionData {
  roomId: string;
  shape: "rectangular" | "orthogonal" | "non-orthogonal";
  area: number;
  measurements: PlanDimension[];
}

function polygonArea(points: readonly Point[]) {
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twiceArea += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twiceArea) / 2;
}

function orientation(a: Point, b: Point, c: Point) {
  const value = cross(a, b, c);
  return Math.abs(value) <= COORDINATE_TOLERANCE ? 0 : value > 0 ? 1 : -1;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  const abC = orientation(a, b, c), abD = orientation(a, b, d);
  const cdA = orientation(c, d, a), cdB = orientation(c, d, b);
  if (abC !== abD && cdA !== cdB) return true;
  const on = (p: Point, q: Point, r: Point) => orientation(p, q, r) === 0 &&
    r.x >= Math.min(p.x, q.x) - COORDINATE_TOLERANCE && r.x <= Math.max(p.x, q.x) + COORDINATE_TOLERANCE &&
    r.y >= Math.min(p.y, q.y) - COORDINATE_TOLERANCE && r.y <= Math.max(p.y, q.y) + COORDINATE_TOLERANCE;
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}

function simplePolygon(points: Point[]) {
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    for (let j = i + 1; j < points.length; j++) {
      if (j === i || j === (i + 1) % points.length || (j + 1) % points.length === i) continue;
      if (segmentsIntersect(a, b, points[j], points[(j + 1) % points.length])) return false;
    }
  }
  return true;
}

function scanlineIntervals(points: Point[], axis: "x" | "y") {
  const coordinate = axis === "x" ? "y" : "x";
  const along = axis;
  const levels = [...new Set(points.map(point => Math.round(point[coordinate] / COORDINATE_TOLERANCE)))].map(value => value * COORDINATE_TOLERANCE).sort((a, b) => a - b);
  const candidates: PlanDimension[] = [];
  for (let i = 0; i < levels.length - 1; i++) {
    const crossAt = (levels[i] + levels[i + 1]) / 2;
    const intersections: number[] = [];
    for (let j = 0; j < points.length; j++) {
      const a = points[j], b = points[(j + 1) % points.length];
      if ((a[coordinate] > crossAt) === (b[coordinate] > crossAt)) continue;
      const ratio = (crossAt - a[coordinate]) / (b[coordinate] - a[coordinate]);
      intersections.push(a[along] + (b[along] - a[along]) * ratio);
    }
    intersections.sort((a, b) => a - b);
    for (let j = 0; j + 1 < intersections.length; j += 2) {
      const low = intersections[j], high = intersections[j + 1];
      if (high - low <= COORDINATE_TOLERANCE) continue;
      const start = axis === "x" ? { x: low, y: crossAt } : { x: crossAt, y: low };
      const end = axis === "x" ? { x: high, y: crossAt } : { x: crossAt, y: high };
      candidates.push(dimension("", "room", axis, start, end, [{ ...start }, { ...end }], Math.round((high - low) * 100)));
    }
  }
  return candidates;
}

function selectRoomSpans(candidates: PlanDimension[], limit: number, roomId: string) {
  const byAxis: PlanDimension[] = [];
  for (const axis of ["x", "y"] as const) {
    const items = candidates.filter(item => item.axis === axis)
      .sort((a, b) => b.length - a.length || a.start.y - b.start.y || a.start.x - b.start.x);
    const selected: PlanDimension[] = [];
    for (const item of items) {
      if (selected.some(existing => Math.abs(existing.length - item.length) <= COORDINATE_TOLERANCE &&
        Math.abs(existing.start.x - item.start.x) <= COORDINATE_TOLERANCE &&
        Math.abs(existing.start.y - item.start.y) <= COORDINATE_TOLERANCE &&
        Math.abs(existing.end.x - item.end.x) <= COORDINATE_TOLERANCE &&
        Math.abs(existing.end.y - item.end.y) <= COORDINATE_TOLERANCE)) continue;
      selected.push({ ...item, id: `room-${roomId}-${axis}-${selected.length + 1}`, roomId });
      if (selected.length >= limit) break;
    }
    byAxis.push(...selected);
  }
  return byAxis;
}

/** Calculate nominal, contained axis spans from the room polygon; no wall offset is inferred. */
export function calculateRoomDimensions(room: { id: string; room_type: string; boundary: readonly Point[] }): RoomDimensionData | null {
  const points = normalizeBoundary(room.boundary);
  if (points.length < 3 || !simplePolygon(points)) return null;
  const area = polygonArea(points);
  if (!Number.isFinite(area) || area <= COORDINATE_TOLERANCE) return null;
  const orthogonal = points.every((point, index) => {
    const next = points[(index + 1) % points.length];
    return near(point.x, next.x) || near(point.y, next.y);
  });
  const xs = [...new Set(points.map(point => Math.round(point.x / COORDINATE_TOLERANCE)))];
  const ys = [...new Set(points.map(point => Math.round(point.y / COORDINATE_TOLERANCE)))];
  const rectangular = orthogonal && xs.length === 2 && ys.length === 2;
  const shape: RoomDimensionData["shape"] = rectangular ? "rectangular" : orthogonal ? "orthogonal" : "non-orthogonal";
  if (rectangular) {
    const minX = Math.min(...points.map(point => point.x)), maxX = Math.max(...points.map(point => point.x));
    const minY = Math.min(...points.map(point => point.y)), maxY = Math.max(...points.map(point => point.y));
    const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
    const startX = { x: minX, y: centerY }, endX = { x: maxX, y: centerY };
    const startY = { x: centerX, y: minY }, endY = { x: centerX, y: maxY };
    return { roomId: room.id, shape, area, measurements: [
      { ...dimension(`room-${room.id}-x`, "room", "x", startX, endX, [startX, endX], 1000), roomId: room.id },
      { ...dimension(`room-${room.id}-y`, "room", "y", startY, endY, [startY, endY], 1000), roomId: room.id },
    ] };
  }
  const hallway = room.room_type.toLowerCase().includes("hallway");
  const limit = hallway ? 2 : 3;
  const candidates = [...scanlineIntervals(points, "x"), ...scanlineIntervals(points, "y")];
  return { roomId: room.id, shape, area, measurements: selectRoomSpans(candidates, limit, room.id) };
}
