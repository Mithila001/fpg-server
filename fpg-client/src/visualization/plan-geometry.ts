import * as THREE from "three";
import type { FloorPlan, Point, Wall } from "./floor-plan";
import { openingsOnWall } from "./wall-openings";
import { drawRoomLabel, visualizationColor, type CanvasAppearance } from "./colors";

const world = (p: Point, height = 0) => new THREE.Vector3(p.x, height, -p.y);
const APRON = { width: 6, top: -.5, bottom: -1.5 };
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
// Rectangles formed by polygon scan strips are contained even in concave rooms.
function labelRegions(points: Point[]) {
  const vertices = [...new Set(points.map(p => p.y))].sort((a, b) => a - b);
  const diagonal = points.some((p, i) => p.x !== points[(i+1)%points.length].x && p.y !== points[(i+1)%points.length].y);
  // ponytail: subdivided sloped edges are conservative; increase subdivision for very narrow diagonal interiors.
  const ys = diagonal ? vertices.flatMap((y, i) => i+1 < vertices.length ? [y, y+(vertices[i+1]-y)/4, (y+vertices[i+1])/2, y+3*(vertices[i+1]-y)/4] : [y]) : vertices;
  const regions: {x: number; y: number; width: number; height: number}[] = [];
  const clearance = 1.5;
  for (let low = 0; low < ys.length - 1; low++) {
    let intervals: [number, number][] | null = null;
    for (let high = low + 1; high < ys.length; high++) {
      const bottom = ys[high-1], top = ys[high], epsilon = (top-bottom)*1e-7;
      for (const y of [bottom+epsilon, top-epsilon]) {
        const xs: number[] = [];
        points.forEach((a, i) => {
          const b = points[(i + 1) % points.length];
          if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + (b.x-a.x) * (y-a.y) / (b.y-a.y));
        });
        xs.sort((a, b) => a-b);
        const spans: [number, number][] = [];
        for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i], xs[i+1]]);
        intervals = intervals === null ? spans : intervals.flatMap(([a,b]) => spans.map(([c,d]): [number,number] => [Math.max(a,c), Math.min(b,d)]).filter(([c,d]) => d > c));
      }
      for (const [left,right] of intervals ?? []) {
        const width = right-left-2*clearance, height = ys[high]-ys[low]-2*clearance;
        if (width > 0 && height > 0) regions.push({x:(left+right)/2, y:(ys[low]+ys[high])/2, width, height});
      }
    }
  }
  return regions;
}
function roomLabel(id: string, name: string, dimensions: string, points: Point[], appearance: CanvasAppearance) {
  const regions = labelRegions(points);
  if (!regions.length) return null;
  const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!;
  const words = name.trim().split(/\s+/), variants = [[name]];
  for (let i = 1; i < words.length; i++) variants.push([words.slice(0,i).join(" "), words.slice(i).join(" ")]);
  let best: { lines:string[]; dimensions:string; width:number; height:number; scale:number; score:number; x:number; y:number; rotated:boolean } | null = null;
  for (const lines of variants) for (const shownDimensions of dimensions ? [dimensions, ""] : [""]) {
    context.font = "600 100px system-ui, sans-serif";
    const nameWidth = Math.max(...lines.map(line => context.measureText(line).width));
    context.font = "500 68px system-ui, sans-serif";
    const width = Math.ceil(Math.max(nameWidth, shownDimensions ? context.measureText(shownDimensions).width : 0) + 32);
    const height = lines.length * 120 + (shownDimensions ? 86 : 0) + 16;
    for (const region of regions) for (const rotated of [false, true]) {
      const scale = Math.min(.034, (rotated ? region.height : region.width) / width, (rotated ? region.width : region.height) / height);
      const score = scale * (rotated ? .92 : 1) * (lines.length > 1 ? .97 : 1) * (dimensions && !shownDimensions ? .9 : 1);
      if (!best || score > best.score) best = { lines, dimensions:shownDimensions, width, height, scale, score, x:region.x, y:region.y, rotated };
    }
  }
  if (!best || best.scale <= 0) return null;
  canvas.width = best.width; canvas.height = best.height;
  drawRoomLabel(canvas, best.lines, best.dimensions, appearance);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  if (best.rotated) mesh.rotation.z = Math.PI / 2;
  mesh.position.set(best.x, .04, -best.y);
  mesh.scale.set(best.width * best.scale, best.height * best.scale, 1);
  mesh.userData.roomLabel = { id, name, lines:best.lines, dimensions:best.dimensions, width:best.width * best.scale };
  return mesh;
}
function boxBetween(group: THREE.Group, wall: Wall, start: number, end: number, bottom: number, top: number, thickness: number, material: THREE.Material) {
  if (end - start < 0.001 || top <= bottom) return;
  const length = distance(wall.start, wall.end), dx = (wall.end.x - wall.start.x) / length, dz = -(wall.end.y - wall.start.y) / length;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(end - start, top - bottom, thickness), material);
  mesh.userData.verticalRange = [bottom, top];
  mesh.position.set(wall.start.x + dx * (start + end) / 2, (bottom + top) / 2, -wall.start.y + dz * (start + end) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx); group.add(mesh);
  return mesh;
}
function symbolStroke(group: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, token: string, appearance: CanvasAppearance, width = .32) {
  const dx = end.x-start.x, dz = end.z-start.z, length = Math.hypot(dx, dz);
  if (length < .001) return;
  const material = new THREE.MeshBasicMaterial({ color: visualizationColor(token, appearance), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.userData.vizColor = token;
  const stroke = new THREE.Mesh(new THREE.PlaneGeometry(length, width), material);
  stroke.position.set((start.x+end.x)/2, start.y, (start.z+end.z)/2);
  stroke.rotation.set(-Math.PI/2, 0, -Math.atan2(dz, dx)); group.add(stroke);
}
function addOpeningSymbol(group: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, opening: FloorPlan["openings"][number], appearance: CanvasAppearance, wallThickness = 1.8) {
  if (opening.opening_type === "door" && opening.purpose === "cased_opening") return;
  if (opening.opening_type !== "door" && opening.opening_type !== "window") return;
  const dx = end.x - start.x, dz = end.z - start.z, length = Math.hypot(dx, dz);
  if (length < 0.001) return;
  const nx = -dz / length, nz = dx / length, half = wallThickness / 2;
  const offset = (point: THREE.Vector3, amount: number) => new THREE.Vector3(point.x + nx * amount, point.y, point.z + nz * amount);
  if (opening.opening_type === "window") {
    symbolStroke(group, offset(start, -half), offset(end, -half), "window", appearance);
    symbolStroke(group, offset(start, half), offset(end, half), "window", appearance);
    symbolStroke(group, offset(start, -half), offset(start, half), "window", appearance);
    symbolStroke(group, offset(end, -half), offset(end, half), "window", appearance);
  } else {
    symbolStroke(group, start, end, "door", appearance, .45);
    symbolStroke(group, offset(start, -half), offset(start, half), "door", appearance, .45);
    symbolStroke(group, offset(end, -half), offset(end, half), "door", appearance, .45);
  }
}


// Orthogonal cell union keeps the offset watertight, including when narrow recesses close.
function apronGeometry(rooms: FloorPlan["rooms"], walls: Wall[]) {
  const polygons = rooms.map(room => room.boundary);
  if (!polygons.length || polygons.some(p => p.length < 3 || p.some((a, i) => {
    const b = p[(i + 1) % p.length];
    return !Number.isFinite(a.x) || !Number.isFinite(a.y) || (a.x !== b.x && a.y !== b.y);
  })) || walls.some(w => w.start.x !== w.end.x && w.start.y !== w.end.y)) return null;
  const rects = walls.map(w => { const h = ((w as Wall & {presentationKind?:string}).presentationKind === "exterior" ? 1.8 : 1.05) / 2; return w.start.x === w.end.x ? [w.start.x-h,w.start.x+h,Math.min(w.start.y,w.end.y),Math.max(w.start.y,w.end.y)] : [Math.min(w.start.x,w.end.x),Math.max(w.start.x,w.end.x),w.start.y-h,w.start.y+h]; });
  const x0 = [...polygons.flatMap(p => p.map(v => v.x)), ...rects.flatMap(r => r.slice(0,2))];
  const y0 = [...polygons.flatMap(p => p.map(v => v.y)), ...rects.flatMap(r => r.slice(2,4))];
  const coords = (values: number[]) => [...new Set(values.flatMap(v => [v-APRON.width, v, v+APRON.width]))].sort((a,b) => a-b);
  const xs = coords(x0), ys = coords(y0), nx = xs.length-1, ny = ys.length-1;
  // ponytail: quadratic coordinate grid; use a polygon union library for unusually complex plans.
  if (nx * ny > 250000) return null;
  const inside = (x: number, y: number, p: Point[]) => {
    let hit = false;
    for (let i=0,j=p.length-1; i<p.length; j=i++) if ((p[i].y>y)!==(p[j].y>y) && x < (p[j].x-p[i].x)*(y-p[i].y)/(p[j].y-p[i].y)+p[i].x) hit = !hit;
    return hit;
  };
  const occupied = new Uint8Array(nx*ny), expanded = new Uint8Array(nx*ny), exterior = new Uint8Array(nx*ny);
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
    const x=(xs[i]+xs[i+1])/2, y=(ys[j]+ys[j+1])/2;
    if (polygons.some(p => inside(x,y,p)) || rects.some(r => x>r[0] && x<r[1] && y>r[2] && y<r[3])) occupied[j*nx+i]=1;
  }
  // Flood only the exterior, leaving enclosed courtyards untouched.
  const queue: number[] = [];
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) if ((i===0 || j===0 || i===nx-1 || j===ny-1) && !occupied[j*nx+i]) { exterior[j*nx+i]=1; queue.push(j*nx+i); }
  for (let q=0;q<queue.length;q++) { const k=queue[q], i=k%nx, j=Math.floor(k/nx); for (const [a,b] of [[i-1,j],[i+1,j],[i,j-1],[i,j+1]]) if (a>=0 && a<nx && b>=0 && b<ny && !occupied[b*nx+a] && !exterior[b*nx+a]) { exterior[b*nx+a]=1; queue.push(b*nx+a); } }
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) if (occupied[j*nx+i]) {
    for (let b=j;b>=0 && ys[b+1]>ys[j]-APRON.width;b--) for (let a=i;a>=0 && xs[a+1]>xs[i]-APRON.width;a--) expanded[b*nx+a]=1;
    for (let b=j;b<ny && ys[b]<ys[j+1]+APRON.width;b++) for (let a=i;a<nx && xs[a]<xs[i+1]+APRON.width;a++) expanded[b*nx+a]=1;
    for (let b=j;b>=0 && ys[b+1]>ys[j]-APRON.width;b--) for (let a=i;a<nx && xs[a]<xs[i+1]+APRON.width;a++) expanded[b*nx+a]=1;
    for (let b=j;b<ny && ys[b]<ys[j+1]+APRON.width;b++) for (let a=i;a>=0 && xs[a+1]>xs[i]-APRON.width;a--) expanded[b*nx+a]=1;
  }
  const slab = (i:number,j:number) => i>=0 && i<nx && j>=0 && j<ny && !!expanded[j*nx+i] && !!exterior[j*nx+i];
  const vertices:number[]=[];
  const quad=(a:number[],b:number[],c:number[],d:number[]) => vertices.push(...a,...b,...c,...a,...c,...d);
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) if (slab(i,j)) {
    const l=xs[i],r=xs[i+1],f=-ys[j],b=-ys[j+1],t=APRON.top,h=APRON.bottom;
    quad([l,t,f],[r,t,f],[r,t,b],[l,t,b]); quad([l,h,b],[r,h,b],[r,h,f],[l,h,f]);
    if (!slab(i-1,j)) quad([l,h,f],[l,t,f],[l,t,b],[l,h,b]);
    if (!slab(i+1,j)) quad([r,h,b],[r,t,b],[r,t,f],[r,h,f]);
    if (!slab(i,j-1)) quad([r,h,f],[r,t,f],[l,t,f],[l,h,f]);
    if (!slab(i,j+1)) quad([l,h,b],[l,t,b],[r,t,b],[r,h,b]);
  }
  if (!vertices.length) return null;
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3)); geometry.computeVertexNormals(); return geometry;
}

function dimensionLabel(text: string, x: number, z: number, appearance: CanvasAppearance, rotated = false) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 96;
  const context = canvas.getContext("2d")!; context.font = "600 72px system-ui, sans-serif"; context.textAlign = "center"; context.textBaseline = "middle"; context.fillStyle = visualizationColor("dimension", appearance); context.fillText(text, 256, 48);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(22, 4.125), new THREE.MeshBasicMaterial({map:texture, transparent:true, depthWrite:false, side:THREE.DoubleSide}));
  mesh.rotation.x = -Math.PI/2; if (rotated) mesh.rotation.z = Math.PI/2;
  mesh.position.set(x,.3,z); mesh.userData.vizLabel = "dimension"; mesh.userData.vizText = text; return mesh;
}

export function buildPlan(plan: FloorPlan, provisional=false, appearance: CanvasAppearance = "light") {
  const constructionHeight = 40;
  const roomTokens = ["room-1","room-2","room-3","room-4","room-5"];
  const colors = roomTokens.map(token => visualizationColor(token, appearance));
  const root = new THREE.Group(), foundation = new THREE.Group(), walls = new THREE.Group(), details = new THREE.Group(), symbols = new THREE.Group(), outlines = new THREE.Group(), labels = new THREE.Group(), dimensions = new THREE.Group();
  const foundationMaterial = new THREE.MeshStandardMaterial({ color: visualizationColor("wall-exterior", appearance), roughness: 1 });
  foundationMaterial.userData.vizColor = "wall-exterior";
  plan.rooms.forEach((room) => {
    const colorIndex=Array.from(room.id).reduce((hash,char)=>(hash*31+char.charCodeAt(0))>>>0,0)%colors.length;
    const shape = new THREE.Shape(); room.boundary.forEach((p, i) => i ? shape.lineTo(p.x, p.y) : shape.moveTo(p.x, p.y)); shape.closePath();
    if (!provisional) {
      const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false }), foundationMaterial);
      slab.rotation.x = -Math.PI / 2; slab.position.y = -1.21; foundation.add(slab);
    }
    const material = new THREE.MeshBasicMaterial({ color: colors[colorIndex], side: THREE.DoubleSide });
    material.userData.vizColor = roomTokens[colorIndex];
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
    mesh.rotation.x = -Math.PI / 2; root.add(mesh);
    if (!plan.walls.length) {
      const outline=[...room.boundary.map(p=>world(p,.15)),world(room.boundary[0],.15)];
      const outlineToken=provisional?"plan-provisional":"room-outline";
      outlines.add(line(outline,outlineToken,appearance));
    }
    const xs = room.boundary.map(p => p.x), ys = room.boundary.map(p => p.y);
    const rectangular = room.boundary.length === 4 && new Set(xs).size === 2 && new Set(ys).size === 2;
    const dimensions = rectangular ? `${((Math.max(...xs)-Math.min(...xs)) / 10).toFixed(1)} x ${((Math.max(...ys)-Math.min(...ys)) / 10).toFixed(1)} m` : "";
    const annotation = roomLabel(room.id, room.name, dimensions, room.boundary, appearance);
    if (annotation) labels.add(annotation);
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
    ? new THREE.MeshStandardMaterial({ color: visualizationColor("window",appearance), transparent: true, opacity: .55, depthWrite: false, roughness: .3 }) : null;
  if (window) window.userData.vizColor="window";
  const roomById = new Map(plan.rooms.map(room => [room.id, room]));
  const retainedWalls = plan.walls.filter(wall => {
    const rooms = wall.room_ids.map(id => roomById.get(id));
    if (wall.kind === "exterior" && rooms.length && rooms.every(room => room?.room_type === "veranda")) return false;
    if (wall.kind === "exterior" && rooms.length && rooms.every(room => room?.room_type === "garage") &&
        (wall.exterior_side === "south" || (wall.exterior_side == null && Math.abs(wall.start.y-wall.end.y)<.001 && rooms.every(room => room && Math.abs(wall.start.y-Math.min(...room.boundary.map(point=>point.y)))<.001)))) return false;
    return distance(wall.start, wall.end) >= .001;
  }).map(wall => {
    const types = wall.room_ids.map(id => roomById.get(id)?.room_type).filter(Boolean);
    const exposed = wall.kind === "exterior" || (types.includes("veranda") && types.some(type => type !== "veranda"));
    return {...wall, presentationKind: exposed ? "exterior" : "shared"} as Wall & {presentationKind:"exterior"|"shared"};
  });
  const joins = retainedWalls.map(() => ({ cuts: [] as [number, number][], before: 0, after: 0 }));
  const thicknessOf = (wall: Wall & {presentationKind?:string}) => wall.presentationKind === "exterior" ? 1.8 : 1.05;
  // ponytail: quadratic perpendicular-junction scan; use polygon union if larger or non-orthogonal plans require it.
  for (let i = 0; i < retainedWalls.length; i++) for (let j = i + 1; j < retainedWalls.length; j++) {
    const a = retainedWalls[i], b = retainedWalls[j], al = distance(a.start, a.end), bl = distance(b.start, b.end);
    const ax = (a.end.x-a.start.x)/al, ay = (a.end.y-a.start.y)/al;
    const bx = (b.end.x-b.start.x)/bl, by = (b.end.y-b.start.y)/bl;
    const cross = ax*by-ay*bx;
    if (Math.abs(cross) < .9999) continue;
    const x = b.start.x-a.start.x, y = b.start.y-a.start.y;
    const at = (x*by-y*bx)/cross, bt = (x*ay-y*ax)/cross;
    if (at < -.001 || at > al+.001 || bt < -.001 || bt > bl+.001) continue;
    const first = b.presentationKind === "exterior" && a.presentationKind !== "exterior" ? j : a.presentationKind === b.presentationKind ? (a.id.localeCompare(b.id) <= 0 ? i : j) : i;
    const second = first === i ? j : i, primary = retainedWalls[first], secondary = retainedWalls[second];
    const pt = first === i ? at : bt, st = first === i ? bt : at, plen = first === i ? al : bl;
    const halfPrimary = thicknessOf(primary)/2, halfSecondary = thicknessOf(secondary)/2;
    joins[second].cuts.push([st-halfPrimary, st+halfPrimary]);
    if (pt < .001) { joins[first].before = Math.max(joins[first].before, halfSecondary); }
    if (pt > plen-.001) { joins[first].after = Math.max(joins[first].after, halfSecondary); }
  }
  for (const [index, wall] of retainedWalls.entries()) {
    const length = distance(wall.start, wall.end), ux = (wall.end.x-wall.start.x)/length, uy = (wall.end.y-wall.start.y)/length;
    const adjacentThickness = (point:Point,direction:number) => Math.max(0,...retainedWalls.map((other,otherIndex)=>{
      if(otherIndex===index)return 0;
      const a=(other.start.x-point.x)*ux+(other.start.y-point.y)*uy,b=(other.end.x-point.x)*ux+(other.end.y-point.y)*uy;
      const offset=Math.abs((other.start.x-point.x)*uy-(other.start.y-point.y)*ux),endOffset=Math.abs((other.end.x-point.x)*uy-(other.end.y-point.y)*ux);
      return offset<.001&&endOffset<.001&&Math.min(a,b)<=.001&&Math.max(a,b)>=-.001&&(direction<0?Math.min(a,b)<-.001:Math.max(a,b)>.001)?thicknessOf(other):0;
    }));
    if (joins[index].before && adjacentThickness(wall.start,-1) >= thicknessOf(wall)) joins[index].before = 0;
    if (joins[index].after && adjacentThickness(wall.end,1) >= thicknessOf(wall)) joins[index].after = 0;
  }
  const apron = new THREE.Group();
  if (!provisional) {
    const footprintWalls = retainedWalls.filter(wall => wall.presentationKind === "exterior").map(wall => ({...wall, start:{...wall.start}, end:{...wall.end}}));
    const geometry = apronGeometry(plan.rooms, footprintWalls);
    if (geometry) { const material = new THREE.MeshStandardMaterial({color:visualizationColor("apron", appearance), roughness:1}); material.userData.vizColor = "apron"; apron.add(new THREE.Mesh(geometry, material)); }
  }
  for (const [index, wall] of retainedWalls.entries()) {
    const length = distance(wall.start, wall.end); if (length < 0.001) continue;
    const dx = (wall.end.x - wall.start.x) / length, dz = -(wall.end.y - wall.start.y) / length;
    const thickness = thicknessOf(wall), material = wall.presentationKind === "exterior" ? exterior : interior;
    if (!provisional) boxBetween(foundation, wall, -joins[index].before, length + joins[index].after, -1.21, -.02, thickness, foundationMaterial);
    const addSolid = (start: number, end: number) => {
      if (end - start < .001) return;
      if (start === 0) start -= joins[index].before;
      if (end === length) end += joins[index].after;
      let spans: [number, number][] = [[start, end]];
      for (const [from, to] of joins[index].cuts) spans = spans.flatMap(([a, b]) =>
        to <= a || from >= b ? [[a, b]] : [[a, Math.min(b, from)], [Math.max(a, to), b]]);
      for (const [a, b] of spans) boxBetween(walls, wall, a, b, 0, constructionHeight, thickness, material);
    };
    let cursor = 0;
    for (const { start, end, opening } of openingsOnWall(wall, plan.openings)) {
      addSolid(cursor, start);
      const isWindow = opening.opening_type === "window";
      if (isWindow) {
        const sill = 9, head = 21;
        boxBetween(details, wall, start, end, 0, sill, thickness, material);
        if (head > sill && window) boxBetween(details, wall, start, end, sill, head, Math.min(.35, thickness * .4), window);
        const startPoint = new THREE.Vector3(wall.start.x + dx * start, .25, -wall.start.y + dz * start), endPoint = new THREE.Vector3(wall.start.x + dx * end, .25, -wall.start.y + dz * end);
        addOpeningSymbol(symbols, startPoint, endPoint, opening, appearance, thickness);
      }
      const lintelBottom = isWindow ? 21 : 22;
      let lintel: THREE.Mesh | undefined;
      if (opening.purpose === "cased_opening") {
        const radius = Math.min((end - start) / 2, lintelBottom);
        const shape = new THREE.Shape();
        shape.moveTo(0, lintelBottom - radius);
        shape.absarc((end - start) / 2, lintelBottom - radius, radius, Math.PI, 0, true);
        shape.lineTo(end - start, constructionHeight); shape.lineTo(0, constructionHeight); shape.closePath();
        const archMaterial = material.clone();
        archMaterial.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), constructionHeight)];
        lintel = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 32 }), archMaterial);
        lintel.position.set(wall.start.x + dx * start + dz * thickness / 2, 0, -wall.start.y + dz * start - dx * thickness / 2);
        lintel.rotation.y = -Math.atan2(dz, dx); lintel.userData.arch = true; details.add(lintel);
        // Close the clipped arch at the cut height without filling its opening.
        for (const side of [0, 1]) {
          const cap = new THREE.Mesh(new THREE.PlaneGeometry(1, thickness), material);
          cap.rotation.set(-Math.PI/2, 0, -Math.atan2(dz, dx));
          cap.userData.archCap = { side, radius, width:end-start, base:lintelBottom-radius, x:wall.start.x+dx*start, z:-wall.start.y+dz*start, dx, dz };
          details.add(cap);
        }
      } else lintel = boxBetween(details, wall, start, end, lintelBottom, constructionHeight, thickness, material);
      if (lintel) lintel.userData.lintelBottom = lintelBottom;
      if (opening.opening_type === "door" && opening.purpose !== "cased_opening") {
        const startPoint = new THREE.Vector3(wall.start.x + dx * start, .25, -wall.start.y + dz * start), endPoint = new THREE.Vector3(wall.start.x + dx * end, .25, -wall.start.y + dz * end);
        addOpeningSymbol(symbols, startPoint, endPoint, opening, appearance, thickness);
        if (door) boxBetween(details, wall, start, end, .04, .16, .2, door);
      }
      cursor = Math.max(cursor, end);
    }
    addSolid(cursor, length);
  }
  const extent = plan.rooms.length ? plan.rooms.flatMap(room => room.boundary) : plan.boundary;
  const xs = extent.map(p => p.x), ys = extent.map(p => p.y), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  dimensions.add(line([world({x:minX,y:maxY+13}, .3), world({x:maxX,y:maxY+13}, .3)], "dimension", appearance));
  dimensions.add(line([world({x:maxX+13,y:minY}, .3), world({x:maxX+13,y:maxY}, .3)], "dimension", appearance));
  for (const x of [minX, maxX]) dimensions.add(line([world({x,y:maxY+11}, .3), world({x,y:maxY+15}, .3)], "dimension", appearance));
  for (const y of [minY, maxY]) dimensions.add(line([world({x:maxX+11,y}, .3), world({x:maxX+15,y}, .3)], "dimension", appearance));
  dimensions.add(dimensionLabel(`${((maxX-minX)/10).toFixed(1)} m`, (minX+maxX)/2, -maxY-16, appearance));
  dimensions.add(dimensionLabel(`${((maxY-minY)/10).toFixed(1)} m`, maxX+16, -(minY+maxY)/2, appearance, true));

  root.add(apron, foundation, walls, details, symbols, outlines, labels, dimensions);
  return { root, apron, foundation, walls, details, symbols, outlines, labels, dimensions, constructionHeight, provisionalSymbols: !plan.walls.length };
}

export function presentPlan(model: ReturnType<typeof buildPlan>, mode: "2d" | "3d", height: number, labels: boolean, dimensions: boolean, progress = mode === "2d" ? 0 : 1) {
  const planView = progress === 0;
  const visibleHeight = Math.max(.22, height * progress);
  model.walls.scale.y = visibleHeight / model.constructionHeight;
  model.details.visible = !planView;
  const opacity = 1 - THREE.MathUtils.smoothstep(progress, 0, .4);
  for (const [group, value] of [[model.symbols, model.provisionalSymbols ? 1 : opacity]] as const) {
    group.visible = value > 0;
    group.traverse(object => {
      if (!(object instanceof THREE.Line || object instanceof THREE.Sprite || object instanceof THREE.Mesh)) return;
      if (!object.material.transparent) { object.material.transparent = true; object.material.needsUpdate = true; }
      object.material.opacity = value;
    });
  }
  model.dimensions.visible = dimensions;
  model.symbols.position.y = 0;
  model.outlines.position.y = 0;
  model.labels.visible = labels;
  model.labels.children.forEach(object => {
    object.position.y = .035;
    object.scale.x = object.userData.roomLabel.width as number;
  });
  model.details.traverse(object => {
    if (object instanceof THREE.Mesh && object.userData.archCap) {
      const cap = object.userData.archCap as {side:number; radius:number; width:number; base:number; x:number; z:number; dx:number; dz:number};
      const rise = visibleHeight-cap.base;
      const halfOpening = rise <= 0 ? cap.radius : rise >= cap.radius ? 0 : Math.sqrt(cap.radius**2-rise**2);
      const edge = cap.width/2 + (cap.side ? halfOpening : -halfOpening);
      const from = cap.side ? edge : 0, to = cap.side ? cap.width : edge;
      object.visible = rise >= 0 && visibleHeight < model.constructionHeight && to-from > .001;
      object.scale.x = Math.max(0,to-from);
      object.position.set(cap.x+cap.dx*(from+to)/2, visibleHeight, cap.z+cap.dz*(from+to)/2);
    }
    if (object instanceof THREE.Mesh && object.userData.arch) {
      const material = object.material as THREE.Material;
      material.clippingPlanes![0].constant = visibleHeight;
      object.visible = visibleHeight > 0;
    }
    const range = object.userData.verticalRange as [number, number] | undefined;
    if (!range) return;
    const [bottom, top] = range;
    const componentHeight = Math.max(0, Math.min(visibleHeight, top) - bottom);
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
