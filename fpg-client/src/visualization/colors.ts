import * as THREE from "three";

export type CanvasAppearance = "light" | "dark";

const cache = new Map<string, string>();
export function visualizationColor(name: string, appearance: CanvasAppearance = "light"): string {
  const key = `${appearance}:${name}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const darkValue = appearance === "dark"
    ? getComputedStyle(document.documentElement).getPropertyValue(`--viz-dark-${name}`).trim()
    : "";
  const value = darkValue || getComputedStyle(document.documentElement).getPropertyValue(`--viz-${name}`).trim();
  if (!value) throw new Error(`Missing visualization color token for ${appearance} appearance: ${name}`);
  cache.set(key, value);
  return value;
}

export function drawRoomLabel(canvas: HTMLCanvasElement, name: string, dimensions: string, appearance: CanvasAppearance) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.textAlign = "center"; context.textBaseline = "middle";
  context.fillStyle = visualizationColor("room-label", appearance);
  context.font = "600 54px system-ui, sans-serif";
  context.fillText(name, 256, dimensions ? 56 : 80, 480);
  if (dimensions) {
    context.fillStyle = visualizationColor("room-dimension", appearance);
    context.font = "500 38px system-ui, sans-serif";
    context.fillText(dimensions, 256, 112, 480);
  }
}

export function applyVisualizationAppearance(root: THREE.Object3D, appearance: CanvasAppearance) {
  root.traverse(object => {
    if (object instanceof THREE.Mesh && object.userData.roomLabel && object.material instanceof THREE.MeshBasicMaterial && object.material.map?.image instanceof HTMLCanvasElement) {
      const { name, dimensions } = object.userData.roomLabel as { name: string; dimensions: string };
      drawRoomLabel(object.material.map.image, name, dimensions, appearance);
      object.material.map.needsUpdate = true;
    }
    const token = object.userData.vizColor as string | undefined;
    if (token && (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Sprite)) {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if ("color" in material && material.color instanceof THREE.Color) {
          material.color.set(visualizationColor(token, appearance));
        }
      }
    }
    if (!(object instanceof THREE.Sprite) || !object.userData.vizLabel) return;
    const material = object.material;
    if (!(material instanceof THREE.SpriteMaterial) || !(material.map?.image instanceof HTMLCanvasElement)) return;
    const canvas = material.map.image;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = "600 34px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = visualizationColor(object.userData.vizLabel as string, appearance);
    context.fillText(object.userData.vizText as string, 256, 48);
    material.map.needsUpdate = true;
  });
}
