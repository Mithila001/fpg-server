import * as THREE from "three";
import { visualizationColor, type CanvasAppearance } from "./colors";
import type { Point } from "./floor-plan";

export const CONTACT_OPACITY = {
  light: { walls: .17, ground: .15 },
  dark: { walls: .14, ground: .12 },
} as const;

type Vertex = [number, number];
type Edge = [Vertex, Vertex];

// Clip to the existing floor triangles so even concave rooms bound the gradient.
export function addWallContact(vertices: number[], geometry: THREE.BufferGeometry, origin: Point, dx: number, dz: number, start: number, end: number, half: number, taperStart: boolean, taperEnd: boolean) {
  const spread = 2;
  const taper = Math.min(1.25, (end-start)/2);
  const cuts = [start, ...(taperStart ? [start+taper] : []), ...(taperEnd ? [end-taper] : []), end];
  const floor = geometry.getAttribute("position"), index = geometry.getIndex();
  const clip = (polygon: Vertex[], axis: 0 | 1, boundary: number, direction: number): Vertex[] => polygon.flatMap((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const da = direction * (a[axis] - boundary), db = direction * (b[axis] - boundary);
    if ((da >= 0) === (db >= 0)) return da >= 0 ? [a] : [];
    const fraction = da / (da - db);
    const edge: Vertex = [a[0] + fraction * (b[0] - a[0]), a[1] + fraction * (b[1] - a[1])];
    return da >= 0 ? [a, edge] : [edge];
  });
  for (let i = 0; i < (index?.count ?? floor.count); i += 3) for (const side of [-1, 1]) {
    const triangle: Vertex[] = [i, i+1, i+2].map(j => {
      const vertex = index ? index.getX(j) : j;
      const x = floor.getX(vertex) - origin.x, z = origin.y - floor.getY(vertex);
      return [x*dx + z*dz, side*(x*dz - z*dx) - half];
    });
    const strip = clip(clip(triangle, 1, 0, 1), 1, spread, -1);
    for (let band = 1; band < cuts.length; band++) {
      if (cuts[band] <= cuts[band-1]) continue;
      const polygon = clip(clip(strip, 0, cuts[band-1], 1), 0, cuts[band], -1);
      for (let j = 1; j+1 < polygon.length; j++) for (const [along, away] of [polygon[0], polygon[j], polygon[j+1]]) {
        const fade = Math.min(1, taperStart ? (along-start)/taper : 1, taperEnd ? (end-along)/taper : 1);
        vertices.push(origin.x + along*dx + side*(half+away)*dz, -origin.y + along*dz - side*(half+away)*dx, away/spread, fade);
      }
    }
  }
}

export function groundContact(edges: Edge[]) {
  const key = ([x,z]: Vertex) => `${x},${z}`;
  const direction = ([a,b]: Edge) => {
    const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx,dz);
    return [dx/length, dz/length];
  };
  const sameDirection = (a: Edge, b: Edge) => {
    const [dx,dz] = direction(a), [nx,nz] = direction(b);
    return Math.abs(dx-nx) < 1e-6 && Math.abs(dz-nz) < 1e-6;
  };
  const starts = new Map(edges.map(edge => [key(edge[0]), edge]));
  const ends = new Map(edges.map(edge => [key(edge[1]), edge]));
  const corners = edges.filter(edge => {
    const previous = ends.get(key(edge[0]));
    return !previous || !sameDirection(previous, edge);
  });
  // Join the apron grid's collinear edges before offsetting their endpoints.
  const runs: Edge[] = corners.map(edge => {
    const a = edge[0];
    let next = starts.get(key(edge[1]));
    while (next && sameDirection(edge, next)) {
      edge = next;
      next = starts.get(key(edge[1]));
    }
    return [a, edge[1]];
  });
  const runStarts = new Map(runs.map(edge => [key(edge[0]), edge]));
  const runEnds = new Map(runs.map(edge => [key(edge[1]), edge]));
  const spread = 3;
  const narrowed = new Map<string, number>();
  for (const edge of runs) {
    const [a,b] = edge, start = key(a), end = key(b);
    const previous = runEnds.get(start), next = runStarts.get(end);
    const [dx,dz] = direction(edge);
    const [px,pz] = previous ? direction(previous) : [0,0];
    const [nx,nz] = next ? direction(next) : [0,0];
    const contraction = dx*(pz-nz) - dz*(px-nx);
    const length = Math.hypot(b[0]-a[0], b[1]-a[1]);
    // Narrow recesses can bring the two outer corners of a strip together.
    if (contraction * spread >= length) {
      const width = .95 * length / contraction;
      narrowed.set(start, Math.min(narrowed.get(start) ?? spread, width));
      narrowed.set(end, Math.min(narrowed.get(end) ?? spread, width));
    }
  }
  const vertices: number[] = [];
  const offset = (point: Vertex, edge: Edge, neighbor?: Edge): Vertex => {
    const [dx,dz] = direction(edge);
    const [nx,nz] = neighbor ? direction(neighbor) : [0,0];
    const width = narrowed.get(key(point)) ?? spread;
    return [point[0] + (dz+nz)*width, point[1] - (dx+nx)*width];
  };
  for (const edge of runs) {
    const [a,b] = edge;
    const outerA = offset(a, edge, runEnds.get(key(a))), outerB = offset(b, edge, runStarts.get(key(b)));
    vertices.push(...a,0,1,...b,0,1,...outerB,1,1,...a,0,1,...outerB,1,1,...outerA,1,1);
  }
  return vertices;
}

export function buildContactShading(walls: number[], ground: number[], groundHeight: number, appearance: CanvasAppearance) {
  if (!walls.length && !ground.length) return { wallContact: null, groundContact: null };
  const width = 64, rows = 16;
  const pixels = new Uint8Array(width * rows * 4).fill(255);
  for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) {
    const across = 1 - THREE.MathUtils.smoothstep(x/(width-1), 0, 1);
    const along = THREE.MathUtils.smoothstep(y/(rows-1), 0, 1);
    pixels[(y*width+x)*4+3] = Math.round(255 * across * along);
  }
  const gradient = new THREE.DataTexture(pixels, width, rows);
  gradient.magFilter = THREE.LinearFilter;
  gradient.minFilter = THREE.LinearFilter;
  gradient.needsUpdate = true;
  const mesh = (vertices: number[], height: number) => {
    if (!vertices.length) return null;
    const positions: number[] = [], uv: number[] = [];
    for (let i = 0; i < vertices.length; i += 4) {
      positions.push(vertices[i], height, vertices[i+1]);
      uv.push(vertices[i+2], vertices[i+3]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    const material = new THREE.MeshBasicMaterial({ color: visualizationColor("contact-shadow", appearance), map: gradient,
      transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
    material.userData.vizColor = "contact-shadow";
    const shadow = new THREE.Mesh(geometry, material);
    shadow.visible = false;
    shadow.renderOrder = -2;
    return shadow;
  };
  return { wallContact: mesh(walls, .012), groundContact: mesh(ground, groundHeight) };
}
