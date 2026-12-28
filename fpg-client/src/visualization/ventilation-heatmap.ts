import * as THREE from "three";
import type { VentilationFieldRegion, VentilationMetric, VentilationTransition } from "../generation/ventilation-evaluation";
import type { FloorPlan, Point } from "./floor-plan";
import { visualizationColor, type CanvasAppearance } from "./colors";

const RANGES: Record<VentilationMetric, [number, number]> = {
  quality: [0, 100], reliability: [0, 100], age_based_ach: [0, 10], total_ach: [0, 10], direct_outdoor_ach: [0, 10],
};
const OPENING_BLEND_RADIUS = 10;
const ramp = ["ventilation-poor", "ventilation-low", "ventilation-mid", "ventilation-good", "ventilation-high"];
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function inside(p: Point, points: Point[]) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
function segmentDistance(p: Point, [a, b]: [Point, Point]) {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
type FieldLinks = Map<string, VentilationTransition[]>;
function buildFieldLinks(transitions: VentilationTransition[]): FieldLinks {
  const links: FieldLinks = new Map();
  for (const transition of transitions) for (const id of [transition.start, transition.end]) links.set(id, [...(links.get(id) ?? []), transition]);
  return links;
}
export function sampleVentilationField(regions: VentilationFieldRegion[], transitions: VentilationTransition[], metric: VentilationMetric, p: Point, links = buildFieldLinks(transitions), byId = new Map(regions.map(item => [item.id, item]))): number | null | undefined {
  const region = regions.find(candidate => inside(p, candidate.points));
  if (!region) return undefined;
  let value = region.values[metric];
  if (!finite(value)) return null;
  for (const edge of links.get(region.id) ?? []) {
    const otherId = edge.start === region.id ? edge.end : edge.end === region.id ? edge.start : null;
    const otherValue = otherId ? byId.get(otherId)?.values[metric] : undefined;
    if (!finite(otherValue)) continue;
    const distance = segmentDistance(p, edge.points);
    if (distance < OPENING_BLEND_RADIUS) { const blend = (1 - distance / OPENING_BLEND_RADIUS) * .5; value = value * (1 - blend) + otherValue * blend; }
  }
  return value;
}
function colorAt(value: number, metric: VentilationMetric, appearance: CanvasAppearance) {
  const [min, max] = RANGES[metric], t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const scaled = t * (ramp.length - 1), index = Math.min(ramp.length - 2, Math.floor(scaled));
  return new THREE.Color(visualizationColor(ramp[index], appearance)).lerp(new THREE.Color(visualizationColor(ramp[index + 1], appearance)), scaled - index);
}

export class VentilationHeatmapOverlay {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private key = "";
  private readonly render: () => void;
  constructor(render: () => void) { this.render = render; this.group.visible = false; this.group.name = "ventilation-heatmap"; }
  setVisible(value: boolean) { this.group.visible = value; this.render(); }
  clear() {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.map?.dispose(); this.mesh.material.dispose(); this.mesh = null; }
    this.key = ""; this.render();
  }
  setField(regions: VentilationFieldRegion[], transitions: VentilationTransition[], metric: VentilationMetric, plan: FloorPlan, appearance: CanvasAppearance, opacity: number) {
    const key = JSON.stringify([regions, transitions, metric, plan.boundary, appearance]);
    if (key !== this.key) {
      this.clear();
      if (plan.project_units_per_meter !== 10 || plan.boundary.length < 3 || !regions.length) return;
      const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const width = maxX - minX, height = maxY - minY;
      if (!(width > 0 && height > 0) || ![...xs, ...ys].every(finite)) return;
      const cols = Math.min(512, Math.max(32, Math.ceil(width / 4))), rows = Math.min(512, Math.max(32, Math.ceil(height / 4)));
      const bytes = new Uint8Array(cols * rows * 4), unavailable = new THREE.Color(visualizationColor("ventilation-unavailable", appearance));
      const links = buildFieldLinks(transitions), byId = new Map(regions.map(region => [region.id, region]));
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const p = { x: minX + (col + .5) * width / cols, y: maxY - (row + .5) * height / rows };
        if (!inside(p, plan.boundary)) continue;
        const value = sampleVentilationField(regions, transitions, metric, p, links, byId);
        if (value === undefined) continue;
        const color = finite(value) ? colorAt(value, metric, appearance) : unavailable;
        const index = (row * cols + col) * 4;
        bytes[index] = Math.round(color.r * 255); bytes[index + 1] = Math.round(color.g * 255); bytes[index + 2] = Math.round(color.b * 255); bytes[index + 3] = 255;
      }
      const texture = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
      texture.colorSpace = THREE.SRGBColorSpace; texture.flipY = true; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.needsUpdate = true;
      const geometry = new THREE.PlaneGeometry(width, height);
      geometry.rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
      this.mesh = new THREE.Mesh(geometry, material); this.mesh.position.set((minX + maxX) / 2, .17, -(minY + maxY) / 2); this.mesh.name = "ventilation-field";
      this.group.add(this.mesh); this.key = key;
    } else if (this.mesh) this.mesh.material.opacity = opacity;
    this.render();
  }
  dispose() { this.clear(); }
}
