import type { TrafficVisualization } from "../generation/analytics-types";
import type { FloorPlan, Point } from "./floor-plan";
import { trimRouteEndpoints } from "./walking-routes.ts";

type Heatmap = NonNullable<TrafficVisualization["heatmap"]>;
// ponytail: 8×8 subcell samples approximate equal per-route footprint area; exact fractions need Core per-route cell contributions or a client geometry kernel.
const CELL_SAMPLES = 8;

function pointInRoom(point: Point, room: FloorPlan["rooms"][number]) {
  let inside = false;
  const points = room.boundary;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    const a = points[index], b = points[previous];
    const cross = (point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x);
    if (Math.abs(cross) < 1e-8 && point.x >= Math.min(a.x, b.x) - 1e-8 && point.x <= Math.max(a.x, b.x) + 1e-8 &&
        point.y >= Math.min(a.y, b.y) - 1e-8 && point.y <= Math.max(a.y, b.y) + 1e-8) return true;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToPathSquared(point: Point, path: readonly Point[]) {
  let closest = Infinity;
  for (let index = 1; index < path.length; index++) {
    const start = path[index - 1], end = path[index];
    const dx = end.x - start.x, dy = end.y - start.y, length2 = dx * dx + dy * dy;
    const t = length2 ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length2)) : 0;
    const x = point.x - start.x - t * dx, y = point.y - start.y - t * dy;
    closest = Math.min(closest, x * x + y * y);
  }
  return closest;
}

function routeCoverageSamples(path: readonly Point[], cell: readonly [number, number, number], clearance: number, rooms: FloorPlan["rooms"]) {
  const [x, y, size] = cell;
  let covered = 0;
  for (let row = 0; row < CELL_SAMPLES; row++) for (let column = 0; column < CELL_SAMPLES; column++) {
    const point = { x: x + (column + 0.5) * size / CELL_SAMPLES, y: y + (row + 0.5) * size / CELL_SAMPLES };
    if (rooms.some(room => pointInRoom(point, room)) && distanceToPathSquared(point, path) <= clearance * clearance) covered++;
  }
  return covered;
}

/** Estimate endpoint-trimmed presentation coverage while retaining Core's cell totals. */
export function preparePresentationHeatmap(traffic: TrafficVisualization, plan: FloorPlan): Heatmap | null {
  const heatmap = traffic.heatmap;
  const clearance = traffic.clearance;
  if (!heatmap || !Number.isFinite(heatmap.cell_size) || heatmap.cell_size <= 0 || !Array.isArray(heatmap.cells) ||
      !Number.isFinite(clearance) || clearance! <= 0 || !plan.rooms.length) return heatmap;

  const originalCoverage = new Float64Array(heatmap.cells.length);
  const retainedCoverage = new Float64Array(heatmap.cells.length);
  let reconstructableRoutes = 0;
  for (const rule of traffic.rules) for (const route of rule.routes) {
    if (route.distance === null || !Array.isArray(route.points) || route.points.length < 2 ||
        route.points.some(point => !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite))) continue;
    const original = route.points.map(([x, y]) => ({ x, y }));
    const retained = trimRouteEndpoints(original, route, plan);
    const xs = original.map(point => point.x), ys = original.map(point => point.y);
    const minX = Math.min(...xs) - clearance!, maxX = Math.max(...xs) + clearance!;
    const minY = Math.min(...ys) - clearance!, maxY = Math.max(...ys) + clearance!;
    let contributed = false;
    for (let index = 0; index < heatmap.cells.length; index++) {
      const cell = heatmap.cells[index];
      if (!Array.isArray(cell) || cell.length !== 3 || !cell.every(Number.isFinite) || cell[2] < 0) continue;
      const [x, y, value] = cell;
      if (x + heatmap.cell_size < minX || x > maxX || y + heatmap.cell_size < minY || y > maxY) continue;
      const before = routeCoverageSamples(original, [x, y, heatmap.cell_size], clearance!, plan.rooms);
      if (!before) continue;
      const after = routeCoverageSamples(retained, [x, y, heatmap.cell_size], clearance!, plan.rooms);
      originalCoverage[index] += before;
      retainedCoverage[index] += Math.min(before, after);
      contributed ||= value > 0;
    }
    if (contributed) reconstructableRoutes++;
  }
  if (!reconstructableRoutes) return heatmap;

  let changed = false;
  const cells = heatmap.cells.map((cell, index) => {
    const original = originalCoverage[index], retained = retainedCoverage[index];
    if (!original || retained >= original) return cell;
    const value = cell[2] * retained / original;
    if (value === cell[2]) return cell;
    changed = true;
    return [cell[0], cell[1], value] as [number, number, number];
  });
  return changed ? { ...heatmap, cells } : heatmap;
}
