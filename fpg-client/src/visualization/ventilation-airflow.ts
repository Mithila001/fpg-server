import * as THREE from "three";
import type { VentilationVisualization } from "../generation/analytics-types";
import type { FloorPlan, Point } from "./floor-plan";
import { visualizationColor, type CanvasAppearance } from "./colors";

// Positions and flow amounts are presentation encodings, not air-velocity estimates.
type Analysis = NonNullable<VentilationVisualization["analysis"]>;
type Node = Analysis["nodes"][number];
type Connection = Analysis["connections"][number];
export type AirflowStream = {
  connectionId: string; sourceId: string; targetId: string; category: "inflow" | "internal" | "outflow";
  center: Point; normal: Point; tangent: Point; width: number; sourceDepth: number; targetDepth: number;
  sill: number; head: number; magnitude: number;
  lanes: { offset: number; width: number; sourceDepth: number; targetDepth: number }[];
};

const finitePoint = (p: Point | undefined): p is Point => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
function inside(point: Point, polygon: Point[]) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}
function exterior(node: Node | undefined, id: string) { return node?.kind === "exterior" || id.startsWith("exterior:"); }
function sideOf(node: Node | undefined, center: Point, normal: Point): number {
  const points = node?.geometry?.points;
  if (!Array.isArray(points) || points.length < 3 || !points.every(finitePoint)) return 0;
  // The analytical boundary may lie inside the drawn wall. Probe locally, never along a room-wide path.
  for (const distance of [.2, .6, 1.2, 2, 3]) {
    const left = inside({ x: center.x + normal.x * distance, y: center.y + normal.y * distance }, points);
    const right = inside({ x: center.x - normal.x * distance, y: center.y - normal.y * distance }, points);
    if (left !== right) return left ? 1 : -1;
  }
  return 0;
}
function depthIn(node: Node | undefined, center: Point, normal: Point, side: number) {
  const points = node?.geometry?.points;
  if (!points?.length) return 2.5;
  let entered = false, last = 0;
  for (let distance = .25; distance <= 4; distance += .25) {
    if (inside({ x: center.x + normal.x * side * distance, y: center.y + normal.y * side * distance }, points)) {
      entered = true; last = distance;
    } else if (entered) break;
  }
  return last;
}

export function prepareAirflowStreams(visualization: VentilationVisualization | null, direction: string | null, plan: FloorPlan): AirflowStream[] {
  const analysis = visualization?.analysis;
  const selected = direction && Array.isArray(analysis?.directions) ? analysis.directions.find(item => item?.wind_direction === direction) : undefined;
  if (!analysis || !Array.isArray(analysis.nodes) || !Array.isArray(analysis.connections) || !selected?.physical_metrics || !Array.isArray(selected.physical_metrics.airflows) || plan.project_units_per_meter !== 10 ||
      /failed|unavailable|invalid|stagnant/i.test(selected.status ?? "") ||
      /failed|unavailable|invalid|stagnant/i.test(selected.physical_metrics.status ?? "")) return [];
  const nodes = new Map(analysis.nodes.filter(node => node && typeof node.id === "string").map(node => [node.id, node]));
  const connections = new Map(analysis.connections.filter(connection => connection && typeof connection.id === "string").map(connection => [connection.id, connection]));
  const openings = new Map((Array.isArray(plan.openings) ? plan.openings : []).filter(opening => opening && typeof opening.id === "string").map(opening => [opening.id, opening]));
  let maximum = 0;
  for (const scenario of analysis.directions) for (const flow of Array.isArray(scenario?.physical_metrics?.airflows) ? scenario.physical_metrics.airflows : []) {
    if (flow && Number.isFinite(flow.airflow_m3_s)) maximum = Math.max(maximum, flow.airflow_m3_s);
  }
  // A stronger wind direction must not filter out the selected direction's streams.
  const selectedMaximum = selected.physical_metrics.airflows.reduce((peak, flow) =>
    flow && Number.isFinite(flow.airflow_m3_s) ? Math.max(peak, flow.airflow_m3_s) : peak, 0);
  const streams: AirflowStream[] = [];
  const seen = new Set<string>();
  for (const flow of selected.physical_metrics.airflows) {
    if (!flow || typeof flow !== "object") continue;
    const connection: Connection | undefined = connections.get(flow.connection_id);
    if (!connection || !Number.isFinite(flow.airflow_m3_s) || flow.airflow_m3_s <= 0 || flow.airflow_m3_s < selectedMaximum * .025 ||
        ![connection.start_node_id, connection.end_node_id].includes(flow.source_node_id) ||
        ![connection.start_node_id, connection.end_node_id].includes(flow.target_node_id) || flow.source_node_id === flow.target_node_id) continue;
    const opening = connection.opening_id ? openings.get(connection.opening_id) : undefined;
    // Do not animate a deleted/mismatched architectural opening.
    if (connection.opening_id && (!opening || (flow.opening_id && flow.opening_id !== opening.id))) continue;
    const geometry = opening ? [opening.start, opening.end] : connection.geometry;
    if (!geometry || !finitePoint(geometry[0]) || !finitePoint(geometry[1])) continue;
    const [a,b] = geometry, dx = b.x-a.x, dy = b.y-a.y, width = Math.hypot(dx,dy);
    if (!Number.isFinite(width) || width < .15) continue;
    const center = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }, tangent = { x:dx/width, y:dy/width }, normal = { x:-tangent.y, y:tangent.x };
    const source = nodes.get(flow.source_node_id), target = nodes.get(flow.target_node_id);
    const sourceExterior = exterior(source, flow.source_node_id), targetExterior = exterior(target, flow.target_node_id);
    if (sourceExterior && targetExterior) continue;
    let sourceSide = sideOf(source, center, normal), targetSide = sideOf(target, center, normal);
    if (sourceExterior && targetSide) sourceSide = -targetSide;
    if (targetExterior && sourceSide) targetSide = -sourceSide;
    if (!sourceSide || !targetSide || sourceSide === targetSide) continue;
    const sourceDepth = sourceExterior ? 2.5 : depthIn(source, center, normal, sourceSide);
    const targetDepth = targetExterior ? 2.5 : depthIn(target, center, normal, targetSide);
    if (sourceDepth < .25 || targetDepth < .25) continue;
    const laneCount = width >= 14 ? 2 : 1;
    const laneWidth = Math.min(.8, width / (laneCount * 2.8));
    const lanes: AirflowStream["lanes"] = [];
    for (let lane = 0; lane < laneCount; lane++) {
      const offset = laneCount === 1 ? 0 : (lane / (laneCount-1) - .5) * width * .55;
      let from = sourceDepth, to = targetDepth;
      for (const edge of [-1.32, 0, 1.32]) {
        const point = { x:center.x + tangent.x * (offset + edge*laneWidth), y:center.y + tangent.y * (offset + edge*laneWidth) };
        if (!sourceExterior) from = Math.min(from, sideOf(source, point, normal) === sourceSide ? depthIn(source, point, normal, sourceSide) : 0);
        if (!targetExterior) to = Math.min(to, sideOf(target, point, normal) === targetSide ? depthIn(target, point, normal, targetSide) : 0);
      }
      if (from >= .25 && to >= .25) lanes.push({ offset, width:laneWidth, sourceDepth:from, targetDepth:to });
    }
    if (!lanes.length) continue;
    const streamKey = `${connection.id}:${flow.source_node_id}:${flow.target_node_id}`;
    if (seen.has(streamKey)) continue;
    const window = opening?.opening_type === "window" || (!opening && /window/i.test(connection.category));
    const head = window ? 21 : connection.is_virtual ? 40 : 22;
    streams.push({ connectionId: connection.id, sourceId: flow.source_node_id, targetId: flow.target_node_id,
      category: sourceExterior ? "inflow" : targetExterior ? "outflow" : "internal", center,
      normal: {x:normal.x * targetSide, y:normal.y * targetSide}, tangent, width,
      sourceDepth, targetDepth, sill: window ? 9 : 0, head,
      magnitude: maximum > 0 ? Math.sqrt(Math.min(1, flow.airflow_m3_s / maximum)) : 0, lanes });
    seen.add(streamKey);
  }
  return streams;
}

const vertexShader = `
  attribute vec2 direction;
  attribute vec2 tangent;
  attribute vec2 glyph;
  attribute vec4 motion;
  attribute vec2 extent;
  attribute vec2 verticalRange;
  uniform float time;
  uniform float presentation;
  uniform float wallHeight;
  varying float fade;
  void main() {
    float t = fract(motion.x + time * motion.y);
    float displacement = mix(-extent.x, extent.y, t);
    vec2 horizontal = position.xz + direction * clamp(displacement + glyph.x, -extent.x, extent.y) + tangent * (motion.z + glyph.y * motion.w);
    float sill = verticalRange.x, head = min(verticalRange.y, wallHeight);
    float elevation = mix(.36, (sill + max(sill, head)) * .5, presentation);
    float visible = verticalRange.x > 0.0 ? mix(1.0, smoothstep(sill, sill + .5, wallHeight), presentation) : 1.0;
    fade = smoothstep(0.0, .12, t) * (1.0 - smoothstep(.88, 1.0, t)) * visible;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(horizontal.x, elevation, horizontal.y, 1.0);
  }
`;
const fragmentShader = `
  uniform vec3 color;
  varying float fade;
  void main() {
    gl_FragColor = vec4(color, .98 * fade);
    #include <colorspace_fragment>
  }
`;
// Two tapered strokes form a clear arrow without a sprite texture.
const arrow = [
  1.28,0, -1.02,-1.12, -1.02,-.62,  1.28,0, -1.02,-.62, .62,0,
  1.28,0, -1.02,1.12, -1.02,.62,  1.28,0, -1.02,.62, .62,0,
];

export class VentilationAirflowOverlay {
  readonly group = new THREE.Group();
  private meshes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private visualization: VentilationVisualization | null = null;
  private direction: string | null = null;
  private plan: FloorPlan | null = null;
  private appearance: CanvasAppearance | null = null;
  get hasStreams() { return this.meshes.length > 0; }

  constructor() { this.group.name = "ventilation-airflow"; this.group.visible = false; }
  setData(visualization: VentilationVisualization | null, direction: string | null, plan: FloorPlan, appearance: CanvasAppearance) {
    if (visualization === this.visualization && direction === this.direction && plan === this.plan) {
      if (appearance !== this.appearance) {
        for (const mesh of this.meshes) {
          mesh.material.uniforms.color.value.set(visualizationColor(mesh.userData.outline ? `${mesh.name}-outline` : mesh.name, appearance));
        }
        this.appearance = appearance;
      }
      return;
    }
    this.clear(); this.visualization = visualization; this.direction = direction; this.plan = plan; this.appearance = appearance;
    const streams = prepareAirflowStreams(visualization, direction, plan);
    for (const category of ["inflow", "internal", "outflow"] as const) {
      const positions:number[] = [], directions:number[] = [], tangents:number[] = [], glyphs:number[] = [], motions:number[] = [], extents:number[] = [], heights:number[] = [];
      for (const stream of streams.filter(item => item.category === category)) {
        // Keep strokes and their lateral lanes within the actual opening endpoints.
        for (const lane of stream.lanes) {
          const clearance = Math.min(lane.sourceDepth, 4) + Math.min(lane.targetDepth, 4);
          const count = clearance >= 6.4 && stream.magnitude > .35 ? 3 : clearance >= 4.4 ? 2 : 1;
          for (let particle = 0; particle < count; particle++) {
          const lateral = lane.offset, laneWidth = lane.width;
          for (let vertex = 0; vertex < arrow.length; vertex += 2) {
            positions.push(stream.center.x, 0, -stream.center.y);
            directions.push(stream.normal.x, -stream.normal.y); tangents.push(stream.tangent.x, -stream.tangent.y);
            glyphs.push(arrow[vertex] * laneWidth, arrow[vertex+1]);
            motions.push((particle + .5) / count, .12 + .12 * stream.magnitude, lateral, laneWidth);
            extents.push(Math.min(lane.sourceDepth, 4), Math.min(lane.targetDepth, 4)); heights.push(stream.sill, stream.head);
          }
          }
        }
      }
      if (!positions.length) continue;
      const geometry = new THREE.BufferGeometry();
      for (const [name, array, size] of [["position",positions,3],["direction",directions,2],["tangent",tangents,2],["glyph",glyphs,2],["motion",motions,4],["extent",extents,2],["verticalRange",heights,2]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(array, size));
      const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { color: { value: new THREE.Color() }, time: { value: 0 }, presentation: { value: 0 }, wallHeight: { value: 0 } }, transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
      const outlineMaterial = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { color: { value: new THREE.Color() }, time: { value: 0 }, presentation: { value: 0 }, wallHeight: { value: 0 } }, transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });
      material.uniforms.color.value.set(visualizationColor(`airflow-${category}`, appearance));
      outlineMaterial.uniforms.color.value.set(visualizationColor(`airflow-${category}-outline`, appearance));
      const outlineGeometry = geometry.clone();
      const outlineGlyph = outlineGeometry.getAttribute("glyph"), outlineMotion = outlineGeometry.getAttribute("motion");
      for (let index = 0; index < outlineGlyph.count; index++) {
        const center = .13 * outlineMotion.getW(index);
        outlineGlyph.setXY(index, center + (outlineGlyph.getX(index) - center) * 1.18, outlineGlyph.getY(index) * 1.18);
      }
      outlineGlyph.needsUpdate = true;
      const outline = new THREE.Mesh(outlineGeometry, outlineMaterial); outline.name = `airflow-${category}`; outline.userData.outline = true; outline.frustumCulled = false; outline.renderOrder = 4;
      const mesh = new THREE.Mesh(geometry, material); mesh.name = `airflow-${category}`; mesh.frustumCulled = false; mesh.renderOrder = 5;
      this.meshes.push(outline, mesh); this.group.add(outline, mesh);
    }
  }
  update(timeSeconds: number, progress: number, wallHeight: number, reducedMotion: boolean) {
    for (const mesh of this.meshes) {
      const uniforms = mesh.material.uniforms;
      uniforms.time.value = reducedMotion ? 0 : timeSeconds;
      uniforms.presentation.value = THREE.MathUtils.clamp(progress, 0, 1);
      uniforms.wallHeight.value = Math.max(0, wallHeight);
    }
  }
  private clear() {
    for (const mesh of this.meshes) { this.group.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
    this.meshes = [];
  }
  dispose() { this.clear(); this.group.removeFromParent(); this.visualization = null; this.plan = null; this.direction = null; this.appearance = null; }
}
