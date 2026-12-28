import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { visualizationColor, type CanvasAppearance } from "./colors";

const finishes = {
  tile: [6, 6],
  smallTile: [3, 3],
  exteriorTile: [4.5, 4.5],
  plank: [4, 12], // Two 0.20 m courses with staggered 1.20 m joints.
} as const;

export const FLOOR_FINISH_OPACITY = .085;

export function buildFloorFinishes(rooms: Iterable<{ type: string; mesh: THREE.Mesh }>, appearance: CanvasAppearance) {
  const batches = new Map<keyof typeof finishes, THREE.BufferGeometry[]>();
  for (const room of rooms) {
    if (room.type === "garage") continue;
    const finish = room.type === "bedroom" ? "plank" : room.type === "veranda" ? "exteriorTile"
      : room.type === "bathroom" || room.type === "attached_bathroom" ? "smallTile" : "tile";
    const batch = batches.get(finish) ?? [];
    batch.push(room.mesh.geometry);
    batches.set(finish, batch);
  }

  const group = new THREE.Group();
  group.visible = false;
  const size = 128;
  for (const [finish, batch] of batches) {
    const geometry = mergeGeometries(batch);
    if (!geometry) continue;
    const [width, length] = finishes[finish];
    const seam = finish === "exteriorTile" ? .16 : .12;
    const pixels = new Uint8Array(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x + .5) / size, v = (y + .5) / size;
      const joint = finish === "plank" && u >= .5 ? Math.abs(v - .5) : Math.min(v, 1 - v);
      const course = finish === "plank" ? Math.min(u, Math.abs(u - .5), 1 - u) : Math.min(u, 1 - u);
      const distance = Math.min(joint * length, course * width);
      pixels[(y * size + x) * 4 + 3] = Math.round(255 * (1 - THREE.MathUtils.smoothstep(distance, seam * .25, seam * .75)));
    }
    const map = new THREE.DataTexture(pixels, size, size);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    // ShapeGeometry supplies unnormalized plan coordinates as UVs.
    map.repeat.set(1 / width, 1 / length);
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.anisotropy = 4;
    map.needsUpdate = true;

    const material = new THREE.MeshBasicMaterial({ color: visualizationColor("floor-seam", appearance), map,
      opacity: FLOOR_FINISH_OPACITY, transparent: true, depthWrite: false });
    material.userData.vizColor = "floor-seam";
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = .003;
    mesh.renderOrder = -4;
    group.add(mesh);
  }
  return group;
}
