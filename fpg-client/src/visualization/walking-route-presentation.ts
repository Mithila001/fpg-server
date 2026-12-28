type Point = { x: number; y: number };

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

function segmentsCross(a: Point, b: Point, c: Point, d: Point) {
  const ab = subtract(b, a), cd = subtract(d, c), denominator = cross(ab, cd);
  if (Math.abs(denominator) < 1e-8) return false;
  const offset = subtract(c, a), t = cross(offset, cd) / denominator, u = cross(offset, ab) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function sharedRunLength(a: Point, b: Point, c: Point, d: Point) {
  const ab = subtract(b, a), cd = subtract(d, c), lengthA = distance(a, b), lengthB = distance(c, d);
  if (lengthA < 1e-6 || lengthB < 1e-6 || Math.abs(dot(ab, cd) / (lengthA * lengthB)) < 0.9) return 0;
  const lineOffsetC = Math.abs(cross(subtract(c, a), ab)) / lengthA;
  const lineOffsetD = Math.abs(cross(subtract(d, a), ab)) / lengthA;
  if (Math.max(lineOffsetC, lineOffsetD) > 1.5) return 0;
  const ux = ab.x / lengthA, uy = ab.y / lengthA;
  const cAlong = (c.x - a.x) * ux + (c.y - a.y) * uy, dAlong = (d.x - a.x) * ux + (d.y - a.y) * uy;
  return Math.max(0, Math.min(lengthA, Math.max(cAlong, dAlong)) - Math.max(0, Math.min(cAlong, dAlong)));
}

function routesConflict(a: readonly Point[], b: readonly Point[]) {
  let sharedLength = 0;
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) {
    const a0 = a[i - 1], a1 = a[i], b0 = b[j - 1], b1 = b[j];
    if (segmentsCross(a0, a1, b0, b1)) return true;
    sharedLength += sharedRunLength(a0, a1, b0, b1);
    if (sharedLength >= 5) return true;
  }
  return false;
}

/** Assign stable greedy elevation levels to routes sharing a run or crossing. */
export function assignRouteElevations(
  paths: readonly (readonly Point[])[],
  floorHeight: number,
  maxStackHeight = 10,
  preferredSpacing = 1,
): number[] {
  if (!paths.length) return [];
  const maxHeight = Math.max(0, Number.isFinite(maxStackHeight) ? maxStackHeight : 10);
  const spacing = Math.max(0, Number.isFinite(preferredSpacing) ? preferredSpacing : 1);
  const neighbors = paths.map(() => new Set<number>());
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    if (!routesConflict(paths[i], paths[j])) continue;
    neighbors[i].add(j); neighbors[j].add(i);
  }

  const colors: number[] = [];
  for (let route = 0; route < paths.length; route++) {
    const occupied = new Set([...neighbors[route]].filter(index => index < route).map(index => colors[index]));
    let level = 0;
    while (occupied.has(level)) level++;
    colors.push(level);
  }
  const maxLevel = Math.max(...colors);
  const boundedSpacing = maxLevel ? Math.min(spacing, maxHeight / maxLevel) : 0;
  return colors.map(level => floorHeight + level * boundedSpacing);
}

/** Sample a polyline at evenly spaced normalized arc-length positions. */
export function resampleRoute(points: readonly Point[], count: number): Point[] {
  const size = Math.max(0, Math.floor(count));
  if (!size || !points.length) return [];
  if (points.length === 1 || size === 1) return Array.from({ length: size }, () => ({ ...points[0] }));
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + distance(points[i - 1], points[i]));
  const total = cumulative[cumulative.length - 1];
  if (total < 1e-8) return Array.from({ length: size }, () => ({ ...points[0] }));
  let segment = 1;
  return Array.from({ length: size }, (_, index) => {
    const target = total * index / (size - 1);
    while (segment < cumulative.length - 1 && cumulative[segment] < target) segment++;
    const length = cumulative[segment] - cumulative[segment - 1];
    const t = length ? (target - cumulative[segment - 1]) / length : 0;
    return { x: points[segment - 1].x + (points[segment].x - points[segment - 1].x) * t,
      y: points[segment - 1].y + (points[segment].y - points[segment - 1].y) * t };
  });
}

/** Blend equally sampled paths; callers must provide routes with safe correspondence. */
export function interpolateRoute(a: readonly Point[], b: readonly Point[], t: number, count = Math.max(a.length, b.length, 2)): Point[] {
  if (!a.length) return resampleRoute(b, count);
  if (!b.length) return resampleRoute(a, count);
  const from = resampleRoute(a, count), to = resampleRoute(b, count), amount = Math.max(0, Math.min(1, t));
  return from.map((point, index) => ({ x: point.x + (to[index].x - point.x) * amount,
    y: point.y + (to[index].y - point.y) * amount }));
}
