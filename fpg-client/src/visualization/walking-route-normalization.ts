export type RoutePoint = { x: number; y: number };

const DEFAULT_CLUSTER_DISTANCE = 5;
const DEFAULT_MAX_DEVIATION = 2;
const MIN_DIRECTION_DOT = Math.cos(Math.PI / 8);

const distance = (a: RoutePoint, b: RoutePoint) => Math.hypot(b.x - a.x, b.y - a.y);

function distanceToSegment(point: RoutePoint, start: RoutePoint, end: RoutePoint) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared)) : 0;
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

function alignedWithChord(a: RoutePoint, b: RoutePoint, start: RoutePoint, end: RoutePoint) {
  const ax = b.x - a.x, ay = b.y - a.y;
  const cx = end.x - start.x, cy = end.y - start.y;
  const product = Math.hypot(ax, ay) * Math.hypot(cx, cy);
  return product > 1e-8 && (ax * cx + ay * cy) / product >= MIN_DIRECTION_DOT;
}

/** Remove short, low-deviation multi-turn wiggles when the replacement remains walkable. */
export function normalizeTurnClusters(
  points: readonly RoutePoint[],
  isWalkable: (points: readonly RoutePoint[]) => boolean,
  options: { clusterDistance?: number; maxDeviation?: number } = {},
): RoutePoint[] {
  const clusterDistance = options.clusterDistance ?? DEFAULT_CLUSTER_DISTANCE;
  const maxDeviation = options.maxDeviation ?? DEFAULT_MAX_DEVIATION;
  let result = points.map(point => ({ ...point }));
  if (result.length < 4 || !Number.isFinite(clusterDistance) || clusterDistance <= 0 || !Number.isFinite(maxDeviation) || maxDeviation < 0) return result;

  let changed = true;
  while (changed) {
    changed = false;
    for (let start = 1; start < result.length - 3 && !changed; start++) {
      let length = 0;
      for (let end = start + 1; end < result.length - 1; end++) {
        length += distance(result[end - 1], result[end]);
        if (length > clusterDistance) break;
        if (end - start < 3) continue;

        const first = result[start], last = result[end];
        if (distance(first, last) < 1e-6) continue;
        if (!alignedWithChord(result[start - 1], first, first, last) || !alignedWithChord(last, result[end + 1], first, last)) continue;
        if (result.slice(start + 1, end).some(point => distanceToSegment(point, first, last) > maxDeviation)) continue;

        const candidate = [...result.slice(0, start + 1), last, ...result.slice(end + 1)];
        if (!isWalkable(candidate)) continue;
        result = candidate;
        changed = true;
        break;
      }
    }
  }
  return result;
}
