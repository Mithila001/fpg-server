import * as THREE from "three";
import type { FloorPlan, Point, Wall } from "./floor-plan";
import { openingsOnWall } from "./wall-openings";
import { drawRoomLabel, visualizationColor, type CanvasAppearance } from "./colors";

const world = (p: Point, height = 0) => new THREE.Vector3(p.x, height, p.y);
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);


export function label(text: string, x: number, z: number, y: number, size = 4.5, token = "label", appearance: CanvasAppearance = "light") {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 96;
  const context = canvas.getContext("2d")!;
  context.font = "600 34px system-ui, sans-serif"; context.textAlign = "center"; context.textBaseline = "middle";
  context.fillStyle = visualizationColor(token, appearance); context.fillText(text, 256, 48);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.position.set(x, y, z); sprite.scale.set(size * 5.33, size, 1); sprite.renderOrder = 10;
  sprite.userData.vizLabel = token; sprite.userData.vizText = text;
  return sprite;
}
export function line(points: THREE.Vector3[], token = "dimension", appearance: CanvasAppearance = "light") {
  const material = new THREE.LineBasicMaterial({ color: visualizationColor(token, appearance) });
  material.userData.vizColor = token;
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
}
function roomCenter(points: Point[]) {
  const ys = points.map(p => p.y), min = Math.min(...ys), max = Math.max(...ys);
  let best = { x: points[0].x, y: points[0].y, width: 0 };
  // ponytail: sampled scanlines are approximate; upgrade to an interior-point algorithm for complex rooms.
  for (let i = 1; i < 12; i++) {
    const y = min + (max - min) * i / 12, xs: number[] = [];
    points.forEach((a, index) => { const b = points[(index + 1) % points.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)); });
    xs.sort((a, b) => a - b);
    for (let j = 0; j + 1 < xs.length; j += 2) if (xs[j + 1] - xs[j] > best.width || (xs[j + 1] - xs[j] === best.width && Math.abs(y - (min + max) / 2) < Math.abs(best.y - (min + max) / 2))) best = { x: (xs[j] + xs[j + 1]) / 2, y, width: xs[j + 1] - xs[j] };
  }
  return best;
}
function interiorSpan(points: Point[], center: Point, horizontal: boolean) {
  const hits: number[] = [];
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length];
    const first = horizontal ? a.y : a.x, second = horizontal ? b.y : b.x;
    const coordinate = horizontal ? center.y : center.x;
    if ((first <= coordinate && second > coordinate) || (second <= coordinate && first > coordinate)) {
      const ratio = (coordinate - first) / (second - first);
      hits.push(horizontal ? a.x + ratio * (b.x - a.x) : a.y + ratio * (b.y - a.y));
    }
  });
  hits.sort((a, b) => a - b);
  const at = horizontal ? center.x : center.y;
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i] <= at && at <= hits[i + 1]) return hits[i + 1] - hits[i];
  return 0;
}
function roomLabel(id: string, name: string, dimensions: string, center: Point, width: number, length: number, appearance: CanvasAppearance) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 160;
  drawRoomLabel(canvas, name, dimensions, appearance);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const size = Math.max(.1, Math.min(26, width * .8, length * .75 * 512 / 160));
  mesh.rotation.x = Math.PI / 2; mesh.position.set(center.x, -.035, center.y);
  mesh.scale.set(size, size * 160 / 512, 1);
  mesh.userData.roomLabel = { id, name, dimensions, width: size };
  return mesh;
}
function boxBetween(group: THREE.Group, wall: Wall, start: number, end: number, bottom: number, top: number, thickness: number, material: THREE.Material) {
  if (end - start < 0.001 || top <= bottom) return;
  const length = distance(wall.start, wall.end), dx = (wall.end.x - wall.start.x) / length, dz = (wall.end.y - wall.start.y) / length;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(end - start, top - bottom, thickness), material);
  mesh.userData.verticalRange = [bottom, top];
  mesh.position.set(wall.start.x + dx * (start + end) / 2, (bottom + top) / 2, wall.start.y + dz * (start + end) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx); group.add(mesh);
  return mesh;
}
function addOpeningSymbol(group: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, opening: FloorPlan["openings"][number], appearance: CanvasAppearance, wallThickness = 1.8) {
  if (opening.opening_type === "door" && opening.purpose === "cased_opening") return;
  if (opening.opening_type !== "door" && opening.opening_type !== "window") return;
  const dx = end.x - start.x, dz = end.z - start.z, length = Math.hypot(dx, dz);
  if (length < 0.001) return;
  const nx = -dz / length, nz = dx / length, half = wallThickness / 2;
  const offset = (point: THREE.Vector3, amount: number) => new THREE.Vector3(point.x + nx * amount, point.y, point.z + nz * amount);
  if (opening.opening_type === "window") {
    group.add(line([offset(start, -half), offset(end, -half)], "window", appearance));
    group.add(line([offset(start, half), offset(end, half)], "window", appearance));
    group.add(line([offset(start, -half), offset(start, half)], "window", appearance));
    group.add(line([offset(end, -half), offset(end, half)], "window", appearance));
  } else {
    group.add(line([start, end], "door", appearance));
    group.add(line([offset(start, -half), offset(start, half)], "door", appearance));
    group.add(line([offset(end, -half), offset(end, half)], "door", appearance));
  }
}

export function buildPlan(plan: FloorPlan, provisional=false, appearance: CanvasAppearance = "light") {
  const constructionHeight = 40;
  const roomTokens = ["room-1","room-2","room-3","room-4","room-5"];
  const colors = roomTokens.map(token => visualizationColor(token, appearance));
  const root = new THREE.Group(), walls = new THREE.Group(), details = new THREE.Group(), symbols = new THREE.Group(), outlines = new THREE.Group(), labels = new THREE.Group(), dimensions = new THREE.Group();
  plan.rooms.forEach((room) => {
    const colorIndex=Array.from(room.id).reduce((hash,char)=>(hash*31+char.charCodeAt(0))>>>0,0)%colors.length;
    const shape = new THREE.Shape(); room.boundary.forEach((p, i) => i ? shape.lineTo(p.x, -p.y) : shape.moveTo(p.x, -p.y)); shape.closePath();
    const material = new THREE.MeshStandardMaterial({ color: colors[colorIndex], side: THREE.DoubleSide, roughness: 1 });
    material.userData.vizColor = roomTokens[colorIndex];
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
    mesh.rotation.x = -Math.PI / 2; root.add(mesh);
    if (!plan.walls.length) {
      const outline=[...room.boundary.map(p=>world(p,.15)),world(room.boundary[0],.15)];
      const outlineToken=provisional?"plan-provisional":"room-outline";
      outlines.add(line(outline,outlineToken,appearance));
    }
    const center = roomCenter(room.boundary);
    const width = interiorSpan(room.boundary, center, true), length = interiorSpan(room.boundary, center, false);
    labels.add(roomLabel(room.id, room.name, width && length ? `${(width / 10).toFixed(1)} x ${(length / 10).toFixed(1)} m` : "", center, width || center.width, length || center.width, appearance));
  });
  if (!plan.walls.length) for(const opening of plan.openings) {
    const points=[world(opening.start,.25),world(opening.end,.25)];
    addOpeningSymbol(symbols, points[0], points[1], opening, appearance);
  }
  const exterior = new THREE.MeshStandardMaterial({ color: visualizationColor("wall-exterior",appearance), roughness: 1 }); exterior.userData.vizColor="wall-exterior";
  const interior = new THREE.MeshStandardMaterial({ color: visualizationColor("wall-interior",appearance), roughness: 1 }); interior.userData.vizColor="wall-interior";
  const door = plan.walls.length && plan.openings.some(opening => opening.opening_type === "door" && opening.purpose !== "cased_opening")
    ? new THREE.MeshStandardMaterial({ color: visualizationColor("door",appearance), roughness: .8 }) : null;
  if (door) door.userData.vizColor="door";
  const window = plan.walls.length && plan.openings.some(opening => opening.opening_type === "window")
    ? new THREE.MeshStandardMaterial({ color: visualizationColor("window",appearance), transparent: true, opacity: .55, depthWrite: false, roughness: .3, side: THREE.DoubleSide }) : null;
  if (window) window.userData.vizColor="window";
  for (const wall of plan.walls) {
    const length = distance(wall.start, wall.end); if (length < 0.001) continue;
    const dx = (wall.end.x - wall.start.x) / length, dz = (wall.end.y - wall.start.y) / length;
    const thickness = wall.kind === "exterior" ? 1.8 : 1.05, material = wall.kind === "exterior" ? exterior : interior;
    let cursor = 0;
    for (const { start, end, opening } of openingsOnWall(wall, plan.openings)) {
      boxBetween(walls, wall, cursor, start, 0, constructionHeight, thickness, material);
      const isWindow = opening.opening_type === "window";
      if (isWindow) {
        const sill = 9, head = 21;
        boxBetween(details, wall, start, end, 0, sill, thickness, material);
        if (head > sill && window) boxBetween(details, wall, start, end, sill, head, Math.min(.35, thickness * .4), window);
        const startPoint = new THREE.Vector3(wall.start.x + dx * start, .25, wall.start.y + dz * start), endPoint = new THREE.Vector3(wall.start.x + dx * end, .25, wall.start.y + dz * end);
        addOpeningSymbol(symbols, startPoint, endPoint, opening, appearance, thickness);
      }
      const lintelBottom = isWindow ? 21 : 22;
      const lintel = boxBetween(details, wall, start, end, lintelBottom, constructionHeight, thickness, material);
      if (lintel) lintel.userData.lintelBottom = lintelBottom;
      if (opening.opening_type === "door" && opening.purpose !== "cased_opening") {
        const startPoint = new THREE.Vector3(wall.start.x + dx * start, .25, wall.start.y + dz * start), endPoint = new THREE.Vector3(wall.start.x + dx * end, .25, wall.start.y + dz * end);
        addOpeningSymbol(symbols, startPoint, endPoint, opening, appearance, thickness);
        if (door) boxBetween(details, wall, start, end, .04, .16, .2, door);
      }
      cursor = Math.max(cursor, end);
    }
    boxBetween(walls, wall, cursor, length, 0, constructionHeight, thickness, material);
  }
  const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  dimensions.add(line([world({x:minX,y:maxY+7}, .3), world({x:maxX,y:maxY+7}, .3)], "dimension", appearance));
  dimensions.add(line([world({x:maxX+7,y:minY}, .3), world({x:maxX+7,y:maxY}, .3)], "dimension", appearance));
  for (const x of [minX, maxX]) dimensions.add(line([world({x,y:maxY+5}, .3), world({x,y:maxY+9}, .3)], "dimension", appearance));
  for (const y of [minY, maxY]) dimensions.add(line([world({x:maxX+5,y}, .3), world({x:maxX+9,y}, .3)], "dimension", appearance));
  dimensions.add(label(`${((maxX-minX)/10).toFixed(1)} m`, (minX+maxX)/2, maxY+10, .5, 6.9, "dimension", appearance));
  dimensions.add(label(`${((maxY-minY)/10).toFixed(1)} m`, maxX+9, (minY+maxY)/2, .5, 6.9, "dimension", appearance));
  dimensions.position.y = -.6;
  root.add(walls, details, symbols, outlines, labels, dimensions);
  return { root, walls, details, symbols, outlines, labels, dimensions, constructionHeight, provisionalSymbols: !plan.walls.length };
}

export function presentPlan(model: ReturnType<typeof buildPlan>, mode: "2d" | "3d", height: number, labels: boolean, dimensions: boolean, progress = mode === "2d" ? 0 : 1) {
  const planView = progress === 0;
  const visibleHeight = Math.max(.22, height * progress);
  model.walls.scale.y = (planView ? -.22 : visibleHeight) / model.constructionHeight;
  model.details.visible = !planView;
  const opacity = 1 - THREE.MathUtils.smoothstep(progress, 0, .4);
  for (const [group, value] of [[model.symbols, model.provisionalSymbols ? 1 : opacity], [model.dimensions, dimensions ? opacity : 0]] as const) {
    group.visible = value > 0;
    group.traverse(object => {
      if (!(object instanceof THREE.Line || object instanceof THREE.Sprite)) return;
      if (!object.material.transparent) { object.material.transparent = true; object.material.needsUpdate = true; }
      object.material.opacity = value;
    });
  }
  model.symbols.position.y = planView ? -.5 : 0;
  model.outlines.position.y = planView ? -.3 : 0;
  model.labels.visible = labels;
  model.labels.children.forEach(object => {
    object.position.y = planView ? -.035 : .035;
    object.scale.x = (planView ? 1 : -1) * (object.userData.roomLabel.width as number);
  });
  model.details.traverse(object => {
    const range = object.userData.verticalRange as [number, number] | undefined;
    if (!range) return;
    const [bottom, top] = range;
    const componentHeight = Math.max(0, Math.min(visibleHeight, object.userData.lintelBottom === undefined ? top : height) - bottom);
    object.visible = componentHeight > 0;
    object.scale.y = componentHeight / (top - bottom);
    object.position.y = bottom + componentHeight / 2;
  });
}

export function disposeTree(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  root.traverse(object => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Sprite) {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) { materials.add(material); if ("map" in material && material.map instanceof THREE.Texture) textures.add(material.map); }
    }
  });
  geometries.forEach(x => x.dispose()); materials.forEach(x => x.dispose()); textures.forEach(x => x.dispose());
}
