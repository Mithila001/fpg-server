import * as THREE from "three";
import type { TrafficRoute } from "../generation/analytics-types";
import type { CanvasAppearance } from "./colors";
import type { FloorPlan, Point } from "./floor-plan";
import { openingsOnWall } from "./wall-openings.ts";
import { normalizeTurnClusters } from "./walking-route-normalization.ts";
import { assignRouteElevations, interpolateRoute, resampleRoute } from "./walking-route-presentation.ts";
import { bidirectionalRouteDistance, createRouteMarker } from "./walking-route-marker.ts";

const ROUTE_CONFIG = {
  width: 0.4,
  highlightWidth: 0.8,
  inactiveOpacity: 0.27,
  hoverTolerance: 13,
  laneSpacing: 0.8,
  maxLaneOffset: 1.2,
  maxStackHeight: 10,
  verticalSpacing: 1,
  markerHeight: 0.08,
  animationSpeed: 5.2,
  markerRadiusMultiplier: 1.1,
  exteriorWallThickness: 1.8,
  interiorWallThickness: 1.05,
  cornerRadius: 2.25,
  cornerSegmentFraction: 0.25,
  straightCrossTolerance: 0.12,
  cornerSteps: 5,
  floorHeight: 0.16,
  trimRoomFraction: 0.2,
  trimMaxUnits: 6,
  trimRouteFraction: 0.2,
  routeShadeSteps: [-0.035, 0, 0.035],
  palette: {
    light: ["#2563EB", "#059669", "#EA580C", "#9333EA", "#DB2777", "#0891B2", "#CA8A04", "#DC2626"],
    dark: ["#60A5FA", "#34D399", "#FB923C", "#C084FC", "#F472B6", "#22D3EE", "#FACC15", "#F87171"],
  },
} as const;

type ScreenPointer = { x: number; y: number } | null;
type RenderedRoute = {
  group: THREE.Group;
  points: Point[];
  lanePoints: Point[];
  centerPoints: Point[];
  morphSafe: boolean;
  elevation: number;
  baseMesh: THREE.Mesh;
  highlightMesh: THREE.Mesh;
  alternateBase: THREE.Mesh | null;
  alternateHighlight: THREE.Mesh | null;
  base: THREE.MeshBasicMaterial;
  highlight: THREE.MeshBasicMaterial;
  marker: THREE.Group;
  markerMaterial: THREE.MeshBasicMaterial;
  markerOutlineMaterial: THREE.MeshBasicMaterial;
  phaseDistance: number;
  paletteIndex: number;
  length: number;
  cumulative: number[];
  color: string;
  sourceId: string;
  shadeVariant: number;
};

const segmentLength = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const distanceToSegment = (point: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2)) : 0;
  return { distance: Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy), t };
};
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const visibleInTree = (object: THREE.Object3D) => {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) if (!current.visible) return false;
  return true;
};

function inside(point: Point, polygon: readonly Point[]) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function segmentIntersection(a: Point, b: Point, c: Point, d: Point) {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-8) return null;
  const qx = c.x - a.x, qy = c.y - a.y;
  const t = (qx * sy - qy * sx) / denominator, u = (qx * ry - qy * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

const polygonEdges = (polygon: Point[]) => polygon.map((a, index) => [a, polygon[(index + 1) % polygon.length]] as const)
  .filter(([a, b]) => segmentLength(a, b) > 1e-8);

function routeClearance(plan: FloorPlan) {
  const radius = Math.max(ROUTE_CONFIG.highlightWidth / 2, ROUTE_CONFIG.width / 2, ROUTE_CONFIG.width * ROUTE_CONFIG.markerRadiusMultiplier);
  const rooms = plan.rooms.filter(room => room.boundary.length >= 3).map(room => room.boundary);
  const solids: Point[][] = [];
  const passages = plan.openings.filter(opening => opening.opening_type === "door");
  const roomTypes = new Map(plan.rooms.map(room => [room.id, room.room_type]));
  for (const wall of plan.walls) {
    const length = segmentLength(wall.start, wall.end);
    if (length < 0.001) continue;
    const types = wall.room_ids.map(id => roomTypes.get(id));
    const exterior = wall.kind === "exterior" || !!wall.exterior_side || (types.includes("veranda") && types.some(type => type !== "veranda"));
    const half = (exterior ? ROUTE_CONFIG.exteriorWallThickness : ROUTE_CONFIG.interiorWallThickness) / 2;
    const rectangle = (start: number, end: number, across: number) => {
      const dx = (wall.end.x - wall.start.x) / length, dy = (wall.end.y - wall.start.y) / length;
      return [[start, -across], [end, -across], [end, across], [start, across]]
        .map(([along, offset]) => ({ x: wall.start.x + along * dx - offset * dy, y: wall.start.y + along * dy + offset * dx }));
    };
    let cursor = 0;
    for (const { start, end } of openingsOnWall(wall, passages)) {
      if (start - cursor >= 0.001) solids.push(rectangle(cursor - radius, start + radius, half + radius));
      rooms.push(rectangle(start, end, half));
      cursor = Math.max(cursor, end);
    }
    if (length - cursor >= 0.001) solids.push(rectangle(cursor - radius, length + radius, half + radius));
  }

  const inRooms = (point: Point) => rooms.some(room => inside(point, room));
  const edges = rooms.flatMap(polygonEdges);
  // ponytail: split edges pairwise to find the room union boundary; use a spatial index for larger plans.
  const boundary = edges.flatMap(([a, b]) => {
    const cuts = new Set([0, 1]);
    for (const [c, d] of edges) {
      const intersection = segmentIntersection(a, b, c, d);
      if (intersection) cuts.add(intersection.t);
      for (const point of [c, d]) {
        const { distance, t } = distanceToSegment(point, a, b);
        if (distance < 1e-8) cuts.add(t);
      }
    }
    const sorted = [...cuts].sort((x, y) => x - y);
    const length = segmentLength(a, b);
    const dx = (b.x - a.x) / length * 1e-6, dy = (b.y - a.y) / length * 1e-6;
    return sorted.slice(1).flatMap((t, i) => {
      if ((t - sorted[i]) * length < 1e-8) return [];
      const { x, y } = mix(a, b, (t + sorted[i]) / 2);
      return inRooms({ x: x - dy, y: y + dx }) !== inRooms({ x: x + dy, y: y - dx })
        ? [[mix(a, b, sorted[i]), mix(a, b, t)] as const] : [];
    });
  });
  const walls = solids.map(polygon => ({ polygon, edges: polygonEdges(polygon) }));
  return (points: readonly Point[]) => {
    if (points.length < 2 || points.some(point => !inRooms(point))) return false;
    return points.slice(1).every((b, i) => {
      const a = points[i];
      return !walls.some(wall => inside(a, wall.polygon) || inside(b, wall.polygon) ||
        wall.edges.some(([c, d]) => segmentIntersection(a, b, c, d))) &&
        !boundary.some(([c, d]) => segmentIntersection(a, b, c, d) ||
          Math.min(distanceToSegment(a, c, d).distance, distanceToSegment(b, c, d).distance,
            distanceToSegment(c, a, b).distance, distanceToSegment(d, a, b).distance) < radius);
    });
  };
}

const routeIsWalkable = (points: readonly Point[], plan: FloorPlan) => routeClearance(plan)(points);

function smooth(points: readonly Point[], isWalkable: ReturnType<typeof routeClearance>, transitions: ReadonlySet<Point> = new Set()) {
  if (points.length < 3) return points.map(point => ({ ...point }));
  const result: Point[] = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i++) {
    const previous = points[i - 1], corner = points[i], next = points[i + 1];
    const before = segmentLength(previous, corner), after = segmentLength(corner, next);
    if (before < 0.01 || after < 0.01 || transitions.has(corner)) { result.push(corner); continue; }
    const incoming = subtract(corner, previous), outgoing = subtract(next, corner);
    const turn = Math.atan2(cross(incoming, outgoing), incoming.x * outgoing.x + incoming.y * outgoing.y);
    if (Math.abs(Math.sin(turn)) < ROUTE_CONFIG.straightCrossTolerance) {
      result.push({ ...corner }); continue;
    }
    const tangent = Math.tan(Math.abs(turn) / 2);
    const maxTrim = Math.min(ROUTE_CONFIG.cornerRadius * tangent, ROUTE_CONFIG.cornerRadius,
      before * ROUTE_CONFIG.cornerSegmentFraction, after * ROUTE_CONFIG.cornerSegmentFraction);
    let fillet: Point[] | undefined;
    for (let trim = maxTrim; trim >= 0.05; trim /= 2) {
      const start = mix(corner, previous, trim / before), end = mix(corner, next, trim / after);
      const radius = trim / tangent;
      const angle = Math.atan2(incoming.y, incoming.x) - Math.sign(turn) * Math.PI / 2;
      const center = { x: start.x - radius * Math.cos(angle), y: start.y - radius * Math.sin(angle) };
      const curve = [start];
      for (let step = 1; step < ROUTE_CONFIG.cornerSteps; step++) {
        const theta = angle + turn * step / ROUTE_CONFIG.cornerSteps;
        curve.push({ x: center.x + radius * Math.cos(theta), y: center.y + radius * Math.sin(theta) });
      }
      curve.push(end);
      if (isWalkable(curve)) { fillet = curve; break; }
    }
    result.push(...(fillet ?? [corner]));
  }
  result.push({ ...points[points.length - 1] });
  return result;
}

function pathLength(points: readonly Point[]) {
  let length = 0;
  for (let index = 1; index < points.length; index++) length += segmentLength(points[index - 1], points[index]);
  return length;
}

function trimEndpoint(points: readonly Point[], room: FloorPlan["rooms"][number] | undefined, fromStart: boolean) {
  if (!room || room.boundary.length < 3 || points.length < 2) return points.map(point => ({ ...point }));
  const roomXs = room.boundary.map(point => point.x), roomYs = room.boundary.map(point => point.y);
  const roomSize = Math.min(Math.max(...roomXs) - Math.min(...roomXs), Math.max(...roomYs) - Math.min(...roomYs));
  const length = pathLength(points);
  if (roomSize <= 0 || length <= 0) return points.map(point => ({ ...point }));
  const requested = Math.min(roomSize * ROUTE_CONFIG.trimRoomFraction, ROUTE_CONFIG.trimMaxUnits, length * ROUTE_CONFIG.trimRouteFraction);
  // Keep the cut inside its associated room so it cannot consume the route's doorway crossing.
  let insideLength = 0;
  const ordered = fromStart ? points : [...points].reverse();
  if (!inside(ordered[0], room.boundary)) return points.map(point => ({ ...point }));
  for (let index = 1; index < ordered.length; index++) {
    const span = segmentLength(ordered[index - 1], ordered[index]);
    if (!inside(ordered[index], room.boundary)) {
      const crossings = room.boundary.flatMap((point, edge) => {
        const next = room.boundary[(edge + 1) % room.boundary.length];
        const crossing = segmentIntersection(ordered[index - 1], ordered[index], point, next);
        return crossing ? [crossing.t] : [];
      });
      insideLength += span * (crossings.length ? Math.min(...crossings) : 0);
      break;
    }
    insideLength += span;
  }
  const trim = Math.min(requested, Math.max(0, insideLength - 0.25));
  if (trim < 0.05 || length - trim < length * 0.6) return points.map(point => ({ ...point }));
  const oriented = fromStart ? points : [...points].reverse();
  let cumulative = 0, cutIndex = 1;
  while (cutIndex < oriented.length && cumulative + segmentLength(oriented[cutIndex - 1], oriented[cutIndex]) < trim) {
    cumulative += segmentLength(oriented[cutIndex - 1], oriented[cutIndex]); cutIndex++;
  }
  const span = segmentLength(oriented[cutIndex - 1], oriented[cutIndex]);
  const end = mix(oriented[cutIndex - 1], oriented[cutIndex], span ? (trim - cumulative) / span : 0);
  const result = [end, ...oriented.slice(cutIndex)];
  return fromStart ? result : result.reverse();
}

function trimRouteEndpoints(points: readonly Point[], route: TrafficRoute, plan: FloorPlan) {
  const byId = new Map(plan.rooms.map(room => [room.id, room]));
  return trimEndpoint(trimEndpoint(points, byId.get(route.source_id), true), byId.get(route.destination_id), false);
}

function sourceHash(sourceId: string) {
  let hash = 2166136261;
  for (let index = 0; index < sourceId.length; index++) hash = Math.imul(hash ^ sourceId.charCodeAt(index), 16777619);
  return hash >>> 0;
}

function sourcePaletteIndices(sourceIds: readonly string[]) {
  const count = ROUTE_CONFIG.palette.light.length;
  const used = new Set<number>(), indices = new Map<string, number>();
  for (const sourceId of [...new Set(sourceIds)].sort()) {
    const hashed = sourceHash(sourceId) % count;
    let index = hashed;
    while (used.has(index) && used.size < count) index = (index + 1) % count;
    indices.set(sourceId, index);
    used.add(index);
  }
  return indices;
}

function sourceColor(sourceId: string, variant: number, appearance: CanvasAppearance, paletteIndex?: number) {
  const colors = ROUTE_CONFIG.palette[appearance];
  const color = new THREE.Color(colors[paletteIndex ?? sourceHash(sourceId) % colors.length]);
  const shade = ROUTE_CONFIG.routeShadeSteps[variant % ROUTE_CONFIG.routeShadeSteps.length];
  return color.offsetHSL(0, 0, shade).getStyle();
}

function sharedLanes(routes: readonly { points: Point[] }[], isWalkable?: ReturnType<typeof routeClearance>) {
  const keyOf = (a: Point, b: Point) => {
    const pointKey = (p: Point) => `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)}`;
    const ka = pointKey(a), kb = pointKey(b);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  const endpoints = routes.flatMap(route => route.points);
  // ponytail: split-point detection scans route endpoints per segment; spatial indexing is the upgrade if analytical route counts grow sharply.
  const laneRoutes = routes.map(({ points: original }) => {
    const points: Point[] = [];
    for (let index = 1; index < original.length; index++) {
      const a = original[index - 1], b = original[index], cuts = [0, 1];
      for (const endpoint of endpoints) {
        const { t, distance } = distanceToSegment(endpoint, a, b);
        if (t > 0 && t < 1 && distance < 1e-5) cuts.push(t);
      }
      cuts.sort((first, second) => first - second);
      for (const t of cuts) {
        const point = mix(a, b, t);
        if (!points.length || segmentLength(points[points.length - 1], point) > 1e-8) points.push(point);
      }
    }
    return points;
  });
  const groups = new Map<string, { normal: Point; members: number[]; scale: number }>();
  const segments = laneRoutes.map((points, routeIndex) => points.slice(1).map((b, i) => {
    const a = points[i], direction = subtract(b, a), length = segmentLength(a, b);
    const key = keyOf(a, b);
    // Orient a shared run by its first route, so reversed routes use the same side
    // of the centerline through successive bends.
    const group = groups.get(key) ?? { normal: { x: -direction.y / length, y: direction.x / length }, members: [], scale: 1 };
    if (!group.members.includes(routeIndex)) group.members.push(routeIndex);
    groups.set(key, group);
    return { group, direction, length };
  }));
  const buildPaths = () => laneRoutes.map((points, routeIndex) => {
    const shifts = segments[routeIndex].map(({ group }) => {
      const { normal, members, scale } = group;
      const spacing = members.length > 1 ? Math.min(ROUTE_CONFIG.laneSpacing, 2 * ROUTE_CONFIG.maxLaneOffset / (members.length - 1)) : 0;
      const offset = (members.indexOf(routeIndex) - (members.length - 1) / 2) * spacing * scale;
      return { x: normal.x * offset, y: normal.y * offset };
    });
    const transitions = new Set<Point>();
    const path = points.flatMap((point, i) => {
      const before = shifts[i - 1], after = shifts[i];
      if (!before || !after) return [add(point, before ?? after ?? { x: 0, y: 0 })];
      const start = add(point, before), end = add(point, after);
      if (segmentLength(start, end) < 1e-5) return [start];
      const incoming = segments[routeIndex][i - 1], outgoing = segments[routeIndex][i];
      const limit = Math.min(ROUTE_CONFIG.cornerRadius, incoming.length * ROUTE_CONFIG.cornerSegmentFraction, outgoing.length * ROUTE_CONFIG.cornerSegmentFraction);
      const determinant = cross(incoming.direction, outgoing.direction);
      if (Math.abs(determinant) >= ROUTE_CONFIG.straightCrossTolerance * incoming.length * outgoing.length) {
        const difference = subtract(end, start);
        const along = cross(difference, outgoing.direction) / determinant;
        const nextAlong = cross(difference, incoming.direction) / determinant;
        if (Math.abs(along) * incoming.length <= limit && Math.abs(nextAlong) * outgoing.length <= limit) {
          return [{ x: start.x + along * incoming.direction.x, y: start.y + along * incoming.direction.y }];
        }
      }
      // Keep an offset change local to the join instead of tilting either entire span.
      const entry = mix(start, add(points[i - 1], before), limit / incoming.length);
      const exit = mix(end, add(points[i + 1], after), limit / outgoing.length);
      transitions.add(entry);
      transitions.add(exit);
      return [entry, exit];
    });
    return { points: path, transitions };
  });
  let paths = buildPaths();
  if (!isWalkable) return paths;
  // Shrink a constrained span for every member so one unsafe lane cannot swap sides with its neighbors.
  for (const factor of [0.5, 0.5, 0]) {
    const constrained = new Set(paths.flatMap(({ points }, i) => isWalkable(points) ? [] : segments[i].map(({ group }) => group)));
    if (!constrained.size) break;
    for (const group of constrained) group.scale *= factor;
    paths = buildPaths();
  }
  return paths;
}

function strokeShape(points: readonly Point[], width: number) {
  const geometry = new THREE.BufferGeometry();
  const indices: number[] = [];
  for (let i = 1; i < points.length; i++) indices.push(2*i-2, 2*i-1, 2*i, 2*i, 2*i-1, 2*i+1);
  for (const endpoint of [0, points.length - 1]) {
    const center = 2 * points.length + (endpoint ? 6 : 0);
    const first = 2 * points.length + (endpoint ? 7 : 1);
    let previous = 2 * endpoint + Number(endpoint !== 0);
    for (let step = 1; step < 6; step++) {
      const current = first + step - 1;
      indices.push(center, previous, current);
      previous = current;
    }
    indices.push(center, previous, 2 * endpoint + Number(endpoint === 0));
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(points.length * 2 * 3 + 12 * 3), 3));
  geometry.setIndex(indices);
  updateStrokeShape(geometry, points, width);
  return geometry;
}

function updateStrokeShape(geometry: THREE.BufferGeometry, points: readonly Point[], width: number, updateBounds = true) {
  const half = width / 2;
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  let startSideX = 0, startSideY = 1, endSideX = 0, endSideY = 1;
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const previous = points[Math.max(0, index - 1)], next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - previous.x, dy = next.y - previous.y, length = Math.hypot(dx, dy) || 1;
    const sideX = -dy / length, sideY = dx / length;
    if (index === 0) { startSideX = sideX; startSideY = sideY; }
    if (index === points.length - 1) { endSideX = sideX; endSideY = sideY; }
    position.setXYZ(2 * index, point.x + sideX * half, 0, -(point.y + sideY * half));
    position.setXYZ(2 * index + 1, point.x - sideX * half, 0, -(point.y - sideY * half));
  }
  for (const endpoint of [0, points.length - 1]) {
    const point = points[endpoint];
    const sideX = endpoint ? endSideX : startSideX, sideY = endpoint ? endSideY : startSideY;
    const angle = Math.atan2(sideY, sideX) + (endpoint ? Math.PI : 0);
    const center = points.length * 2 + (endpoint ? 6 : 0);
    position.setXYZ(center, point.x, 0, -point.y);
    for (let step = 1; step < 6; step++) {
      const theta = angle + Math.PI * step / 6, current = center + step;
      position.setXYZ(current, point.x + half * Math.cos(theta), 0, -(point.y + half * Math.sin(theta)));
    }
  }
  position.needsUpdate = true;
  if (updateBounds) geometry.computeBoundingSphere();
}

export class WalkingRouteOverlay {
  readonly group = new THREE.Group();
  private rendered: RenderedRoute[] = [];
  private visible = false;
  private motionEnabled = typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private hovered: number | null = null;
  private presentation = 0;
  private frame: number | null = null;
  private animationStart = 0;
  private readonly onChange: () => void;

  constructor(onChange: () => void = () => {}) {
    this.onChange = onChange;
    this.group.name = "walking-routes";
    this.group.visible = false;
  }

  setRoutes(routes: readonly TrafficRoute[], plan: FloorPlan, appearance: CanvasAppearance) {
    this.stopAnimation();
    this.clear();
    const isWalkable = routeClearance(plan);
    const valid = routes.flatMap(route => {
      const points = route.points.map(([x, y]) => ({ x, y })).filter((point, i, all) => !i || segmentLength(all[i - 1], point) > 1e-5);
      const trimmed = trimRouteEndpoints(points, route, plan);
      const walkable = isWalkable(trimmed) ? trimmed : isWalkable(points) ? points : null;
      if (!walkable) return [];
      const normalized = normalizeTurnClusters(walkable, isWalkable);
      return [{ route, points: isWalkable(normalized) ? normalized : walkable }];
    });
    const paths = sharedLanes(valid, isWalkable);
    const prepared = valid.map(({ route, points: centerline }, index) => {
      const lane = paths[index];
      const separated = isWalkable(lane.points) ? lane.points : centerline;
      const roundedLane = smooth(separated, isWalkable, lane.transitions);
      const laneBase = isWalkable(roundedLane) ? roundedLane : separated;
      const normalizedLane = normalizeTurnClusters(laneBase, isWalkable, { clusterDistance: 5, maxDeviation: 0.1 });
      const lanePoints = isWalkable(normalizedLane) ? normalizedLane : laneBase;
      const roundedCenter = smooth(centerline, isWalkable);
      const centerPoints = isWalkable(roundedCenter) ? roundedCenter : centerline;
      const count = Math.max(lanePoints.length, centerPoints.length, 2);
      const from = resampleRoute(lanePoints, count), to = resampleRoute(centerPoints, count);
      const morphSafe = [from, to, ...Array.from({ length: 19 }, (_, step) => interpolateRoute(from, to, (step + 1) / 20, count))]
        .every(candidate => isWalkable(candidate));
      return { route, lanePoints: morphSafe ? from : lanePoints, centerPoints: morphSafe ? to : centerPoints, morphSafe };
    });
    const elevations = assignRouteElevations(prepared.map(item => item.centerPoints), ROUTE_CONFIG.floorHeight,
      ROUTE_CONFIG.maxStackHeight - ROUTE_CONFIG.floorHeight - ROUTE_CONFIG.markerHeight,
      ROUTE_CONFIG.verticalSpacing);
    const paletteIndices = sourcePaletteIndices(prepared.map(({ route }) => route.source_id));
    const shadeBySource = new Map<string, number>();
    prepared.forEach(({ route, lanePoints, centerPoints, morphSafe }, index) => {
      const points = lanePoints;
      const cumulative = [0];
      for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + segmentLength(points[i - 1], points[i]));
      const length = cumulative[cumulative.length - 1];
      if (length < 0.01) return;
      const group = new THREE.Group();
      group.name = `walking-route-${route.source_id}-${route.destination_id}`;
      group.userData.routeIndex = this.rendered.length;
      const variant = shadeBySource.get(route.source_id) ?? 0;
      shadeBySource.set(route.source_id, variant + 1);
      const color = sourceColor(route.source_id, variant, appearance, paletteIndices.get(route.source_id));
      const paletteIndex = paletteIndices.get(route.source_id)!;
      const base = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const highlight = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const baseMesh = new THREE.Mesh(strokeShape(points, ROUTE_CONFIG.width), base);
      baseMesh.frustumCulled = false;
      baseMesh.position.y = ROUTE_CONFIG.floorHeight;
      baseMesh.userData.routeIndex = this.rendered.length;
      group.add(baseMesh);
      const highlightMesh = new THREE.Mesh(strokeShape(points, ROUTE_CONFIG.highlightWidth), highlight);
      highlightMesh.frustumCulled = false;
      highlightMesh.position.y = ROUTE_CONFIG.floorHeight + 0.015;
      highlightMesh.visible = false;
      highlightMesh.userData.routeIndex = this.rendered.length;
      group.add(highlightMesh);
      const alternateBaseMaterial = morphSafe ? null : new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const alternateHighlightMaterial = morphSafe ? null : new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const alternateBase = alternateBaseMaterial ? new THREE.Mesh(strokeShape(centerPoints, ROUTE_CONFIG.width), alternateBaseMaterial) : null;
      const alternateHighlight = alternateHighlightMaterial ? new THREE.Mesh(strokeShape(centerPoints, ROUTE_CONFIG.highlightWidth), alternateHighlightMaterial) : null;
      if (alternateBase && alternateHighlight) {
        alternateBase.position.y = elevations[index]; alternateHighlight.position.y = elevations[index] + 0.015;
        alternateHighlight.visible = false;
        group.add(alternateBase, alternateHighlight);
      }
      const marker = createRouteMarker(color, ROUTE_CONFIG.width, appearance === "dark" ? "#f8fafc" : "#172033", ROUTE_CONFIG.markerRadiusMultiplier);
      const markerOutlineMaterial = (marker.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const markerMaterial = (marker.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const phaseDistance = sourceHash(`${route.source_id}\u0000${route.destination_id}\u0000${variant}`) / 0x100000000 * length * 2;
      marker.visible = false;
      group.add(marker);
      group.visible = this.visible;
      this.group.add(group);
      this.rendered.push({ group, points: points.map(point => ({ ...point })), lanePoints, centerPoints, morphSafe, elevation: elevations[index], baseMesh,
        highlightMesh, alternateBase, alternateHighlight, base, highlight, marker, markerMaterial, markerOutlineMaterial, phaseDistance,
        paletteIndex, length, cumulative, color, sourceId: route.source_id, shadeVariant: variant });
    });
    this.updatePresentation(this.presentation, true);
    this.setAppearance(appearance);
    this.updateEmphasis();
    if (this.visible) this.startAnimation();
    this.onChange();
  }

  setAppearance(appearance: CanvasAppearance) {
    for (const route of this.rendered) {
      const color = sourceColor(route.sourceId, route.shadeVariant, appearance, route.paletteIndex);
      route.color = color;
      route.base.color.set(color); route.highlight.color.set(color);
      route.markerMaterial.color.set(color);
      route.markerOutlineMaterial.color.set(appearance === "dark" ? "#f8fafc" : "#172033");
      if (route.alternateBase) (route.alternateBase.material as THREE.MeshBasicMaterial).color.set(color);
      if (route.alternateHighlight) (route.alternateHighlight.material as THREE.MeshBasicMaterial).color.set(color);
    }
    this.onChange();
  }

  setVisible(visible: boolean) {
    if (this.visible === visible) return;
    this.visible = visible;
    this.group.visible = visible;
    this.rendered.forEach(route => { route.group.visible = visible; });
    if (visible) {
      if (this.motionEnabled) this.startAnimation(); else this.updateMarkerPositions(0);
    } else { this.stopAnimation(); this.setHovered(null); }
    this.onChange();
  }

  setMotionEnabled(enabled: boolean) {
    this.motionEnabled = enabled;
    if (enabled && this.visible) this.startAnimation();
    else {
      this.stopAnimation();
      if (this.visible) this.updateMarkerPositions(0);
      else this.rendered.forEach(route => { route.marker.visible = false; });
    }
    this.onChange();
  }

  updatePresentation(value: number, force = false) {
    const next = THREE.MathUtils.clamp(value, 0, 1);
    if (!force && next === this.presentation) return;
    this.presentation = next;
    const progress = this.presentation;
    this.rendered.forEach((route, index) => {
      const elevation = THREE.MathUtils.lerp(ROUTE_CONFIG.floorHeight, route.elevation, progress);
      if (route.morphSafe) {
        route.lanePoints.forEach((from, point) => {
          route.points[point].x = from.x + (route.centerPoints[point].x - from.x) * progress;
          route.points[point].y = from.y + (route.centerPoints[point].y - from.y) * progress;
        });
        updateStrokeShape(route.baseMesh.geometry, route.points, ROUTE_CONFIG.width, false);
        updateStrokeShape(route.highlightMesh.geometry, route.points, ROUTE_CONFIG.highlightWidth, false);
        route.baseMesh.position.y = elevation;
        route.highlightMesh.position.y = elevation + 0.015;
      } else {
        const fade = THREE.MathUtils.smoothstep(progress, 0.35, 0.65);
        route.points = progress < 0.5 ? route.lanePoints : route.centerPoints;
        route.baseMesh.position.y = elevation;
        route.highlightMesh.position.y = elevation + 0.015;
        if (route.alternateBase && route.alternateHighlight) {
          route.alternateBase.position.y = elevation;
          route.alternateHighlight.position.y = elevation + 0.015;
          const emphasis = this.hovered === null ? 0.9 : index === this.hovered ? 1 : ROUTE_CONFIG.inactiveOpacity;
          (route.baseMesh.material as THREE.MeshBasicMaterial).opacity = emphasis * (1 - fade);
          (route.alternateBase.material as THREE.MeshBasicMaterial).opacity = emphasis * fade;
          route.alternateHighlight.visible = this.visible && index === this.hovered;
          route.highlightMesh.visible = this.visible && index === this.hovered && fade < 1;
          (route.alternateHighlight.material as THREE.MeshBasicMaterial).opacity = 0.95 * fade;
        }
      }
      let length = 0;
      if (route.cumulative.length !== route.points.length) route.cumulative = new Array(route.points.length);
      route.cumulative[0] = 0;
      for (let point = 1; point < route.points.length; point++) {
        length += segmentLength(route.points[point - 1], route.points[point]);
        route.cumulative[point] = length;
      }
      route.length = length;
    });
    this.updateMarkerPositions(this.motionEnabled && this.visible ? (performance.now() - this.animationStart) / 1000 : 0);
  }

  clearRoutes() {
    this.stopAnimation();
    this.setHovered(null);
    this.clear();
    this.onChange();
  }

  setPointer(pointer: ScreenPointer, camera: THREE.Camera, canvas: HTMLCanvasElement, occluders: readonly THREE.Object3D[]) {
    if (!pointer || !this.visible || !this.rendered.length) { this.setHovered(null); return; }
    const rect = canvas.getBoundingClientRect(), width = rect.width || canvas.width, height = rect.height || canvas.height;
    if (!width || !height) { this.setHovered(null); return; }
    this.group.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const mouse = new THREE.Vector2(pointer.x / width * 2 - 1, 1 - pointer.y / height * 2);
    const raycaster = new THREE.Raycaster(); raycaster.setFromCamera(mouse, camera);
    let bestRoute: number | null = null, bestDistance: number = ROUTE_CONFIG.hoverTolerance, bestDepth = Infinity;
    this.rendered.forEach((route, routeIndex) => {
      for (let segment = 1; segment < route.points.length; segment++) {
        const a = new THREE.Vector3(route.points[segment - 1].x, route.baseMesh.position.y + 0.015, -route.points[segment - 1].y).applyMatrix4(this.group.matrixWorld).project(camera);
        const b = new THREE.Vector3(route.points[segment].x, route.baseMesh.position.y + 0.015, -route.points[segment].y).applyMatrix4(this.group.matrixWorld).project(camera);
        const ax = (a.x + 1) * width / 2, ay = (1 - a.y) * height / 2, bx = (b.x + 1) * width / 2, by = (1 - b.y) * height / 2;
        const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
        const t = length2 ? Math.max(0, Math.min(1, ((pointer.x - ax) * dx + (pointer.y - ay) * dy) / length2)) : 0;
        const distance = Math.hypot(pointer.x - ax - t * dx, pointer.y - ay - t * dy);
        if (distance > bestDistance + 0.25) continue;
        const candidate = new THREE.Vector3().lerpVectors(a, b, t);
        raycaster.setFromCamera(new THREE.Vector2(candidate.x, candidate.y), camera);
        const worldPoint = new THREE.Vector3(route.points[segment - 1].x + (route.points[segment].x - route.points[segment - 1].x) * t, route.baseMesh.position.y + 0.015, -(route.points[segment - 1].y + (route.points[segment].y - route.points[segment - 1].y) * t)).applyMatrix4(this.group.matrixWorld);
        const routeDistance = raycaster.ray.origin.distanceTo(worldPoint);
        const hit = raycaster.intersectObjects([...occluders], true).find(item => visibleInTree(item.object) && item.object.userData.routeIgnoreOcclusion !== true);
        if (hit && hit.distance + 0.25 < routeDistance) continue;
        if (distance < bestDistance - 0.25 || routeDistance < bestDepth) { bestDistance = distance; bestDepth = routeDistance; bestRoute = routeIndex; }
      }
    });
    this.setHovered(bestRoute);
  }

  dispose() {
    this.visible = false;
    this.stopAnimation();
    this.clear();
    this.group.removeFromParent();
  }

  private setHovered(index: number | null) {
    if (this.hovered === index) return;
    this.hovered = index;
    this.updateEmphasis();
    this.onChange();
  }

  private updateEmphasis() {
    this.rendered.forEach((route, index) => {
      const isHovered = index === this.hovered;
      route.base.opacity = this.hovered === null ? 0.9 : isHovered ? 1 : ROUTE_CONFIG.inactiveOpacity;
      route.markerMaterial.opacity = route.base.opacity;
      route.markerOutlineMaterial.opacity = 0.82 * route.base.opacity;
      route.highlightMesh.visible = this.visible && isHovered;
      if (route.alternateHighlight) route.alternateHighlight.visible = this.visible && isHovered && this.presentation > 0.35;
    });
    this.updatePresentation(this.presentation, true);
  }

  private pointAt(route: RenderedRoute, distance: number) {
    const d = THREE.MathUtils.clamp(distance, 0, route.length);
    let index = 1;
    while (index < route.cumulative.length - 1 && route.cumulative[index] < d) index++;
    const span = route.cumulative[index] - route.cumulative[index - 1];
    const t = span ? (d - route.cumulative[index - 1]) / span : 0;
    return mix(route.points[index - 1], route.points[index], t);
  }

  private startAnimation() {
    if (!this.motionEnabled || !this.visible || this.frame !== null || !this.rendered.length) return;
    this.animationStart = performance.now();
    this.updateMarkerPositions(0);
    const tick = (now: number) => {
      this.frame = null;
      if (!this.motionEnabled || !this.visible) return;
      const elapsed = (now - this.animationStart) / 1000;
      this.updateMarkerPositions(elapsed);
      this.onChange();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private updateMarkerPositions(elapsed: number) {
    for (const route of this.rendered) {
      route.marker.visible = this.visible;
      if (!this.visible || route.length <= 0) continue;
      const distance = bidirectionalRouteDistance(elapsed, route.length, route.phaseDistance, ROUTE_CONFIG.animationSpeed);
      const point = this.pointAt(route, distance);
      route.marker.position.set(point.x, route.baseMesh.position.y + ROUTE_CONFIG.markerHeight - 0.022, -point.y);
    }
  }

  private stopAnimation() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private clear() {
    for (const route of this.rendered) {
      route.group.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => material.dispose());
      });
      route.group.removeFromParent();
    }
    this.rendered = [];
    this.hovered = null;
    for (const child of [...this.group.children]) this.group.remove(child);
  }
}

export { routeIsWalkable, trimRouteEndpoints, sourceColor as sourceRouteColor };
export const WALKING_ROUTE_PALETTE = ROUTE_CONFIG.palette;
export const smoothWalkingRoute = (points: readonly Point[], plan: FloorPlan) => smooth(points, routeClearance(plan));
export const separateSharedRoutes = (routes: readonly { points: Point[] }[]) => sharedLanes(routes).map(path => path.points);
