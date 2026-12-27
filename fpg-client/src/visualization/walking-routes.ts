import * as THREE from "three";
import type { TrafficRoute } from "../generation/analytics-types";
import type { CanvasAppearance } from "./colors";
import type { FloorPlan, Point } from "./floor-plan";

const ROUTE_CONFIG = {
  width: 0.4,
  highlightWidth: 0.8,
  inactiveOpacity: 0.27,
  hoverTolerance: 13,
  laneSpacing: 0.8,
  maxLaneOffset: 1.2,
  exteriorWallThickness: 1.8,
  interiorWallThickness: 1.05,
  cornerTrim: 3.5,
  cornerSteps: 5,
  clearance: 0.35,
  floorHeight: 0.16,
  animationSpeed: 5.2,
  pulseCount: 2,
  pulseRadius: 0.2,
  pulseOpacity: 0.9,
  palette: {
    light: ["#087c91", "#bd5a09", "#6652ad", "#24753e", "#ae334c", "#2560a8"],
    dark: ["#54d8ed", "#ffad65", "#b6a2ff", "#83dc9b", "#ff879b", "#8bbcff"],
  },
} as const;

type ScreenPointer = { x: number; y: number } | null;
type RenderedRoute = {
  group: THREE.Group;
  points: Point[];
  base: THREE.MeshBasicMaterial;
  highlight: THREE.MeshBasicMaterial;
  pulseMaterials: THREE.MeshBasicMaterial[];
  pulseMeshes: THREE.Mesh[];
  length: number;
  cumulative: number[];
  colorIndex: number;
};

const segmentLength = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const distanceToSegment = (point: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2)) : 0;
  return { distance: Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy), t };
};
const wallThickness = (wall: FloorPlan["walls"][number]) => wall.exterior_side ? ROUTE_CONFIG.exteriorWallThickness : ROUTE_CONFIG.interiorWallThickness;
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

function nearDoor(point: Point, wall: FloorPlan["walls"][number], plan: FloorPlan) {
  const length = segmentLength(wall.start, wall.end);
  if (!length) return false;
  const projection = distanceToSegment(point, wall.start, wall.end);
  if (projection.distance > wallThickness(wall) / 2 + ROUTE_CONFIG.clearance) return false;
  return plan.openings.some(opening => {
    if (opening.opening_type !== "door") return false;
    const start = distanceToSegment(opening.start, wall.start, wall.end).t * length;
    const end = distanceToSegment(opening.end, wall.start, wall.end).t * length;
    const along = projection.t * length;
    return along >= Math.min(start, end) - ROUTE_CONFIG.clearance && along <= Math.max(start, end) + ROUTE_CONFIG.clearance;
  });
}

function walkable(point: Point, plan: FloorPlan) {
  if (!plan.rooms.some(room => room.boundary.length >= 3 && inside(point, room.boundary)) && !plan.walls.some(wall => nearDoor(point, wall, plan))) return false;
  return !plan.walls.some(wall => distanceToSegment(point, wall.start, wall.end).distance < wallThickness(wall) / 2 + ROUTE_CONFIG.clearance && !nearDoor(point, wall, plan));
}

function routeIsWalkable(points: readonly Point[], plan: FloorPlan) {
  if (points.length < 2 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !walkable(point, plan))) return false;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = segmentLength(a, b);
    if (!length) continue;
    const steps = Math.max(1, Math.ceil(length / 2));
    for (let step = 1; step < steps; step++) if (!walkable(mix(a, b, step / steps), plan)) return false;
    for (const wall of plan.walls) {
      const crossing = segmentIntersection(a, b, wall.start, wall.end);
      if (!crossing) continue;
      const point = mix(a, b, crossing.t);
      if (!nearDoor(point, wall, plan)) return false;
    }
  }
  return true;
}

function smooth(points: readonly Point[], plan: FloorPlan) {
  if (points.length < 3) return points.map(point => ({ ...point }));
  const result: Point[] = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i++) {
    const previous = points[i - 1], corner = points[i], next = points[i + 1];
    const before = segmentLength(previous, corner), after = segmentLength(corner, next);
    const trim = Math.min(ROUTE_CONFIG.cornerTrim, before * 0.4, after * 0.4);
    if (trim < 0.05 || before < 0.01 || after < 0.01) { result.push({ ...corner }); continue; }
    const start = mix(corner, previous, trim / before), end = mix(corner, next, trim / after);
    const curve: Point[] = [];
    for (let step = 0; step <= ROUTE_CONFIG.cornerSteps; step++) {
      const t = step / ROUTE_CONFIG.cornerSteps, u = 1 - t;
      curve.push({ x: u * u * start.x + 2 * u * t * corner.x + t * t * end.x, y: u * u * start.y + 2 * u * t * corner.y + t * t * end.y });
    }
    if (curve.every(point => walkable(point, plan))) {
      if (segmentLength(result[result.length - 1], start) > 0.01) result.push(start);
      result.push(...curve.slice(1));
    } else result.push({ ...corner });
  }
  result.push({ ...points[points.length - 1] });
  return result;
}

function sharedLanes(routes: readonly { points: Point[] }[]) {
  const endpoints = routes.flatMap(route => route.points);
  // ponytail: split-point detection scans route endpoints per segment; spatial indexing is the upgrade if analytical route counts grow sharply.
  const laneRoutes = routes.map(route => {
    const points: Point[] = [];
    for (let index = 1; index < route.points.length; index++) {
      const a = route.points[index - 1], b = route.points[index], cuts = [{ t: 0, point: a }, { t: 1, point: b }];
      for (const endpoint of endpoints) {
        const projection = distanceToSegment(endpoint, a, b);
        if (projection.t > 1e-5 && projection.t < 1 - 1e-5 && projection.distance < 0.25) cuts.push({ t: projection.t, point: endpoint });
      }
      cuts.sort((first, second) => first.t - second.t);
      for (const cut of cuts) if (!points.length || segmentLength(points[points.length - 1], cut.point) > 0.01) points.push({ ...cut.point });
    }
    return { ...route, points };
  });
  const segments = new Map<string, number[]>();
  laneRoutes.forEach((route, routeIndex) => {
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i];
      const ka = `${Math.round(a.x * 2) / 2},${Math.round(a.y * 2) / 2}`, kb = `${Math.round(b.x * 2) / 2},${Math.round(b.y * 2) / 2}`;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const group = segments.get(key) ?? [];
      if (!group.includes(routeIndex)) group.push(routeIndex);
      segments.set(key, group);
    }
  });
  const offsets = new Map<string, number>();
  for (const [key, members] of segments) if (members.length > 1) {
    const lane = Math.min(ROUTE_CONFIG.laneSpacing, ROUTE_CONFIG.maxLaneOffset * 2 / (members.length - 1));
    members.forEach((routeIndex, index) => offsets.set(`${routeIndex}:${key}`, (index - (members.length - 1) / 2) * lane));
  }
  return laneRoutes.map((route, routeIndex) => route.points.map((point, index) => {
    const prev = route.points[Math.max(0, index - 1)], next = route.points[Math.min(route.points.length - 1, index + 1)];
    const dx = next.x - prev.x, dy = next.y - prev.y, length = Math.hypot(dx, dy) || 1;
    const keyOf = (a: Point, b: Point) => {
      const ka = `${Math.round(a.x * 2) / 2},${Math.round(a.y * 2) / 2}`, kb = `${Math.round(b.x * 2) / 2},${Math.round(b.y * 2) / 2}`;
      return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    };
    const before = index > 0 ? offsets.get(`${routeIndex}:${keyOf(route.points[index - 1], point)}`) ?? 0 : 0;
    const after = index + 1 < route.points.length ? offsets.get(`${routeIndex}:${keyOf(point, route.points[index + 1])}`) ?? 0 : 0;
    const offset = (before + after) / (index > 0 && index + 1 < route.points.length ? 2 : 1);
    return { x: point.x - dy / length * offset, y: point.y + dx / length * offset };
  }));
}

function strokeShape(points: readonly Point[], width: number) {
  const half = width / 2;
  const sides = points.map((_, index) => {
    const previous = points[Math.max(0, index - 1)], next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - previous.x, dy = next.y - previous.y, length = Math.hypot(dx, dy) || 1;
    return { x: -dy / length, y: dx / length };
  });
  const left = points.map((point, index) => ({ x: point.x + sides[index].x * half, y: point.y + sides[index].y * half }));
  const right = points.map((point, index) => ({ x: point.x - sides[index].x * half, y: point.y - sides[index].y * half }));
  const shape = new THREE.Shape();
  shape.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) shape.lineTo(left[i].x, left[i].y);
  const end = points[points.length - 1], endAngle = Math.atan2(points[points.length - 1].y - points[points.length - 2].y, points[points.length - 1].x - points[points.length - 2].x);
  shape.absarc(end.x, end.y, half, endAngle + Math.PI / 2, endAngle - Math.PI / 2, true);
  for (let i = right.length - 1; i >= 0; i--) shape.lineTo(right[i].x, right[i].y);
  const start = points[0], startAngle = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
  shape.absarc(start.x, start.y, half, startAngle - Math.PI / 2, startAngle + Math.PI / 2, true);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape, 2);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export class WalkingRouteOverlay {
  readonly group = new THREE.Group();
  private rendered: RenderedRoute[] = [];
  private visible = false;
  private motionEnabled = typeof window === "undefined" || !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private hovered: number | null = null;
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
    const valid = routes.flatMap(route => {
      const points = route.points.map(([x, y]) => ({ x, y }));
      return route.points.length >= 2 && routeIsWalkable(points, plan) ? [{ route, points }] : [];
    });
    const paths = sharedLanes(valid);
    valid.forEach(({ route }, index) => {
      const separated = routeIsWalkable(paths[index], plan) ? paths[index] : valid[index].points;
      const rounded = smooth(separated, plan);
      const points = routeIsWalkable(rounded, plan) ? rounded : separated;
      const cumulative = [0];
      for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + segmentLength(points[i - 1], points[i]));
      const length = cumulative[cumulative.length - 1];
      if (length < 0.01) return;
      const group = new THREE.Group();
      group.name = `walking-route-${route.source_id}-${route.destination_id}`;
      group.userData.routeIndex = this.rendered.length;
      const colorIndex = this.rendered.length % ROUTE_CONFIG.palette.light.length;
      const base = new THREE.MeshBasicMaterial({ color: ROUTE_CONFIG.palette.light[colorIndex], transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const highlight = new THREE.MeshBasicMaterial({ color: ROUTE_CONFIG.palette.light[colorIndex], transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const baseMesh = new THREE.Mesh(strokeShape(points, ROUTE_CONFIG.width), base);
      baseMesh.position.y = ROUTE_CONFIG.floorHeight;
      baseMesh.userData.routeIndex = this.rendered.length;
      group.add(baseMesh);
      const highlightMesh = new THREE.Mesh(strokeShape(points, ROUTE_CONFIG.highlightWidth), highlight);
      highlightMesh.position.y = ROUTE_CONFIG.floorHeight + 0.015;
      highlightMesh.visible = false;
      highlightMesh.userData.routeIndex = this.rendered.length;
      group.add(highlightMesh);
      const pulseMaterials: THREE.MeshBasicMaterial[] = [], pulseMeshes: THREE.Mesh[] = [];
      for (let pulse = 0; pulse < ROUTE_CONFIG.pulseCount; pulse++) {
        const material = new THREE.MeshBasicMaterial({ color: ROUTE_CONFIG.palette.light[colorIndex], transparent: true, opacity: ROUTE_CONFIG.pulseOpacity, depthWrite: false });
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(ROUTE_CONFIG.pulseRadius, 8, 6), material);
        mesh.visible = false;
        group.add(mesh);
        pulseMaterials.push(material); pulseMeshes.push(mesh);
      }
      group.visible = this.visible;
      this.group.add(group);
      this.rendered.push({ group, points, base, highlight, pulseMaterials, pulseMeshes, length, cumulative, colorIndex });
    });
    this.setAppearance(appearance);
    this.updateEmphasis();
    if (this.visible) this.startAnimation();
    this.onChange();
  }

  setAppearance(appearance: CanvasAppearance) {
    const palette = ROUTE_CONFIG.palette[appearance];
    for (const route of this.rendered) {
      const color = palette[route.colorIndex % palette.length];
      route.base.color.set(color); route.highlight.color.set(color);
      route.pulseMaterials.forEach(material => material.color.set(color));
    }
    this.onChange();
  }

  setVisible(visible: boolean) {
    if (this.visible === visible) return;
    this.visible = visible;
    this.group.visible = visible;
    this.rendered.forEach(route => { route.group.visible = visible; });
    if (visible) this.startAnimation(); else { this.stopAnimation(); this.setHovered(null); }
    this.onChange();
  }

  setMotionEnabled(enabled: boolean) {
    this.motionEnabled = enabled;
    if (enabled && this.visible) this.startAnimation(); else this.stopAnimation();
    this.rendered.forEach(route => route.pulseMeshes.forEach(mesh => { mesh.visible = enabled && this.visible; }));
    this.onChange();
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
    let bestRoute: number | null = null, bestDistance: number = ROUTE_CONFIG.hoverTolerance;
    this.rendered.forEach((route, routeIndex) => {
      for (let segment = 1; segment < route.points.length; segment++) {
        const a = new THREE.Vector3(route.points[segment - 1].x, ROUTE_CONFIG.floorHeight + 0.015, -route.points[segment - 1].y).applyMatrix4(this.group.matrixWorld).project(camera);
        const b = new THREE.Vector3(route.points[segment].x, ROUTE_CONFIG.floorHeight + 0.015, -route.points[segment].y).applyMatrix4(this.group.matrixWorld).project(camera);
        const ax = (a.x + 1) * width / 2, ay = (1 - a.y) * height / 2, bx = (b.x + 1) * width / 2, by = (1 - b.y) * height / 2;
        const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
        const t = length2 ? Math.max(0, Math.min(1, ((pointer.x - ax) * dx + (pointer.y - ay) * dy) / length2)) : 0;
        const distance = Math.hypot(pointer.x - ax - t * dx, pointer.y - ay - t * dy);
        if (distance >= bestDistance) continue;
        const candidate = new THREE.Vector3().lerpVectors(a, b, t);
        raycaster.setFromCamera(new THREE.Vector2(candidate.x, candidate.y), camera);
        const worldPoint = new THREE.Vector3(route.points[segment - 1].x + (route.points[segment].x - route.points[segment - 1].x) * t, ROUTE_CONFIG.floorHeight + 0.015, -(route.points[segment - 1].y + (route.points[segment].y - route.points[segment - 1].y) * t)).applyMatrix4(this.group.matrixWorld);
        const routeDistance = raycaster.ray.origin.distanceTo(worldPoint);
        const hit = raycaster.intersectObjects([...occluders], true).find(item => visibleInTree(item.object) && item.object.userData.routeIgnoreOcclusion !== true);
        if (hit && hit.distance + 0.25 < routeDistance) continue;
        bestDistance = distance; bestRoute = routeIndex;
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
      const highlight = route.group.children[1];
      highlight.visible = this.visible && isHovered;
    });
  }

  private pointAt(route: RenderedRoute, distance: number) {
    const d = ((distance % route.length) + route.length) % route.length;
    let index = 1;
    while (index < route.cumulative.length - 1 && route.cumulative[index] < d) index++;
    const span = route.cumulative[index] - route.cumulative[index - 1];
    const t = span ? (d - route.cumulative[index - 1]) / span : 0;
    return mix(route.points[index - 1], route.points[index], t);
  }

  private startAnimation() {
    if (!this.motionEnabled || !this.visible || this.frame !== null || !this.rendered.length) return;
    this.animationStart = performance.now();
    const tick = (now: number) => {
      this.frame = null;
      if (!this.motionEnabled || !this.visible) return;
      const elapsed = (now - this.animationStart) / 1000;
      for (const route of this.rendered) route.pulseMeshes.forEach((mesh, index) => {
        const point = this.pointAt(route, elapsed * ROUTE_CONFIG.animationSpeed + index / route.pulseMeshes.length * route.length);
        mesh.position.set(point.x, ROUTE_CONFIG.floorHeight + 0.08, -point.y);
        mesh.visible = true;
      });
      this.onChange();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private stopAnimation() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.rendered.forEach(route => route.pulseMeshes.forEach(mesh => { mesh.visible = false; }));
  }

  private clear() {
    for (const route of this.rendered) {
      for (const child of route.group.children) {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          materials.forEach(material => material.dispose());
        }
      }
      route.group.removeFromParent();
    }
    this.rendered = [];
    this.hovered = null;
    for (const child of [...this.group.children]) this.group.remove(child);
  }
}

export { routeIsWalkable, smooth as smoothWalkingRoute, sharedLanes as separateSharedRoutes };
