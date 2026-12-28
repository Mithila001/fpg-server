import * as THREE from "three";
import type { VentilationFieldRegion, VentilationMetric, VentilationTransition } from "../generation/ventilation-evaluation";
import type { FloorPlan, Point } from "./floor-plan";
import { visualizationColor, type CanvasAppearance } from "./colors";
import { openingsOnWall, WALL_THICKNESS } from "./wall-openings";

const RANGES: Record<VentilationMetric, [number, number]> = {
  quality: [0, 100], reliability: [0, 100], age_based_ach: [0, 10], total_ach: [0, 10], direct_outdoor_ach: [0, 10],
};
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
function openingBlendRadius(region: VentilationFieldRegion, other: VentilationFieldRegion, edge: VentilationTransition) {
  const span = Math.hypot(edge.points[1].x - edge.points[0].x, edge.points[1].y - edge.points[0].y);
  const dimensions = (points: Point[]) => {
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  };
  const clearance = Math.min(dimensions(region.points), dimensions(other.points));
  return Math.max(2, Math.min(12, Math.max(5, span * 1.8), clearance * .6));
}
function fieldValue(region: VentilationFieldRegion, metric: VentilationMetric) {
  const value = region.values[metric];
  if (finite(value)) return value;
  if (region.states?.[metric] === "stagnant") return 0;
  if (region.states?.[metric] === "unbounded") return RANGES[metric][1];
  return null;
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
  const baseValue = fieldValue(region, metric);
  if (!finite(baseValue)) return null;
  let weightedNeighbor = 0, totalWeight = 0;
  for (const edge of links.get(region.id) ?? []) {
    const otherId = edge.start === region.id ? edge.end : edge.end === region.id ? edge.start : null;
    if (!otherId) continue;
    const other = byId.get(otherId);
    const otherValue = other ? fieldValue(other, metric) : null;
    if (!finite(otherValue)) continue;
    const radius = openingBlendRadius(region, byId.get(otherId)!, edge);
    const distance = segmentDistance(p, edge.points);
    if (distance < radius) {
      const t = 1 - distance / radius;
      const weight = .5 * t * t * (3 - 2 * t);
      weightedNeighbor += otherValue * weight;
      totalWeight += weight;
    }
  }
  const blend = Math.min(.5, totalWeight);
  return baseValue * (1 - blend) + (totalWeight ? weightedNeighbor / totalWeight : baseValue) * blend;
}
function colorAt(value: number, metric: VentilationMetric, appearance: CanvasAppearance) {
  const [min, max] = RANGES[metric], t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const scaled = t * (ramp.length - 1), index = Math.min(ramp.length - 2, Math.floor(scaled));
  return new THREE.Color(visualizationColor(ramp[index], appearance)).lerp(new THREE.Color(visualizationColor(ramp[index + 1], appearance)), scaled - index);
}

const SLICE_COUNT = 96;
const FLOOR = .17;
const vertexShader = `
  attribute float layerHeight;
  attribute float volumeSlice;
  uniform float height;
  varying vec3 fieldPosition;
  varying float layer;
  varying float slice;
  void main() {
    layer = layerHeight; slice = volumeSlice;
    fieldPosition = position + vec3(0.0, layerHeight * height, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(fieldPosition, 1.0);
  }
`;
const fragmentShader = `
  uniform sampler2D field;
  uniform sampler2D blendedField;
  uniform sampler2D openingHeads;
  uniform vec4 footprint;
  uniform vec3 viewDirection;
  uniform vec3 localEye;
  uniform float opacity;
  uniform float progress;
  uniform float height;
  varying vec3 fieldPosition;
  varying float layer;
  varying float slice;
  void main() {
    vec2 uv = (fieldPosition.xz - footprint.xy) / footprint.zw;
    vec4 base = texture2D(field, uv);
    vec4 blended = texture2D(blendedField, uv);
    if (max(base.a, blended.a) < 0.001) discard;
    // Head and colours are stored premultiplied by coverage for filtered edges.
    float head = texture2D(openingHeads, uv).r / max(blended.a, 0.001) * 40.0;
    float throughOpening = 1.0 - smoothstep(head - 0.15, head, fieldPosition.y);
    float openingVisibility = slice < 0.5 ? 1.0 : throughOpening;
    float coverage = mix(base.a, blended.a, openingVisibility);
    if (coverage < 0.001) discard;
    vec3 rgb = mix(base.rgb, blended.rgb, openingVisibility) / coverage;
    float opticalDepth = -log(max(1.0 - opacity * coverage, 0.001));
    float alpha;
    if (slice < 0.5) {
      alpha = 1.0 - exp(-opticalDepth * (1.0 - progress));
    } else {
      vec3 ray = isOrthographic ? viewDirection : normalize(fieldPosition - localEye);
      float profile = smoothstep(0.0, 0.12, layer) * (1.0 - smoothstep(0.85, 1.0, layer));
      alpha = 1.0 - exp(-opticalDepth * progress * profile / (0.865 * float(${SLICE_COUNT}) * max(abs(ray.y), 0.35)));
    }
    gl_FragColor = vec4(sRGBTransferEOTF(vec4(rgb, 1.0)).rgb, alpha);
    #include <colorspace_fragment>
  }
`;

export class VentilationHeatmapOverlay {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private textures: THREE.DataTexture[] = [];
  private key = "";
  private geometryKey = "";
  private readonly inverseWorld = new THREE.Matrix4();
  private readonly direction = new THREE.Vector3();
  private readonly render: () => void;
  constructor(render: () => void) { this.render = render; this.group.visible = false; this.group.name = "ventilation-heatmap"; }
  setVisible(value: boolean) { this.group.visible = value; this.render(); }
  clear() {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh = null; }
    for (const texture of this.textures) texture.dispose();
    this.textures = []; this.key = ""; this.geometryKey = ""; this.render();
  }
  setField(regions: VentilationFieldRegion[], transitions: VentilationTransition[], metric: VentilationMetric, plan: FloorPlan, appearance: CanvasAppearance, opacity: number) {
    const key = JSON.stringify([regions, transitions, metric, plan.boundary, plan.walls, plan.openings, plan.rooms, appearance]);
    if (key !== this.key) {
      if (plan.project_units_per_meter !== 10 || plan.boundary.length < 3 || !regions.length) { this.clear(); return; }
      const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const width = maxX - minX, depth = maxY - minY;
      if (!(width > 0 && depth > 0) || ![...xs, ...ys].every(finite)) { this.clear(); return; }
      const scale = Math.min(4, 1024 / Math.max(width, depth));
      const cols = Math.max(32, Math.ceil(width * scale)), rows = Math.max(32, Math.ceil(depth * scale));
      const buffers = [new Uint8Array(cols * rows * 4), new Uint8Array(cols * rows * 4)];
      const heads = new Uint8Array(cols * rows);
      const unavailable = new THREE.Color(visualizationColor("ventilation-unavailable", appearance));
      const links = buildFieldLinks(transitions), byId = new Map(regions.map(region => [region.id, region]));
      const noLinks: FieldLinks = new Map();
      const roomTypes = new Map(plan.rooms.map(room => [room.id, room.room_type]));
      const passages = transitions.flatMap(edge => {
        const opening = plan.openings.find(item => item.id === edge.openingId);
        if (!opening) return [];
        return plan.walls.flatMap(wall => {
          const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
          if (length < .001) return [];
          const types = wall.room_ids.map(id => roomTypes.get(id));
          const exposed = wall.kind === "exterior" || (types.includes("veranda") && types.some(type => type && type !== "veranda"));
          const thickness = exposed ? WALL_THICKNESS.exterior : WALL_THICKNESS.interior;
          return openingsOnWall(wall, [opening]).map(interval => ({ edge, wall, length, thickness, start: interval.start, end: interval.end }));
        });
      });
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const p = { x: minX + (col + .5) * width / cols, y: maxY - (row + .5) * depth / rows };
        if (!inside(p, plan.boundary)) continue;
        const values = [sampleVentilationField(regions, transitions, metric, p, noLinks, byId), sampleVentilationField(regions, transitions, metric, p, links, byId)];
        // Bridge only the actual passage strip between two evaluated regions.
        const strip = values[0] === undefined ? passages.find(({ edge, wall, length, thickness, start, end }) => {
          const ux = (wall.end.x-wall.start.x)/length, uy = (wall.end.y-wall.start.y)/length;
          const dx = p.x-wall.start.x, dy = p.y-wall.start.y, along = dx*ux+dy*uy, across = Math.abs(dx*uy-dy*ux);
          return along >= start && along <= end && across <= thickness/2 && fieldValue(byId.get(edge.start)!, metric) !== null && fieldValue(byId.get(edge.end)!, metric) !== null;
        }) : undefined;
        const passage = strip?.edge;
        if (passage) values[1] = (fieldValue(byId.get(passage.start)!, metric)! + fieldValue(byId.get(passage.end)!, metric)!) / 2;
        for (let i = 0; i < 2; i++) {
          const value = values[i]; if (value === undefined) continue;
          const color = finite(value) ? colorAt(value, metric, appearance) : unavailable;
          const index = (row * cols + col) * 4, bytes = buffers[i];
          bytes[index] = Math.round(color.r * 255); bytes[index + 1] = Math.round(color.g * 255); bytes[index + 2] = Math.round(color.b * 255); bytes[index + 3] = 255;
          if (i === 1) {
            const region = regions.find(candidate => inside(p, candidate.points));
            const nearby = passage ? [passage] : region && (links.get(region.id) ?? []).filter(edge => {
              const otherId = edge.start === region.id ? edge.end : edge.start;
              const other = byId.get(otherId);
              return !!other && segmentDistance(p, edge.points) < openingBlendRadius(region, other, edge);
            });
            let head = 22;
            for (const edge of nearby || []) {
              if (edge.kind === "hallway") { head = 40; break; }
              if (edge.kind === "arch") {
                const [a,b] = edge.points, dx = b.x-a.x, dy = b.y-a.y, width = Math.hypot(dx,dy), radius = Math.min(width / 2, 22);
                const along = width ? Math.max(0, Math.min(width, ((p.x-a.x)*dx+(p.y-a.y)*dy)/width)) : 0;
                head = Math.max(0, 22-radius + Math.sqrt(Math.max(0, radius*radius-(along-width/2)**2)));
              }
            }
            heads[row * cols + col] = Math.round(head / 40 * 255);
          }
        }
      }
      const textures = buffers.map(bytes => {
        const texture = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
        texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true; return texture;
      });
      const headTexture = new THREE.DataTexture(heads, cols, rows, THREE.RedFormat);
      headTexture.magFilter = THREE.LinearFilter; headTexture.minFilter = THREE.LinearFilter; headTexture.needsUpdate = true;
      textures.push(headTexture);
      const geometryKey = JSON.stringify([minX, maxX, minY, maxY]);
      if (this.mesh && this.geometryKey === geometryKey) {
        for (const texture of this.textures) texture.dispose();
        this.textures = textures;
        const uniforms = this.mesh.material.uniforms;
        uniforms.field.value = textures[0]; uniforms.blendedField.value = textures[1]; uniforms.openingHeads.value = textures[2];
        uniforms.opacity.value = opacity;
        this.key = key; this.render(); return;
      }
      this.clear();
      this.textures = textures; this.geometryKey = geometryKey;
      const positions: number[] = [], slices: number[] = [], layers: number[] = [];
      const corners = [[minX,-maxY],[minX,-minY],[maxX,-minY],[minX,-maxY],[maxX,-minY],[maxX,-maxY]];
      for (let layer = -1; layer < SLICE_COUNT; layer++) for (const [x,z] of corners) {
        positions.push(x, FLOOR, z); slices.push(layer < 0 ? 0 : 1); layers.push(layer < 0 ? 0 : (layer + .5) / SLICE_COUNT);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("volumeSlice", new THREE.Float32BufferAttribute(slices, 1));
      geometry.setAttribute("layerHeight", new THREE.Float32BufferAttribute(layers, 1));
      // Shader displacement can reach the maximum architectural construction height.
      geometry.boundingBox = new THREE.Box3(new THREE.Vector3(minX, FLOOR, -maxY), new THREE.Vector3(maxX, 40, -minY));
      geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
      const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, uniforms: {
        field: { value: this.textures[0] }, blendedField: { value: this.textures[1] }, openingHeads: { value: headTexture }, footprint: { value: new THREE.Vector4(minX, -maxY, width, depth) },
        viewDirection: { value: new THREE.Vector3() }, localEye: { value: new THREE.Vector3() }, opacity: { value: opacity }, progress: { value: 0 }, height: { value: 0 },
      } });
      this.mesh = new THREE.Mesh(geometry, material); this.mesh.name = "ventilation-field";
      this.mesh.renderOrder = -1; // Above floor shading and below routes and labels, like traffic.
      this.group.add(this.mesh); this.key = key;
    } else if (this.mesh) this.mesh.material.uniforms.opacity.value = opacity;
    this.render();
  }
  setPresentation(progress: number, visibleWallHeight: number, camera: THREE.Camera) {
    if (!this.mesh) return;
    const uniforms = this.mesh.material.uniforms;
    const amount = THREE.MathUtils.clamp(progress, 0, 1);
    uniforms.progress.value = amount;
    uniforms.height.value = Math.max(0, visibleWallHeight - FLOOR);
    this.mesh.geometry.setDrawRange(amount === 1 ? 6 : 0, amount === 0 ? 6 : SLICE_COUNT * 6 + (amount < 1 ? 6 : 0));
    this.group.updateWorldMatrix(true, false);
    this.inverseWorld.copy(this.group.matrixWorld).invert();
    camera.getWorldDirection(this.direction).transformDirection(this.inverseWorld);
    uniforms.viewDirection.value.copy(this.direction);
    uniforms.localEye.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverseWorld);
  }
  dispose() { this.clear(); this.group.removeFromParent(); }
}
