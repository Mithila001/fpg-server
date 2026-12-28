import * as THREE from "three";
import type { VentilationVisualization } from "../generation/analytics-types";
import type { FloorPlan } from "./floor-plan";
import { visualizationColor, type CanvasAppearance } from "./colors";

// Direction identifiers describe where the wind comes from in architectural coordinates.
const FROM: Record<string, readonly [number, number]> = {
  front: [0, -1], front_left: [-1, -1], left: [-1, 0], back_left: [-1, 1],
  back: [0, 1], back_right: [1, 1], right: [1, 0], front_right: [1, -1],
};

/** Three.js X/Z unit vector for the direction the selected wind travels toward. */
export function windTravelDirection(direction: string): [number, number] | null {
  const from = FROM[direction];
  if (!from) return null;
  const length = Math.hypot(...from);
  return [-from[0] / length, from[1] / length];
}

export class VentilationWindOverlay {
  readonly group = new THREE.Group();
  private marker = new THREE.Group();
  private streaks: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private visualization: VentilationVisualization | null = null;
  private direction: string | null = null;
  private plan: FloorPlan | null = null;
  private appearance: CanvasAppearance | null = null;

  get hasIndicator() { return this.streaks.length > 0; }

  constructor() {
    this.group.name = "ventilation-wind";
    this.group.visible = false;
    this.marker.name = "ventilation-wind-indicator";
    this.group.add(this.marker);
  }

  setData(visualization: VentilationVisualization | null, direction: string | null, plan: FloorPlan, appearance: CanvasAppearance) {
    if (this.visualization === visualization && this.direction === direction && this.plan === plan && this.appearance === appearance) return;
    this.clear();
    this.visualization = visualization; this.direction = direction; this.plan = plan; this.appearance = appearance;
    const travel = direction && windTravelDirection(direction);
    if (!travel || !visualization?.analysis?.directions.some(item => item.wind_direction === direction) || plan.boundary.length < 3) return;
    const xs = plan.boundary.map(point => point.x), ys = plan.boundary.map(point => point.y);
    if (![...xs, ...ys].every(Number.isFinite)) return;
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    if (maxX <= minX || maxY <= minY) return;
    // Keep every part outside the support plane of the building's bounding box.
    const fromX = -travel[0], fromZ = -travel[1];
    const halfX = (maxX - minX) / 2, halfZ = (maxY - minY) / 2;
    const length = THREE.MathUtils.clamp(Math.min(halfX, halfZ) * .28, 7, 14);
    const support = Math.abs(fromX) * halfX + Math.abs(fromZ) * halfZ;
    const offset = support + length / 2 + 8;
    this.marker.position.set((minX + maxX) / 2 + fromX * offset, .25, -(minY + maxY) / 2 + fromZ * offset);
    this.marker.rotation.y = Math.atan2(-travel[1], travel[0]);
    this.marker.userData.direction = direction;
    this.marker.userData.travel = travel;
    this.marker.userData.baseHeight = .25;

    const color = visualizationColor("ventilation-wind", appearance);
    const arrowGeometry = new THREE.BufferGeometry();
    // A flat shaft and arrowhead share one material and remain clear in both views.
    const shaft = length * .22, tip = length * .5, wing = Math.min(3.5, length * .26), halfShaft = .55;
    arrowGeometry.setAttribute("position", new THREE.Float32BufferAttribute([
      -tip, 0, -halfShaft, shaft, 0, -halfShaft, shaft, 0, halfShaft,
      -tip, 0, -halfShaft, shaft, 0, halfShaft, -tip, 0, halfShaft,
      shaft, 0, -wing, tip, 0, 0, shaft, 0, wing,
    ], 3));
    arrowGeometry.computeVertexNormals();
    const arrow = new THREE.Mesh(arrowGeometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: .9, depthTest: true, depthWrite: false }));
    arrow.name = "wind-direction-arrow"; arrow.userData.kind = "ventilation-wind";
    this.marker.add(arrow);

    const streakGeometry = new THREE.PlaneGeometry(length * .34, .3);
    streakGeometry.rotateX(-Math.PI / 2);
    for (let index = 0; index < 3; index++) {
      const streak = new THREE.Mesh(streakGeometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: .65, depthTest: true, depthWrite: false }));
      streak.position.set(-length * .4, .015, (index - 1) * 2.3);
      streak.userData.phase = index / 3; streak.userData.length = length;
      streak.name = "wind-streak"; this.streaks.push(streak); this.marker.add(streak);
    }

    const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 80;
    const context = canvas.getContext("2d");
    if (context) {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.lineWidth = 9; context.lineJoin = "round";
      context.strokeStyle = appearance === "dark" ? "#17212f" : "#f8fafc";
      context.strokeText(`WIND FROM ${direction!.replaceAll("_", " ").toUpperCase()}`, 256, 40);
      context.fillStyle = visualizationColor("ventilation-wind-label", appearance);
      context.font = "600 39px system-ui, sans-serif"; context.textAlign = "center"; context.textBaseline = "middle";
      context.fillText(`WIND FROM ${direction!.replaceAll("_", " ").toUpperCase()}`, 256, 40);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: true, depthWrite: false }));
      label.name = "wind-direction-label"; label.position.set(-length * .08, .05, -4.7); label.scale.set(29, 4.6, 1);
      this.marker.add(label);
    }
    this.update(0, 0, 0, true);
  }

  update(timeSeconds: number, progress: number, wallHeight: number, reducedMotion: boolean) {
    if (!this.streaks.length) return;
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    this.marker.position.y = .25 + Math.max(0, Math.min(7, wallHeight - .25)) * .4 * p;
    for (const streak of this.streaks) {
      const phase = reducedMotion ? streak.userData.phase as number : ((timeSeconds * .16 + (streak.userData.phase as number)) % 1 + 1) % 1;
      const length = streak.userData.length as number;
      streak.position.x = (phase - .5) * length * .75;
      streak.material.opacity = .72 * Math.pow(Math.sin(Math.PI * phase), .4);
    }
  }

  private clear() {
    const geometries = new Set<THREE.BufferGeometry>();
    for (const object of this.marker.children) {
      if (object instanceof THREE.Mesh) { geometries.add(object.geometry); object.material.dispose(); }
      if (object instanceof THREE.Sprite) { object.material.map?.dispose(); object.material.dispose(); }
    }
    for (const geometry of geometries) geometry.dispose();
    this.marker.clear(); this.streaks = [];
  }

  dispose() {
    this.clear(); this.group.removeFromParent();
    this.visualization = null; this.direction = null; this.plan = null; this.appearance = null;
  }
}
