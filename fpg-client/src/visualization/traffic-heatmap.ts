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
  volumeHeight: 12,
  maxSlices: 16,
  volumeVerticalFalloff: 3,
  volumeGrazingCosine: 0.35,
  wallClearance: 0.3,
  wallExteriorThickness: 1.8,
  wallInteriorThickness: 1.05,
  ramp: ["heatmap-low", "heatmap-teal", "heatmap-green", "heatmap-amber", "heatmap-high"],
} as const;
const HEATMAP = HEATMAP_PRESENTATION;

type Heatmap = NonNullable<TrafficVisualization["heatmap"]>;
export type HeatmapBounds = { minX: number; maxX: number; minY: number; maxY: number; width: number; height: number };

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

const vertexShader = `
  attribute float volumeSlice;
  attribute float layerHeight;
  varying vec3 fieldPosition;
  varying float slice;
  varying float normalizedHeight;
  uniform float height;
  void main() {
    slice = volumeSlice;
    normalizedHeight = layerHeight;
    fieldPosition = position;
    fieldPosition.y += layerHeight * height;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(fieldPosition, 1.0);
  }
`;

const fragmentShader = `
  uniform sampler2D field;
  uniform vec4 footprint;
  uniform vec3 ramp[${HEATMAP.ramp.length}];
  uniform vec3 viewDirection;
  uniform vec3 localEye;
  uniform float height;
  uniform float spacing;
  uniform float progress;
  varying vec3 fieldPosition;
  varying float slice;
  varying float normalizedHeight;
  void main() {
    // Raster rows run from architectural +Y to -Y, or Three.js -Z to +Z.
    vec2 uv = (fieldPosition.xz - footprint.xy) / footprint.zw;
    vec2 sampleValue = texture2D(field, uv).rg;
    float value = clamp((sampleValue.r - ${HEATMAP.transparentBelow}) / (1.0 - ${HEATMAP.transparentBelow}), 0.0, 1.0);
    if (value <= 0.0 || sampleValue.g <= 0.0) discard;
    float coverage = sampleValue.g * pow(smoothstep(0.0, 1.0, value), ${HEATMAP.alphaFalloff});
    float surfaceAlpha = coverage * ${HEATMAP.surfaceOpacity};
    float opticalDepth = -log(1.0 - surfaceAlpha);
    float alpha = surfaceAlpha;
    if (slice > 0.5) {
      // Weak concentrations fade lower; dense traffic keeps a taller, softly fading column.
      float effectiveHeight = mix(0.22, 1.0, smoothstep(0.035, 0.7, value));
      float y = normalizedHeight / effectiveHeight;
      float falloff = y * exp(-${HEATMAP.volumeVerticalFalloff.toFixed(1)} * y);
      vec3 ray = isOrthographic ? viewDirection : normalize(fieldPosition - localEye);
      // Compensate for the ray crossing horizontal layers and temper grazing-angle buildup.
      float path = spacing / max(abs(ray.y), ${HEATMAP.volumeGrazingCosine});
      float k = ${HEATMAP.volumeVerticalFalloff.toFixed(1)};
      float profileIntegral = effectiveHeight * effectiveHeight / (k * k) * (1.0 - (1.0 + k / effectiveHeight) * exp(-k / effectiveHeight));
      alpha = 1.0 - exp(-opticalDepth * falloff * path / max(height * profileIntegral, 0.0001));
    } else if (progress > 0.0) {
      // Crossfade optical depth so the two contributions compose without a bright seam.
      alpha = 1.0 - exp(-opticalDepth * (1.0 - progress));
    }
    float colorIndex = pow(value, 0.78) * ${HEATMAP.ramp.length - 1}.0;
    int lower = min(int(colorIndex), ${HEATMAP.ramp.length - 2});
    vec3 srgb = mix(ramp[lower], ramp[lower + 1], colorIndex - float(lower));
    gl_FragColor = vec4(sRGBTransferEOTF(vec4(srgb, 1.0)).rgb, alpha);
    #include <colorspace_fragment>
  }
`;

const surfaceVertices = 6;
const verticesPerSlice = 6;

export class TrafficHeatmapOverlay {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private texture: THREE.DataTexture | null = null;
  private heatmapRef: Heatmap | null = null;
  private planRef: FloorPlan | null = null;
  private appearance: CanvasAppearance = "light";
  private visible = false;
  private readonly inverseWorld = new THREE.Matrix4();
  private readonly direction = new THREE.Vector3();

  constructor() {
    this.group.name = "traffic-heatmap";
    this.group.visible = false;
  }

  setHeatmap(heatmap: Heatmap | null, plan: FloorPlan, appearance: CanvasAppearance) {
    if (!heatmap || !heatmapValid(heatmap)) { this.clear(); return; }
    if (heatmap === this.heatmapRef && plan === this.planRef) { this.setAppearance(appearance); return; }
    const bounds = boundsOf(plan);
    if (!bounds) { this.clear(); return; }
    const { width, height } = gridSize(bounds);
    const density = buildHeatmapDensity(heatmap, bounds, width, height);
    const mask = density && buildMask(plan, bounds, width, height);
    this.clear();
    if (!density || !mask) return;

    const pixels = new Uint8Array(density.length * 2);
    for (let index = 0; index < density.length; index++) {
      pixels[index * 2] = Math.round(density[index] * 255);
      pixels[index * 2 + 1] = mask[index];
    }
    const field = new THREE.DataTexture(pixels, width, height, THREE.RGFormat);
    field.magFilter = THREE.LinearFilter;
    field.minFilter = THREE.LinearMipmapLinearFilter;
    field.generateMipmaps = true;
    field.needsUpdate = true;

    const vertexCount = surfaceVertices + HEATMAP.maxSlices * verticesPerSlice;
    const position = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3).setUsage(THREE.StaticDrawUsage);
    const slices = new Float32Array(vertexCount);
    const layerHeights = new Float32Array(vertexCount);
    const { minX, maxX, minY, maxY } = bounds;
    const floor = HEATMAP.elevation;
    position.setXYZ(0, minX, floor, -maxY);
    position.setXYZ(1, minX, floor, -minY);
    position.setXYZ(2, maxX, floor, -minY);
    position.setXYZ(3, minX, floor, -maxY);
    position.setXYZ(4, maxX, floor, -minY);
    position.setXYZ(5, maxX, floor, -maxY);
    for (let layer = 0; layer < HEATMAP.maxSlices; layer++) {
      const y = (layer + 0.5) / HEATMAP.maxSlices;
      const start = surfaceVertices + layer * verticesPerSlice;
      const corners = [[minX, -maxY], [minX, -minY], [maxX, -minY], [minX, -maxY], [maxX, -minY], [maxX, -maxY]];
      for (let index = 0; index < verticesPerSlice; index++) {
        position.setXYZ(start + index, corners[index][0], floor, corners[index][1]);
        slices[start + index] = 1;
        layerHeights[start + index] = y;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", position);
    geometry.setAttribute("volumeSlice", new THREE.BufferAttribute(slices, 1));
    geometry.setAttribute("layerHeight", new THREE.BufferAttribute(layerHeights, 1));
    geometry.setDrawRange(0, surfaceVertices);
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(minX, floor, -maxY), new THREE.Vector3(maxX, floor + HEATMAP.volumeHeight, -minY));
    geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());

    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        field: { value: field },
        footprint: { value: new THREE.Vector4(minX, -maxY, bounds.width, bounds.height) },
        ramp: { value: HEATMAP.ramp.map(() => new THREE.Color()) },
        viewDirection: { value: new THREE.Vector3() },
        localEye: { value: new THREE.Vector3() },
        height: { value: 0 },
        spacing: { value: 0 },
        progress: { value: 0 },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "traffic-density-field";
    mesh.userData.analyticalOverlay = "traffic-heatmap";
    mesh.renderOrder = -1; // Composite below the walking routes.
    this.mesh = mesh;
    this.texture = field;
    this.heatmapRef = heatmap;
    this.planRef = plan;
    this.updatePalette(appearance);
    this.group.add(mesh);
    this.group.visible = this.visible;
  }

  setAppearance(appearance: CanvasAppearance) {
    if (appearance !== this.appearance) this.updatePalette(appearance);
  }

  private updatePalette(appearance: CanvasAppearance) {
    this.appearance = appearance;
    const ramp = this.mesh?.material.uniforms.ramp.value as THREE.Color[] | undefined;
    ramp?.forEach((color, index) => {
      color.set(visualizationColor(HEATMAP.ramp[index], appearance)).getRGB(color, THREE.SRGBColorSpace);
    });
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.group.visible = visible && !!this.mesh;
  }

  updatePresentation(camera: THREE.Camera, progress: number) {
    const mesh = this.mesh;
    if (!this.group.visible || !mesh) return;
    const { geometry, material: { uniforms } } = mesh;
    const amount = THREE.MathUtils.clamp(progress, 0, 1);
    const height = amount * HEATMAP.volumeHeight;
    const heightChanged = amount !== uniforms.progress.value;
    if (heightChanged) {
      uniforms.progress.value = amount;
      uniforms.height.value = height;
      const volumeVertices = HEATMAP.maxSlices * verticesPerSlice;
      geometry.setDrawRange(amount === 0 ? 0 : (amount === 1 ? surfaceVertices : 0), amount === 0 ? surfaceVertices : volumeVertices + (amount < 1 ? surfaceVertices : 0));
    }
    this.group.updateWorldMatrix(true, false);
    this.inverseWorld.copy(this.group.matrixWorld).invert();
    camera.getWorldDirection(this.direction).transformDirection(this.inverseWorld);
    uniforms.viewDirection.value.copy(this.direction);
    if (camera instanceof THREE.PerspectiveCamera) {
      uniforms.localEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverseWorld);
    }
    uniforms.spacing.value = height / HEATMAP.maxSlices;
  }

  clear() {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
      this.mesh = null;
    }
    this.texture?.dispose();
    this.texture = null;
    this.heatmapRef = null;
    this.planRef = null;
    this.group.visible = false;
  }

  dispose() {
    this.clear();
    this.group.removeFromParent();
  }
}
