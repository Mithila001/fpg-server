export type RoutePoint = { x: number; y: number };

const DEFAULT_CLUSTER_DISTANCE = 5;
const DEFAULT_MAX_DEVIATION = 2;

const distance = (a: RoutePoint, b: RoutePoint) => Math.hypot(b.x - a.x, b.y - a.y);

function distanceToSegment(point: RoutePoint, start: RoutePoint, end: RoutePoint) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared)) : 0;
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

function distanceToPolyline(point: RoutePoint, points: readonly RoutePoint[]) {
  let closest = Infinity;
  for (let i = 1; i < points.length; i++) closest = Math.min(closest, distanceToSegment(point, points[i - 1], points[i]));
  return closest;
}

function isTurn(previous: RoutePoint, corner: RoutePoint, next: RoutePoint) {
  const a = { x: corner.x - previous.x, y: corner.y - previous.y };
  const b = { x: next.x - corner.x, y: next.y - corner.y };
  const product = distance(previous, corner) * distance(corner, next);
  return product > 1e-8 && Math.abs(a.x * b.y - a.y * b.x) / product > 0.12;
}

function clusterCurve(points: readonly RoutePoint[], start: number, end: number, maxDeviation: number, extentScale: number) {
  const before = points[start - 1], first = points[start], last = points[end], after = points[end + 1];
  const incomingLength = distance(before, first), outgoingLength = distance(last, after);
  if (incomingLength < 1e-6 || outgoingLength < 1e-6) return null;
  const lead = Math.min(incomingLength * 0.45, Math.max(0.35, maxDeviation)) * extentScale;
  const trail = Math.min(outgoingLength * 0.45, Math.max(0.35, maxDeviation)) * extentScale;
  const startPoint = { x: first.x - (first.x - before.x) * lead / incomingLength, y: first.y - (first.y - before.y) * lead / incomingLength };
  const endPoint = { x: last.x + (after.x - last.x) * trail / outgoingLength, y: last.y + (after.y - last.y) * trail / outgoingLength };
  const span = distance(startPoint, endPoint);
  if (span < 1e-6) return null;
  const control = Math.min(span / 3, Math.max(lead, trail, maxDeviation));
  const c1 = { x: startPoint.x + (first.x - before.x) * control / incomingLength, y: startPoint.y + (first.y - before.y) * control / incomingLength };
  const c2 = { x: endPoint.x - (after.x - last.x) * control / outgoingLength, y: endPoint.y - (after.y - last.y) * control / outgoingLength };
  const curve = Array.from({ length: 13 }, (_, index) => {
    const t = index / 12, u = 1 - t;
    return { x: u ** 3 * startPoint.x + 3 * u ** 2 * t * c1.x + 3 * u * t ** 2 * c2.x + t ** 3 * endPoint.x,
      y: u ** 3 * startPoint.y + 3 * u ** 2 * t * c1.y + 3 * u * t ** 2 * c2.y + t ** 3 * endPoint.y };
  });
  const original = points.slice(start - 1, end + 2);
  return curve.every(point => distanceToPolyline(point, original) <= maxDeviation + 1e-6) ? curve : null;
}

/** Smooth nearby multi-turn clusters with a clearance-checked local curve. */
export function normalizeTurnClusters(
  points: readonly RoutePoint[],
  isWalkable: (points: readonly RoutePoint[]) => boolean,
  options: { clusterDistance?: number; maxDeviation?: number } = {},
): RoutePoint[] {
  const clusterDistance = options.clusterDistance ?? DEFAULT_CLUSTER_DISTANCE;
  const maxDeviation = options.maxDeviation ?? DEFAULT_MAX_DEVIATION;
  let result = points.map(point => ({ ...point }));
  if (result.length < 4 || !Number.isFinite(clusterDistance) || clusterDistance <= 0 || !Number.isFinite(maxDeviation) || maxDeviation < 0) return result;

  for (let start = 1; start < result.length - 2; start++) {
      let length = 0;
      for (let end = start + 1; end < result.length - 1; end++) {
        length += distance(result[end - 1], result[end]);
        if (length > clusterDistance) break;
        if (end - start < 1) continue;
        let turns = 0;
        for (let index = start; index <= end; index++) if (isTurn(result[index - 1], result[index], result[index + 1])) turns++;
        if (turns < 2) continue;
        let candidate: RoutePoint[] | undefined;
        let insertedPoints = 0;
        for (const extentScale of [1, 0.5, 0.25]) {
          const curve = clusterCurve(result, start, end, maxDeviation, extentScale);
          if (!curve) continue;
          const attempt = [...result.slice(0, start), ...curve, ...result.slice(end + 1)];
          if (isWalkable(attempt)) { candidate = attempt; insertedPoints = curve.length; break; }
        }
        if (!candidate) continue;
        result = candidate;
        start += insertedPoints;
        break;
      }
  }
  return result;
}
