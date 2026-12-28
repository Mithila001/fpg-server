import * as THREE from "three";

export type CanvasAppearance = "light" | "dark";

export function roomDisplayName(name: string, roomType: string) {
  return /attached[ _-]?bath(room)?/i.test(roomType) ? name.replace(/^Attached bathroom/i, "Ensuite") : name;
}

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

export const ROOM_LABEL_TEXT = {
  nameFont: "600 100px system-ui, sans-serif",
  compactNameFont: "500 100px system-ui, sans-serif",
  dimensionFont: "400 84px system-ui, sans-serif",
  lineStep: 120,
} as const;

export const INTERNAL_DIMENSION_GLYPH_HEIGHT = 2;

export function drawRoomLabel(canvas: HTMLCanvasElement, lines: string[], dimensions: string, appearance: CanvasAppearance, rasterScale = 1, compact = false) {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.resetTransform();
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.scale(rasterScale, rasterScale);
  const center = canvas.width / (2 * rasterScale);
  context.textAlign = "center"; context.textBaseline = "middle";
  context.fillStyle = visualizationColor("room-label", appearance);
  context.font = compact ? ROOM_LABEL_TEXT.compactNameFont : ROOM_LABEL_TEXT.nameFont;
  lines.forEach((line, index) => context.fillText(line, center, 64 + index * ROOM_LABEL_TEXT.lineStep));
  if (dimensions) {
    context.fillStyle = visualizationColor("room-dimension", appearance);
    context.font = ROOM_LABEL_TEXT.dimensionFont;
    context.fillText(dimensions, center, lines.length ? lines.length * ROOM_LABEL_TEXT.lineStep + 34 : 48);
  }
}

export function drawRoomDimensionLabel(canvas:HTMLCanvasElement,text:string,appearance:CanvasAppearance){
  const context=canvas.getContext("2d");if(!context)return;
  context.resetTransform();context.clearRect(0,0,canvas.width,canvas.height);context.font=ROOM_LABEL_TEXT.dimensionFont;context.textAlign="center";context.textBaseline="middle";context.fillStyle=visualizationColor("dimension",appearance);context.fillText(text,canvas.width/2,canvas.height/2);
}

export function applyVisualizationAppearance(root: THREE.Object3D, appearance: CanvasAppearance) {
  root.traverse(object => {
    if(object instanceof THREE.Mesh&&typeof object.userData.roomDimensionText==="string"&&object.material instanceof THREE.MeshBasicMaterial&&object.material.map?.image instanceof HTMLCanvasElement){drawRoomDimensionLabel(object.material.map.image,object.userData.roomDimensionText,appearance);object.material.map.needsUpdate=true;}
    if (object instanceof THREE.Mesh && object.userData.roomLabel && object.material instanceof THREE.MeshBasicMaterial && object.material.map?.image instanceof HTMLCanvasElement) {
      const { lines, dimensions, rasterScale, compact } = object.userData.roomLabel as { lines: string[]; dimensions: string; rasterScale: number; compact?: boolean };
      drawRoomLabel(object.material.map.image, lines, dimensions, appearance, rasterScale, compact);
      object.material.map.needsUpdate = true;
    }
    if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Sprite) {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        const token = (object.userData.vizColor ?? material.userData.vizColor) as string | undefined;
        if (token && "color" in material && material.color instanceof THREE.Color) {
          material.color.set(visualizationColor(token, appearance));
        }
      }
    }
    if (!(object instanceof THREE.Sprite || object instanceof THREE.Mesh) || !object.userData.vizLabel) return;
    const material = object.material;
    if (!(material instanceof THREE.SpriteMaterial || material instanceof THREE.MeshBasicMaterial) || !(material.map?.image instanceof HTMLCanvasElement)) return;
    const canvas = material.map.image;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = object instanceof THREE.Mesh || object.userData.landAnnotationPixels ? "600 72px system-ui, sans-serif" : "600 34px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = visualizationColor(object.userData.vizLabel as string, appearance);
    context.fillText(object.userData.vizText as string, canvas.width / 2, 48);
    material.map.needsUpdate = true;
  });
}
