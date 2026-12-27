import * as THREE from "three";
import type { TrafficVisualization } from "../generation/analytics-types";
import type { CanvasAppearance } from "./colors";
import { visualizationColor } from "./colors.ts";
import type { FloorPlan, Opening, Point, Wall } from "./floor-plan";

export const HEATMAP_PRESENTATION = {
  smoothingRadiusUnits: 3,
  maxResolution: 1024,
  pixelsPerUnit: 4,
  minResolution: 64,
  surfaceOpacity: 0.64,
  transparentBelow: 0.018,
  alphaFalloff: 0.72,
  elevation: 0.125,
  volumeHeight: 1.2,
  volumeLayers: 5,
  volumeOpacity: 0.13,
  volumeVerticalFalloff: 2.4,
  wallClearance: 0.3,
  wallExteriorThickness: 1.8,
  wallInteriorThickness: 1.05,
  ramp: ["heatmap-low", "heatmap-teal", "heatmap-green", "heatmap-amber", "heatmap-high"],
} as const;
const HEATMAP = HEATMAP_PRESENTATION;

type Heatmap = NonNullable<TrafficVisualization["heatmap"]>;
export type HeatmapBounds = { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number };
type RenderedField = { width: number; height: number; density: Float32Array; mask: Uint8Array };

const finite = (value: number) => Number.isFinite(value);
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const pointSegmentDistance = (point: Point, start: Point, end: Point) => {
  const dx = end.x - start.x, dy = end.y - start.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length2)) : 0;
  return { distance: Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy), t };
};

function boundsOf(plan: FloorPlan): HeatmapBounds | null {
  if (plan.project_units_per_meter !== 10 || plan.boundary.length < 3 || plan.boundary.some(point => !finite(point.x) || !finite(point.y))) return null;
  const xs = plan.boundary.map(point => point.x), ys = plan.boundary.map(point => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const width = maxX - minX, height = maxY - minY;
  return width > 0 && height > 0 ? { minX, maxX, minY, maxY, width, height } : null;
}

export function heatmapValid(value: Heatmap): boolean {
  return finite(value.cell_size) && value.cell_size > 0 && Array.isArray(value.cells) && value.cells.length > 0 && value.cells.every(cell =>
    Array.isArray(cell) && cell.length === 3 && cell.every(finite) && cell[2] >= 0);
}

function gridSize(bounds: HeatmapBounds) {
  const scale = Math.min(HEATMAP.pixelsPerUnit, HEATMAP.maxResolution / Math.max(bounds.width, bounds.height));
  return {
    width: Math.max(HEATMAP.minResolution, Math.ceil(bounds.width * scale)),
    height: Math.max(HEATMAP.minResolution, Math.ceil(bounds.height * scale)),
  };
}

function retainedWalls(plan: FloorPlan): { wall: Wall; thickness: number }[] {
  const rooms = new Map(plan.rooms.map(room => [room.id, room]));
  return plan.walls.flatMap(wall => {
    if (distance(wall.start, wall.end) < 0.001) return [];
    const adjacent = wall.room_ids.map(id => rooms.get(id));
    if (wall.kind === "exterior" && adjacent.length && adjacent.every(room => room?.room_type === "veranda")) return [];
    if (wall.kind === "exterior" && adjacent.length && adjacent.every(room => room?.room_type === "garage") &&
        (wall.exterior_side === "south" || (wall.exterior_side == null && Math.abs(wall.start.y - wall.end.y) < 0.001 && adjacent.every(room => room && Math.abs(wall.start.y - Math.min(...room.boundary.map(point => point.y))) < 0.001)))) return [];
    const exposed = wall.kind === "exterior" || (adjacent.some(room => room?.room_type === "veranda") && adjacent.some(room => room && room.room_type !== "veranda"));
    return [{ wall, thickness: exposed ? HEATMAP.wallExteriorThickness : HEATMAP.wallInteriorThickness }];
  });
}

function drawPolygon(context: CanvasRenderingContext2D, points: readonly Point[], bounds: HeatmapBounds, width: number, height: number) {
  if (points.length < 3) return;
  context.beginPath();
  points.forEach((point, index) => {
    const x = (point.x - bounds.minX) / bounds.width * width;
    const y = (bounds.maxY - point.y) / bounds.height * height;
    if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
  });
  context.closePath(); context.fill();
}

function drawWall(context: CanvasRenderingContext2D, wall: Wall, thickness: number, bounds: HeatmapBounds, width: number, height: number, composite: GlobalCompositeOperation) {
  const x1 = (wall.start.x - bounds.minX) / bounds.width * width, y1 = (bounds.maxY - wall.start.y) / bounds.height * height;
  const x2 = (wall.end.x - bounds.minX) / bounds.width * width, y2 = (bounds.maxY - wall.end.y) / bounds.height * height;
  const scale = Math.min(width / bounds.width, height / bounds.height);
  context.globalCompositeOperation = composite; context.strokeStyle = "#fff";
  context.lineWidth = (thickness + HEATMAP.wallClearance * 2) * scale;
  context.lineCap = "square"; context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke();
  context.globalCompositeOperation = "source-over";
}

function drawDoorPassages(context: CanvasRenderingContext2D, doors: readonly Opening[], walls: readonly { wall: Wall; thickness: number }[], bounds: HeatmapBounds, width: number, height: number) {
  const scaleX = width / bounds.width, scaleY = height / bounds.height;
  for (const door of doors) {
    if (door.opening_type !== "door" || distance(door.start, door.end) < 0.01) continue;
    const midpoint = { x: (door.start.x + door.end.x) / 2, y: (door.start.y + door.end.y) / 2 };
    for (const { wall, thickness } of walls) {
      const start = pointSegmentDistance(door.start, wall.start, wall.end), end = pointSegmentDistance(door.end, wall.start, wall.end);
      if (start.distance > 0.3 || end.distance > 0.3 || pointSegmentDistance(midpoint, wall.start, wall.end).distance > 0.3) continue;
      const half = thickness / 2 + HEATMAP.wallClearance;
      const nx = -(wall.end.y - wall.start.y) / distance(wall.start, wall.end), ny = (wall.end.x - wall.start.x) / distance(wall.start, wall.end);
      const corners = [
        { x: door.start.x + nx * half, y: door.start.y + ny * half },
        { x: door.end.x + nx * half, y: door.end.y + ny * half },
        { x: door.end.x - nx * half, y: door.end.y - ny * half },
        { x: door.start.x - nx * half, y: door.start.y - ny * half },
      ];
      context.fillStyle = "#fff"; context.beginPath();
      corners.forEach((point, index) => {
        const x = (point.x - bounds.minX) * scaleX, y = (bounds.maxY - point.y) * scaleY;
        if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
      });
      context.closePath(); context.fill();
    }
  }
}

function buildMask(plan: FloorPlan, bounds: HeatmapBounds, width: number, height: number) {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) { canvas.width = 0; canvas.height = 0; return null; }
  context.fillStyle = "#fff";
  for (const room of plan.rooms) drawPolygon(context, room.boundary, bounds, width, height);
  const walls = retainedWalls(plan);
  for (const { wall, thickness } of walls) drawWall(context, wall, thickness, bounds, width, height, "destination-out");

  // Door openings reconnect the erased wall strips. Clip restored doorway pixels to the plan footprint.
  const floor = document.createElement("canvas"); floor.width = width; floor.height = height;
  const floorContext = floor.getContext("2d");
  if (floorContext) {
    floorContext.fillStyle = "#fff";
    for (const room of plan.rooms) drawPolygon(floorContext, room.boundary, bounds, width, height);
    const doors = document.createElement("canvas"); doors.width = width; doors.height = height;
    const doorContext = doors.getContext("2d");
    if (doorContext) {
      drawDoorPassages(doorContext, plan.openings, walls, bounds, width, height);
      doorContext.globalCompositeOperation = "destination-in"; doorContext.drawImage(floor, 0, 0); doorContext.globalCompositeOperation = "source-over";
      context.drawImage(doors, 0, 0);
    }
    doors.width = 0; doors.height = 0;
  }
  floor.width = 0; floor.height = 0;
  const image = context.getImageData(0, 0, width, height), alpha = new Uint8Array(width * height);
  for (let index = 0; index < alpha.length; index++) alpha[index] = image.data[index * 4 + 3];
  canvas.width = 0; canvas.height = 0;
  return alpha;
}

export function buildHeatmapDensity(heatmap: Heatmap, bounds: HeatmapBounds, width: number, height: number) {
  const values = new Float32Array(width * height), scaleX = width / bounds.width, scaleY = height / bounds.height;
  const kernel = Math.max(HEATMAP.smoothingRadiusUnits, heatmap.cell_size / 2), radiusX = kernel * scaleX, radiusY = kernel * scaleY;
  let maximum = 0;
  for (const [, , value] of heatmap.cells) maximum = Math.max(maximum, value);
  if (maximum <= 0) return null;
  for (const [x, y, value] of heatmap.cells) {
    if (value <= 0 || x < bounds.minX - kernel || x > bounds.maxX + kernel || y < bounds.minY - kernel || y > bounds.maxY + kernel) continue;
    const cx = (x - bounds.minX) * scaleX, cy = (bounds.maxY - y) * scaleY;
    const x0 = Math.max(0, Math.floor(cx - radiusX)), x1 = Math.min(width - 1, Math.ceil(cx + radiusX));
    const y0 = Math.max(0, Math.floor(cy - radiusY)), y1 = Math.min(height - 1, Math.ceil(cy + radiusY));
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const dx = (px - cx) / Math.max(radiusX, 1), dy = (py - cy) / Math.max(radiusY, 1), squared = dx * dx + dy * dy;
      if (squared > 1) continue;
      const influence = value / maximum * Math.exp(-3.3 * squared);
      const index = py * width + px;
      values[index] += influence;
    }
  }
  let fieldMaximum = 0;
  for (const value of values) fieldMaximum = Math.max(fieldMaximum, value);
  if (!fieldMaximum) return null;
  for (let index = 0; index < values.length; index++) values[index] = Math.pow(values[index] / fieldMaximum, 0.88);
  return values;
}

function palette(appearance: CanvasAppearance) {
  return HEATMAP.ramp.map(name => {
    const color = new THREE.Color(visualizationColor(name, appearance));
    const value = color.getHex(THREE.SRGBColorSpace);
    return [value >> 16 & 255, value >> 8 & 255, value & 255] as const;
  });
}

function colorAt(value: number, colors: ReturnType<typeof palette>) {
  const scaled = value * (colors.length - 1), index = Math.min(colors.length - 2, Math.floor(scaled)), amount = scaled - index;
  return [0, 1, 2].map(channel => Math.round(colors[index][channel] + (colors[index + 1][channel] - colors[index][channel]) * amount));
}

export class TrafficHeatmapOverlay {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private volumeMeshes: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private threeDimensional = false;
  private canvas: HTMLCanvasElement | null = null;
  private field: RenderedField | null = null;
  private heatmapRef: Heatmap | null = null;
  private planRef: FloorPlan | null = null;
  private appearance: CanvasAppearance = "light";
  private visible = false;

  constructor() { this.group.name = "traffic-heatmap"; this.group.visible = false; }

  setHeatmap(heatmap: Heatmap | null, plan: FloorPlan, appearance: CanvasAppearance) {
    if (!heatmap || !heatmapValid(heatmap)) { this.clear(); return; }
    if (heatmap === this.heatmapRef && plan === this.planRef) { this.setAppearance(appearance); return; }
    const bounds = boundsOf(plan);
    if (!bounds) { this.clear(); return; }
    const size = gridSize(bounds), mask = buildMask(plan, bounds, size.width, size.height), density = buildHeatmapDensity(heatmap, bounds, size.width, size.height);
    if (!mask || !density) { this.clear(); return; }
    this.clear();
    const canvas = document.createElement("canvas"); canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) { canvas.width = 0; canvas.height = 0; return; }
    this.canvas = canvas; this.field = { width: size.width, height: size.height, density, mask };
    this.heatmapRef = heatmap; this.planRef = plan; this.appearance = appearance;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true;
    const geometry = new THREE.PlaneGeometry(bounds.width, bounds.height);
    const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: HEATMAP.surfaceOpacity, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const plane = new THREE.Mesh(geometry, material);
    plane.rotation.x = -Math.PI / 2; plane.position.set((bounds.minX + bounds.maxX) / 2, HEATMAP.elevation, -(bounds.minY + bounds.maxY) / 2);
    plane.name = "traffic-density-field"; plane.userData.analyticalOverlay = "traffic-heatmap";
    this.mesh = plane; this.group.add(plane);
    for (let index = 0; index < HEATMAP.volumeLayers; index++) {
      const heightRatio = (index + 1) / HEATMAP.volumeLayers;
      const layerMaterial = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: HEATMAP.volumeOpacity * Math.exp(-HEATMAP.volumeVerticalFalloff * heightRatio),
        depthTest: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const layer = new THREE.Mesh(geometry, layerMaterial);
      layer.rotation.x = -Math.PI / 2;
      layer.position.set((bounds.minX + bounds.maxX) / 2, HEATMAP.elevation + HEATMAP.volumeHeight * heightRatio, -(bounds.minY + bounds.maxY) / 2);
      layer.name = `traffic-density-volume-${index + 1}`;
      layer.userData.analyticalOverlay = "traffic-heatmap-volume";
      layer.visible = this.threeDimensional;
      this.volumeMeshes.push(layer);
      this.group.add(layer);
    }
    this.colorize(context, texture);
    this.group.visible = this.visible;
  }

  setAppearance(appearance: CanvasAppearance) {
    if (appearance === this.appearance || !this.field || !this.canvas || !this.mesh) return;
    const context = this.canvas.getContext("2d");
    if (!context) return;
    this.appearance = appearance;
    this.colorize(context, this.mesh.material.map!);
  }

  setVisible(visible: boolean) { this.visible = visible; this.group.visible = visible && !!this.mesh; }

  setThreeDimensional(enabled: boolean, progress = enabled ? 1 : 0) {
    this.threeDimensional = enabled;
    const amount = THREE.MathUtils.clamp(progress, 0, 1);
    this.volumeMeshes.forEach((layer, index) => {
      layer.visible = enabled && amount > 0;
      layer.material.opacity = HEATMAP.volumeOpacity * Math.exp(-HEATMAP.volumeVerticalFalloff * ((index + 1) / HEATMAP.volumeLayers)) * amount;
    });
  }

  clear() {
    if (this.mesh) {
      this.group.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.map?.dispose(); this.mesh.material.dispose(); this.mesh = null;
    }
    for (const layer of this.volumeMeshes) { this.group.remove(layer); layer.material.dispose(); }
    this.volumeMeshes = [];
    if (this.canvas) { this.canvas.width = 0; this.canvas.height = 0; this.canvas = null; }
    this.field = null; this.heatmapRef = null; this.planRef = null; this.group.visible = false;
  }

  dispose() { this.clear(); this.group.removeFromParent(); }

  private colorize(context: CanvasRenderingContext2D, texture: THREE.Texture) {
    const field = this.field;
    if (!field) return;
    const image = context.createImageData(field.width, field.height), colors = palette(this.appearance), threshold = HEATMAP.transparentBelow;
    for (let index = 0; index < field.density.length; index++) {
      const density = field.density[index], mask = field.mask[index] / 255;
      if (density <= threshold || !mask) continue;
      const value = Math.max(0, (density - threshold) / (1 - threshold));
      const eased = value * value * (3 - 2 * value);
      const [red, green, blue] = colorAt(Math.pow(value, 0.78), colors), offset = index * 4;
      image.data[offset] = red; image.data[offset + 1] = green; image.data[offset + 2] = blue;
      image.data[offset + 3] = Math.round(255 * mask * Math.pow(eased, HEATMAP.alphaFalloff));
    }
    context.putImageData(image, 0, 0); texture.needsUpdate = true;
  }
}
