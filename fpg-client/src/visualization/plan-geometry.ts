import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { FloorPlan, Point, Room, Wall } from "./floor-plan";
import { openingsOnWall, WALL_THICKNESS } from "./wall-openings";
import { drawRoomDimensionLabel, drawRoomLabel, INTERNAL_DIMENSION_GLYPH_HEIGHT, ROOM_LABEL_TEXT, roomDisplayName, visualizationColor, type CanvasAppearance } from "./colors";
import { addWallContact, buildContactShading, groundContact } from "./contact-shading";
import { buildFloorFinishes } from "./floor-finishes";
import type { PlanDimension, RoomDimensionData } from "./plan-dimensions";

const world = (p: Point, height = 0) => new THREE.Vector3(p.x, height, -p.y);
const APRON = { width: 6, top: -.5, bottom: -1.5 };
export const FLOOR_SHADOW_OPACITY = .25;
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
function roomLabel(id: string, name: string, dimensions: string, points: Point[], appearance: CanvasAppearance, compact = false) {
  const regions = labelRegions(points);
  if (!regions.length) return null;
  const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!;
  const words = name.trim().split(/\s+/), variants = name.trim() ? [[name]] : [[]];
  for (let i = 1; i < words.length; i++) variants.push([words.slice(0,i).join(" "), words.slice(i).join(" ")]);
  let best: { lines:string[]; dimensions:string; width:number; height:number; scale:number; score:number; x:number; y:number; rotated:boolean } | null = null;
  for (const lines of variants) for (const shownDimensions of dimensions ? [dimensions, ""] : [""]) {
    context.font = compact ? ROOM_LABEL_TEXT.compactNameFont : ROOM_LABEL_TEXT.nameFont;
    const nameWidth = Math.max(...lines.map(line => context.measureText(line).width));
    context.font = ROOM_LABEL_TEXT.dimensionFont;
    const width = Math.ceil(Math.max(nameWidth, shownDimensions ? context.measureText(shownDimensions).width : 0) + 32);
    const height = lines.length * ROOM_LABEL_TEXT.lineStep + (shownDimensions ? 84 + 24 : 0) + 16;
    for (const region of regions) for (const rotated of [false, true]) {
      const scale = Math.min(compact ? (shownDimensions ? .0238 : .0255) : .034, (rotated ? region.height : region.width) / width, (rotated ? region.width : region.height) / height);
      const score = scale * (rotated ? .92 : 1) * (lines.length > 1 ? .97 : 1) * (dimensions && !shownDimensions ? .9 : 1);
      if (!best || score > best.score) best = { lines, dimensions:shownDimensions, width, height, scale, score, x:region.x, y:region.y, rotated };
    }
  }
  if (!best || best.scale <= 0) return null;
  const textureLimit = 1024;
  const rasterScale = Math.min(1, textureLimit / Math.max(best.width, best.height));
  canvas.width = Math.min(textureLimit, Math.ceil(best.width * rasterScale));
  canvas.height = Math.min(textureLimit, Math.ceil(best.height * rasterScale));
  drawRoomLabel(canvas, best.lines, best.dimensions, appearance, rasterScale);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  if (best.rotated) mesh.rotation.z = Math.PI / 2;
  mesh.position.set(best.x, .04, -best.y);
  mesh.scale.set(best.width * best.scale, best.height * best.scale, 1);
  const glyphHeight=(best.lines.length?100:77)*best.scale;
  mesh.userData.dimensionGlyphHeight=glyphHeight;
  mesh.userData.roomLabel = { id, name, lines:best.lines, dimensions:best.dimensions, width:best.width * best.scale, height:best.height * best.scale, glyphHeight, rasterScale };
  return mesh;
}
export interface RoomAnnotationBounds { center:Point; width:number; height:number; rotation:number }
export interface RoomAnnotationLayout { center:Point; name?:RoomAnnotationBounds; measurement?:RoomAnnotationBounds; combinedBounds:RoomAnnotationBounds; nameOffset:{x:number;z:number}; measurementOffset:{x:number;z:number} }
function roomAnnotation(name:string,measurement:string,points:Point[],appearance:CanvasAppearance){
  const regions=labelRegions(points);if(!regions.length)return null;
  const measureLines=(lines:string[],font:string)=>{
    const canvas=document.createElement("canvas"),context=canvas.getContext("2d")!;context.font=font;
    const metrics=lines.map(line=>context.measureText(line));
    const width=Math.ceil(Math.max(0,...metrics.map(item=>item.width))+24),lineHeight=ROOM_LABEL_TEXT.lineStep;
    const glyphHeight=Math.max(0,...metrics.map(item=>(item.actualBoundingBoxAscent||0)+(item.actualBoundingBoxDescent||0)));
    return {width,height:Math.ceil(Math.max(1,lines.length)*lineHeight+24),glyphHeight,lineHeight};
  };
  const words=name.trim().split(/\s+/),variants:string[][]=name.trim()?[words]:[[]];
  for(let i=1;i<words.length;i++)variants.push([words.slice(0,i).join(" "),words.slice(i).join(" ")]);
  const nameFont=measurement?ROOM_LABEL_TEXT.compactNameFont:ROOM_LABEL_TEXT.nameFont;
  const measurementLines=measurement?[measurement]:[];
  const measureSize=measureLines(measurementLines,ROOM_LABEL_TEXT.dimensionFont);
  const fits=(scale:number,nameSize:ReturnType<typeof measureLines>,region:{width:number;height:number},rotated:boolean)=>{
    const normal=Math.min(.034,scale),compact=Math.min(.0255,scale),dimension=Math.min(.0238,scale);
    const rotatedWidth=rotated?region.height:region.width,rotatedHeight=rotated?region.width:region.height;
    const nameAloneWidth=nameSize.width*normal,nameAloneHeight=nameSize.height*normal;
    const measureWidth=measureSize.width*dimension,measureHeight=measureSize.height*dimension;
    const namePresentationScale=measurement?compact:normal,nameWidth=nameSize.width*namePresentationScale,nameHeight=nameSize.height*namePresentationScale;
    const gap=measurement?nameSize.glyphHeight*compact*.2:0;
    const combinedWidth=measurement?Math.max(nameWidth,measureWidth):nameWidth,combinedHeight=nameHeight+(measurement?measureHeight+gap:0);
    return nameAloneWidth<=rotatedWidth&&nameAloneHeight<=rotatedHeight&&(!measurement||(measureWidth<=rotatedWidth&&measureHeight<=rotatedHeight))&&combinedWidth<=rotatedWidth&&combinedHeight<=rotatedHeight;
  };
  let best:{lines:string[];region:{x:number;y:number;width:number;height:number};rotated:boolean;scale:number;nameSize:ReturnType<typeof measureLines>}|null=null;
  const findBest=(rotated:boolean)=>{
    let candidate=best;
    for(const lines of variants){
      const nameSize=measureLines(lines,nameFont);
      for(const region of regions){
        let low=0,high=.034;
        for(let step=0;step<20;step++){const mid=(low+high)/2;if(fits(mid,nameSize,region,rotated))low=mid;else high=mid;}
        if(low>0&&(!candidate||low>candidate.scale))candidate={lines,region,rotated,scale:low,nameSize};
      }
    }
    return candidate;
  };
  const horizontal=findBest(false),rotated=horizontal&&horizontal.scale>=.015?null:findBest(true);
  best=horizontal&&horizontal.scale>=.015?horizontal:rotated&&rotated.rotated&&rotated.scale>=.015?rotated:horizontal;
  if(!best||best.scale<=0)return null;
  const group=new THREE.Group();group.position.set(best.region.x,.04,-best.region.y);group.rotation.y=best.rotated?Math.PI/2:0;
  const make=(lines:string[],font:string,color:string,size:ReturnType<typeof measureLines>,role:"name"|"measurement")=>{
    if(!lines.length)return null;
    const canvas=document.createElement("canvas");canvas.width=size.width;canvas.height=size.height;
    const context=canvas.getContext("2d")!;context.font=font;context.textAlign="center";context.textBaseline="middle";context.fillStyle=visualizationColor(color,appearance);
    lines.forEach((line,index)=>context.fillText(line,canvas.width/2,canvas.height/2+(index-(lines.length-1)/2)*size.lineHeight));
    const scale=role==="name"?Math.min(measurement ? .0255 : .034,best!.scale):Math.min(.0238,best!.scale);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(size.width,size.height),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
    mesh.scale.setScalar(scale);mesh.rotation.x=-Math.PI/2;mesh.renderOrder=2;mesh.userData.vizColor=color;
    const glyphRatio=size.glyphHeight/size.height;mesh.userData.dimensionGlyphHeight=size.glyphHeight*scale;mesh.userData.glyphRatio=glyphRatio;
    if(role==="measurement")mesh.userData.roomDimensionText=lines.join(" ");
    if(role==="name")mesh.userData.roomLabel={lines,dimensions:"",rasterScale:1,compact:!!measurement,width:size.width*scale,height:size.height*scale,glyphHeight:size.glyphHeight*scale,annotationScale:scale,rotated:best!.rotated,role,sourceText:lines.join(" ")};
    return mesh;
  };
  const nameMesh=make(best.lines,nameFont,"room-label",best.nameSize,"name"),dimensionMesh=make(measurementLines,ROOM_LABEL_TEXT.dimensionFont,"room-dimension",measureSize,"measurement");
  const nameScale=measurement?Math.min(.0255,best.scale):Math.min(.034,best.scale),dimensionScale=Math.min(.0238,best.scale);
  const nameHeight=best.nameSize.height*nameScale,dimensionHeight=measurement?measureSize.height*dimensionScale:0;
  const nameGlyph=best.nameSize.glyphHeight*nameScale,gap=measurement?nameGlyph*.2:0;
  const nameOffset={x:0,z:measurement?-(dimensionHeight/2+gap/2):0};
  const measurementOffset={x:0,z:measurement?nameHeight/2+gap/2:0};
  if(nameMesh)nameMesh.position.set(nameOffset.x,.01,nameOffset.z);
  if(dimensionMesh)dimensionMesh.position.set(measurementOffset.x,.01,measurementOffset.z);
  if(nameMesh)group.add(nameMesh);if(dimensionMesh)group.add(dimensionMesh);
  const oriented=(offset:{x:number;z:number},width:number,height:number):RoomAnnotationBounds=>({center:{x:best!.region.x+(best!.rotated?offset.z:offset.x),y:best!.region.y+(best!.rotated?offset.x:-offset.z)},width:best!.rotated?height:width,height:best!.rotated?width:height,rotation:best!.rotated?Math.PI/2:0});
  const nameBounds=nameMesh?oriented(nameOffset,best.nameSize.width*nameScale,best.nameSize.height*nameScale):undefined;
  const measurementBounds=dimensionMesh?oriented(measurementOffset,measureSize.width*dimensionScale,measureSize.height*dimensionScale):undefined;
  const blockWidth=measurement?Math.max(best.nameSize.width*nameScale,measureSize.width*dimensionScale):best.nameSize.width*nameScale,blockHeight=nameHeight+dimensionHeight+gap;
  const layout:RoomAnnotationLayout={center:{x:best.region.x,y:best.region.y},name:nameBounds,measurement:measurementBounds,combinedBounds:{center:{x:best.region.x,y:best.region.y},width:best.rotated?blockHeight:blockWidth,height:best.rotated?blockWidth:blockHeight,rotation:best.rotated?Math.PI/2:0},nameOffset,measurementOffset};
  group.userData.roomAnnotation={nameMesh,dimensionMesh,rotated:best.rotated,scale:best.scale,gap,nameScaleNormal:Math.min(.034,best.scale),nameScaleCompact:Math.min(.0255,best.scale),measurementScale:Math.min(.0238,best.scale),layout};
  return group;
}
function boxBetween(group: THREE.Group, wall: Wall, start: number, end: number, bottom: number, top: number, thickness: number, material: THREE.Material | THREE.Material[]) {
  if (end - start < 0.001 || top <= bottom) return;
  const length = distance(wall.start, wall.end), dx = (wall.end.x - wall.start.x) / length, dz = -(wall.end.y - wall.start.y) / length;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(end - start, top - bottom, thickness), material);
  mesh.userData.verticalRange = [bottom, top];
  mesh.position.set(wall.start.x + dx * (start + end) / 2, (bottom + top) / 2, -wall.start.y + dz * (start + end) / 2);
  mesh.rotation.y = -Math.atan2(dz, dx); group.add(mesh);
  return mesh;
}
// Batches with the same material and height range can use the existing vertical cut.
function batchOpeningTrim(group: THREE.Group) {
  const batches = new Map<string, THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>[]>();
  for (const object of group.children) {
    const mesh = object as THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
    const key = `${mesh.material.id}:${mesh.userData.verticalRange.join(",")}`;
    const batch = batches.get(key) ?? [];
    batch.push(mesh);
    batches.set(key, batch);
  }
  for (const [first, ...rest] of batches.values()) {
    if (!rest.length) continue;
    const batch = [first, ...rest];
    const geometry = mergeGeometries(batch.map(mesh => mesh.geometry.rotateY(mesh.rotation.y).translate(mesh.position.x, 0, mesh.position.z)));
    if (!geometry) {
      for (const mesh of batch) mesh.geometry.translate(-mesh.position.x, 0, -mesh.position.z).rotateY(-mesh.rotation.y);
      continue;
    }
    for (const mesh of batch) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    const mesh = new THREE.Mesh(geometry, first.material);
    mesh.position.y = first.position.y;
    mesh.userData.verticalRange = first.userData.verticalRange;
    group.add(mesh);
  }
}
// Split only longitudinal triangles at spatial-region boundaries; caps keep their construction material.
function assignFaceIntervals(source: THREE.BufferGeometry, origin: number, intervals: { start:number; end:number; sides:THREE.Material[] }[], interior: THREE.Material, exterior: THREE.Material, spans: [number,number][] = [[-Infinity,Infinity]], caps?: {start:THREE.Material;end:THREE.Material}) {
  const geometry = source.index ? source.toNonIndexed() : source;
  const positions = geometry.getAttribute("position"), normals = geometry.getAttribute("normal"), uvs = geometry.getAttribute("uv");
  const buckets: number[][] = [[], [], [], [], [], []];
  type Vertex = number[];
  const clip = (polygon: Vertex[], boundary: number, above: boolean) => polygon.flatMap((a, i) => {
    const b = polygon[(i + 1) % polygon.length], ain = above ? a[0] >= boundary : a[0] <= boundary, bin = above ? b[0] >= boundary : b[0] <= boundary;
    if (ain === bin) return ain ? [b] : [];
    const t = (boundary - a[0]) / (b[0] - a[0]), crossing = a.map((v, j) => v + (b[j]-v)*t);
    return ain ? [crossing] : [crossing, b];
  });
  for (let i = 0; i < positions.count; i += 3) {
    const triangle = [0,1,2].map(j => [positions.getX(i+j),positions.getY(i+j),positions.getZ(i+j),normals.getX(i+j),normals.getY(i+j),normals.getZ(i+j),uvs.getX(i+j),uvs.getY(i+j)]);
    const z = normals.getZ(i);
    const regions = Math.abs(z) > .999 ? intervals : [{start:-Infinity,end:Infinity,sides:[]}];
    const parts = regions.flatMap(region => spans.map(([start,end]) => ({...region,start:Math.max(region.start,start),end:Math.min(region.end,end)})).filter(part => part.end > part.start));
    for (const part of parts) {
      let polygon = triangle;
      if (Number.isFinite(part.start)) polygon = clip(polygon, part.start-origin, true);
      if (polygon.length && Number.isFinite(part.end)) polygon = clip(polygon, part.end-origin, false);
      const x = normals.getX(i);
      const endpoint = caps && Math.abs(x) > .999 ? (x > 0 ? caps.end : caps.start) : null;
      const face = Math.abs(z) > .999 ? part.sides[z > 0 ? 0 : 1] : null;
      const materialIndex = endpoint ? (endpoint === caps?.start ? 4 : 5)
        : normals.getY(i) > .999 || (!caps && normals.getY(i) < -.001) ? 3 : face === interior ? 1 : face === exterior ? 2 : 0;
      const bucket = buckets[materialIndex];
      for (let j=1;j+1<polygon.length;j++) bucket.push(...polygon[0],...polygon[j],...polygon[j+1]);
    }
  }
  const result = new THREE.BufferGeometry(), pos:number[] = [], normal:number[] = [], uv:number[] = [];
  let offset=0;
  buckets.forEach((bucket, materialIndex) => {
    for (let i=0;i<bucket.length;i+=8) { pos.push(...bucket.slice(i,i+3)); normal.push(...bucket.slice(i+3,i+6)); uv.push(...bucket.slice(i+6,i+8)); }
    const count=bucket.length/8; if (count) result.addGroup(offset,count,materialIndex); offset+=count;
  });
  result.setAttribute("position",new THREE.Float32BufferAttribute(pos,3)); result.setAttribute("normal",new THREE.Float32BufferAttribute(normal,3)); result.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  if (geometry !== source) geometry.dispose(); source.dispose();
  return result;
}
function symbolStroke(group: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, token: string, appearance: CanvasAppearance, width = .32) {
  const dx = end.x-start.x, dz = end.z-start.z, length = Math.hypot(dx, dz);
  if (length < .001) return;
  const material = new THREE.MeshBasicMaterial({ color: visualizationColor(token, appearance), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.userData.vizColor = token;
  const stroke = new THREE.Mesh(new THREE.PlaneGeometry(length, width), material);
  stroke.position.set((start.x+end.x)/2, start.y, (start.z+end.z)/2);
  stroke.rotation.set(-Math.PI/2, 0, -Math.atan2(dz, dx)); group.add(stroke);
  return stroke;
}
function addOpeningSymbol(group: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, opening: FloorPlan["openings"][number], appearance: CanvasAppearance, wallThickness = 1.8, showStart = true, showEnd = true) {
  if (opening.purpose === "cased_opening" || opening.purpose === "open_passage") return;
  if (opening.opening_type !== "door" && opening.opening_type !== "window") return;
  const dx = end.x - start.x, dz = end.z - start.z, length = Math.hypot(dx, dz);
  if (length < 0.001) return;
  const nx = -dz / length, nz = dx / length, half = wallThickness / 2;
  const offset = (point: THREE.Vector3, amount: number) => new THREE.Vector3(point.x + nx * amount, point.y, point.z + nz * amount);
  if (opening.opening_type === "window") {
    const width = .26, rail = half - width / 2;
    symbolStroke(group, offset(start, -rail), offset(end, -rail), "window-plan-frame", appearance, width);
    const glazing = symbolStroke(group, start, end, "window-plan-glass", appearance, wallThickness - 2 * width);
    if (glazing) glazing.renderOrder = -1;
    symbolStroke(group, offset(start, rail), offset(end, rail), "window-plan-frame", appearance, width);
    if (showStart) symbolStroke(group, offset(start, -half), offset(start, half), "window-plan-frame", appearance, width);
    if (showEnd) symbolStroke(group, offset(end, -half), offset(end, half), "window-plan-frame", appearance, width);
  } else {
    symbolStroke(group, start, end, "door-plan", appearance);
    if (showStart) symbolStroke(group, offset(start, -half), offset(start, half), "door-plan", appearance);
    if (showEnd) symbolStroke(group, offset(end, -half), offset(end, half), "door-plan", appearance);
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
  const edges: Parameters<typeof groundContact>[0] = [];
  const quad=(a:number[],b:number[],c:number[],d:number[]) => vertices.push(...a,...b,...c,...a,...c,...d);
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) if (slab(i,j)) {
    const l=xs[i],r=xs[i+1],f=-ys[j],b=-ys[j+1],t=APRON.top,h=APRON.bottom;
    quad([l,t,f],[r,t,f],[r,t,b],[l,t,b]); quad([l,h,b],[r,h,b],[r,h,f],[l,h,f]);
    if (!slab(i-1,j)) { quad([l,h,f],[l,t,f],[l,t,b],[l,h,b]); edges.push([[l,f],[l,b]]); }
    if (!slab(i+1,j)) { quad([r,h,b],[r,t,b],[r,t,f],[r,h,f]); edges.push([[r,b],[r,f]]); }
    if (!slab(i,j-1)) { quad([r,h,f],[r,t,f],[l,t,f],[l,h,f]); edges.push([[r,f],[l,f]]); }
    if (!slab(i,j+1)) { quad([l,h,b],[l,t,b],[r,t,b],[r,h,b]); edges.push([[l,b],[r,b]]); }
  }
  if (!vertices.length) return null;
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3)); geometry.computeVertexNormals(); return { geometry, edges };
}

function dimensionLabel(text: string, x: number, z: number, appearance: CanvasAppearance, rotated = false) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 96;
  const context = canvas.getContext("2d")!; context.font = "600 72px system-ui, sans-serif"; context.textAlign = "center"; context.textBaseline = "middle"; context.fillStyle = visualizationColor("dimension", appearance); context.fillText(text, 256, 48);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(22, 4.125), new THREE.MeshBasicMaterial({map:texture, transparent:true, depthWrite:false, side:THREE.DoubleSide}));
  mesh.rotation.x = -Math.PI/2; if (rotated) mesh.rotation.z = Math.PI/2;
  mesh.position.set(x,.3,z); mesh.renderOrder = 2; mesh.userData.vizLabel = "dimension"; mesh.userData.vizText = text; return mesh;
}

export interface DimensionExtents { minX:number; maxX:number; minY:number; maxY:number }
export interface DimensionPlacement { offset:number; tickLength:number; labelGap:number; horizontalSide:"positiveY"|"negativeY"; verticalSide:"positiveX"|"negativeX" }
export function buildDimensions(extents: DimensionExtents, appearance: CanvasAppearance = "light", placement: DimensionPlacement = {offset:13,tickLength:4,labelGap:3,horizontalSide:"positiveY",verticalSide:"positiveX"}) {
  const {minX,maxX,minY,maxY}=extents, {offset,tickLength,labelGap,horizontalSide,verticalSide}=placement;
  const group=new THREE.Group(), halfTick=tickLength/2;
  const horizontalY=horizontalSide==="positiveY"?maxY+offset:minY-offset;
  const verticalX=verticalSide==="positiveX"?maxX+offset:minX-offset;
  const segment=(a:Point,b:Point)=>group.add(line([world(a,.3),world(b,.3)],"dimension",appearance));
  segment({x:minX,y:horizontalY},{x:maxX,y:horizontalY});
  segment({x:verticalX,y:minY},{x:verticalX,y:maxY});
  for(const x of [minX,maxX]) segment({x,y:horizontalY-halfTick},{x,y:horizontalY+halfTick});
  for(const y of [minY,maxY]) segment({x:verticalX-halfTick,y},{x:verticalX+halfTick,y});
  const horizontalLabelY=horizontalY+(horizontalSide==="positiveY"?labelGap:-labelGap);
  const verticalLabelX=verticalX+(verticalSide==="positiveX"?labelGap:-labelGap);
  group.add(dimensionLabel(`${((maxX-minX)/10).toFixed(1)} m`,(minX+maxX)/2,-horizontalLabelY,appearance));
  group.add(dimensionLabel(`${((maxY-minY)/10).toFixed(1)} m`,verticalLabelX,-(minY+maxY)/2,appearance,true));
  return group;
}

export interface PlanDimensionPlacement {
  boundary?: Point[];
  innerOffset?: number;
  outerOffset?: number;
  tickLength?: number;
  labelGap?: number;
  extensionGap?: number;
  extensionOvershoot?: number;
}

function measuredDimensionLabel(text: string, size: number, appearance: CanvasAppearance) {
  const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!;
  context.font = ROOM_LABEL_TEXT.dimensionFont;
  const metrics=context.measureText(text),glyphPixels=(metrics.actualBoundingBoxAscent||0)+(metrics.actualBoundingBoxDescent||0);
  canvas.width=Math.ceil(metrics.width+24);
  canvas.height=Math.ceil(glyphPixels+24);
  const draw = canvas.getContext("2d")!;
  draw.font = ROOM_LABEL_TEXT.dimensionFont;
  draw.textAlign = "center"; draw.textBaseline = "middle";
  draw.fillStyle = visualizationColor("dimension", appearance);
  draw.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const worldPerPixel = INTERNAL_DIMENSION_GLYPH_HEIGHT / glyphPixels * size;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(canvas.width * worldPerPixel, canvas.height * worldPerPixel), new THREE.MeshBasicMaterial({ map:texture, transparent:true, depthTest:true, depthWrite:false, side:THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  mesh.userData.vizLabel = "dimension";
  mesh.userData.vizText = text;
  mesh.userData.glyphRatio = glyphPixels/canvas.height;
  mesh.userData.dimensionGlyphHeight=INTERNAL_DIMENSION_GLYPH_HEIGHT*size;
  return mesh;
}

/** Render pure plan measurements into independently toggleable overall and detailed groups. */
export function buildPlanDimensions(measurements: PlanDimension[], appearance: CanvasAppearance = "light", placement: PlanDimensionPlacement = {}) {
  const overall = new THREE.Group(), detailed = new THREE.Group();
  overall.userData.planDimensionGroup = "overall";
  detailed.userData.planDimensionGroup = "detailed";
  const innerOffset = placement.innerOffset ?? 13, outerOffset = placement.outerOffset ?? 22;
  const tickLength = placement.tickLength ?? 3, labelGap = placement.labelGap ?? 2.5;
  const extensionGap = placement.extensionGap ?? 1, extensionOvershoot = placement.extensionOvershoot ?? 1;
  const points = placement.boundary?.length ? placement.boundary : measurements.flatMap(item => [...item.references]);
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const centerX = xs.length ? (Math.min(...xs)+Math.max(...xs))/2 : 0;
  const centerY = ys.length ? (Math.min(...ys)+Math.max(...ys))/2 : 0;
  const hasDetailed = measurements.some(item => item.category === "exterior");
  const overallOffset = hasDetailed ? outerOffset : innerOffset;
  const inside = (point: Point) => {
    const polygon = placement.boundary;
    if (!polygon || polygon.length < 3) return false;
    let contained = false;
    for (let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
      const a=polygon[i], b=polygon[j];
      if ((a.y>point.y)!==(b.y>point.y) && point.x < (b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x) contained=!contained;
    }
    return contained;
  };
  const addSegment = (group: THREE.Group, a: Point, b: Point, token: string, opacity: number) => {
    const segment = line([world(a,.3),world(b,.3)],token,appearance);
    const material = segment.material as THREE.LineBasicMaterial;
    material.transparent = opacity < 1;
    material.opacity = opacity;
    group.add(segment);
  };
  for (const measurement of measurements) {
    const isOverall = measurement.category === "overall";
    const group = isOverall ? overall : detailed;
    const measurementGroup = new THREE.Group();
    measurementGroup.userData.priority = measurement.priority;
    measurementGroup.userData.axis = measurement.axis;
    measurementGroup.userData.category = measurement.category;
    const opacity = isOverall ? .9 : .7;
    const token = "dimension";
    const offset = isOverall ? overallOffset : innerOffset;
    const axis = measurement.axis;
    let side = 1;
    if (!isOverall) {
      const refMid = {x:(measurement.references[0].x+measurement.references[1].x)/2,y:(measurement.references[0].y+measurement.references[1].y)/2};
      const probe = .01;
      const positive = axis === "x" ? {x:refMid.x,y:refMid.y+probe} : {x:refMid.x+probe,y:refMid.y};
      const negative = axis === "x" ? {x:refMid.x,y:refMid.y-probe} : {x:refMid.x-probe,y:refMid.y};
      if (placement.boundary?.length) side = inside(positive) ? -1 : inside(negative) ? 1 : (axis === "x" ? refMid.y >= centerY : refMid.x >= centerX) ? 1 : -1;
      else side = (axis === "x" ? refMid.y >= centerY : refMid.x >= centerX) ? 1 : -1;
    }
    const start = measurement.start, end = measurement.end;
    const a = axis === "x"
      ? {x:start.x,y:(side > 0 ? maxY : minY)+side*offset}
      : {x:(side > 0 ? maxX : minX)+side*offset,y:start.y};
    const b = axis === "x" ? {x:end.x,y:a.y} : {x:a.x,y:end.y};
    addSegment(measurementGroup,a,b,token,opacity);
    for (const [index, endpoint] of [a,b].entries()) {
      const reference = measurement.references[index];
      const tickA = axis === "x" ? {x:endpoint.x,y:endpoint.y-tickLength/2} : {x:endpoint.x-tickLength/2,y:endpoint.y};
      const tickB = axis === "x" ? {x:endpoint.x,y:endpoint.y+tickLength/2} : {x:endpoint.x+tickLength/2,y:endpoint.y};
      addSegment(measurementGroup,tickA,tickB,token,opacity);
      const near = axis === "x" ? {x:reference.x,y:reference.y+side*extensionGap} : {x:reference.x+side*extensionGap,y:reference.y};
      const far = axis === "x" ? {x:endpoint.x,y:endpoint.y+side*extensionOvershoot} : {x:endpoint.x+side*extensionOvershoot,y:endpoint.y};
      addSegment(measurementGroup,near,far,"dimension",.45);
    }
    const text = `${(measurement.length/10).toFixed(1)} m`;
    const label = measuredDimensionLabel(text,isOverall ? .85 : .75,appearance);
    if (axis === "x") label.position.set((start.x+end.x)/2,.31,-(a.y+side*labelGap));
    else { label.rotation.z = Math.PI/2; label.position.set(a.x+side*labelGap,.31,-(start.y+end.y)/2); }
    label.userData.dimensionText=true;label.userData.priority=measurement.priority;label.userData.category=measurement.category;
    measurementGroup.userData.dimensionEndpoints=[world(a,.3).toArray(),world(b,.3).toArray()];
    measurementGroup.add(label);group.add(measurementGroup);
  }
  return {overall,detailed};
}

export interface RoomVisual { id:string; type:string; boundary:Point[]; mesh:THREE.Mesh; outline:THREE.Line|null; label:THREE.Mesh|null }
export interface RoomDimensionVisual { roomId:string; defaultLabel:THREE.Mesh|null; defaultMeasurementVisible:boolean; defaultDimensions:THREE.Group|null; detailed:THREE.Group|null; outline:THREE.Line|null; annotationGroup?:THREE.Group|null }
export function buildRoomDimensionVisual(room:Room, data:RoomDimensionData, appearance:CanvasAppearance = "light", annotationLayout?:RoomAnnotationLayout|null) {
  const detailed=new THREE.Group(),occupied:RoomAnnotationBounds[]=[],occupiedSegments:{a:Point;b:Point}[]=[];
  const inside=(p:Point)=>{let hit=false;for(let i=0,j=room.boundary.length-1;i<room.boundary.length;j=i++){const a=room.boundary[i],b=room.boundary[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit;}return hit;};
  const onBoundary=(point:Point)=>room.boundary.some((a,index)=>{const b=room.boundary[(index+1)%room.boundary.length],cross=(b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x);return Math.abs(cross)<=.0001&&point.x>=Math.min(a.x,b.x)-.0001&&point.x<=Math.max(a.x,b.x)+.0001&&point.y>=Math.min(a.y,b.y)-.0001&&point.y<=Math.max(a.y,b.y)+.0001;});
  const segmentContained=(a:Point,b:Point)=>{
    const rx=b.x-a.x,ry=b.y-a.y,lengthSquared=rx*rx+ry*ry;if(lengthSquared<1e-12)return inside(a)||onBoundary(a);
    const parameters=[0,1],cross=(x:number,y:number,u:number,v:number)=>x*v-y*u;
    for(let i=0;i<room.boundary.length;i++){
      const c=room.boundary[i],d=room.boundary[(i+1)%room.boundary.length],sx=d.x-c.x,sy=d.y-c.y,qx=c.x-a.x,qy=c.y-a.y,denominator=cross(rx,ry,sx,sy);
      if(Math.abs(denominator)>1e-9){const t=cross(qx,qy,sx,sy)/denominator,u=cross(qx,qy,rx,ry)/denominator;if(t>=-1e-9&&t<=1+1e-9&&u>=-1e-9&&u<=1+1e-9)parameters.push(Math.max(0,Math.min(1,t)));}
      else if(Math.abs(cross(qx,qy,rx,ry))<1e-8){for(const point of [c,d]){const t=((point.x-a.x)*rx+(point.y-a.y)*ry)/lengthSquared;if(t>0&&t<1)parameters.push(t);}}
    }
    parameters.sort((x,y)=>x-y);
    const cuts=parameters.filter((value,index)=>index===0||value-parameters[index-1]>1e-8);
    return cuts.slice(0,-1).every((t,index)=>{const end=cuts[index+1],mid=(t+end)/2,p={x:a.x+rx*mid,y:a.y+ry*mid};return inside(p)||onBoundary(p);});
  };
  const rectangleInside=(center:Point,width:number,height:number)=>{
    const halfWidth=width/2,halfHeight=height/2,corners=[{x:center.x-halfWidth,y:center.y-halfHeight},{x:center.x+halfWidth,y:center.y-halfHeight},{x:center.x+halfWidth,y:center.y+halfHeight},{x:center.x-halfWidth,y:center.y+halfHeight}];
    if(!corners.every(point=>inside(point)||onBoundary(point))||!corners.every((point,index)=>segmentContained(point,corners[(index+1)%corners.length])))return false;
    const interior={center,width:width-2e-6,height:height-2e-6,rotation:0};
    return !room.boundary.some((point,index)=>segmentHitsBounds(point,room.boundary[(index+1)%room.boundary.length],interior,0));
  };
  const segmentHitsBounds=(a:Point,b:Point,box:RoomAnnotationBounds,padding=.5)=>{
    const left=box.center.x-box.width/2-padding,right=box.center.x+box.width/2+padding,top=box.center.y-box.height/2-padding,bottom=box.center.y+box.height/2+padding;
    const dx=b.x-a.x,dy=b.y-a.y;let low=0,high=1;
    for(const [p,q] of [[-dx,a.x-left],[dx,right-a.x],[-dy,a.y-top],[dy,bottom-a.y]]){
      if(Math.abs(p)<1e-9){if(q<0)return false;continue;}
      const t=q/p;if(p<0)low=Math.max(low,t);else high=Math.min(high,t);if(low>high)return false;
    }
    return true;
  };
  const pointSegmentDistance=(point:Point,a:Point,b:Point)=>{
    const dx=b.x-a.x,dy=b.y-a.y,lengthSquared=dx*dx+dy*dy,t=lengthSquared?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/lengthSquared)):0;
    return Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);
  };
  const segmentsConflict=(a:Point,b:Point,c:Point,d:Point)=>{
    const cross=(x:Point,y:Point)=>x.x*y.y-x.y*y.x,r={x:b.x-a.x,y:b.y-a.y},s={x:d.x-c.x,y:d.y-c.y},q={x:c.x-a.x,y:c.y-a.y},den=cross(r,s);
    if(Math.abs(den)>1e-9){const t=cross(q,s)/den,u=cross(q,r)/den;if(t>=0&&t<=1&&u>=0&&u<=1)return true;}
    return Math.min(pointSegmentDistance(a,c,d),pointSegmentDistance(b,c,d),pointSegmentDistance(c,a,b),pointSegmentDistance(d,a,b))<.5;
  };
  if(annotationLayout?.name)occupied.push(annotationLayout.name);
  if(annotationLayout?.measurement)occupied.push(annotationLayout.measurement);
  const textMetrics=(text:string,vertical:boolean)=>{
    const canvas=document.createElement("canvas"),context=canvas.getContext("2d")!;context.font=ROOM_LABEL_TEXT.dimensionFont;
    const metrics=context.measureText(text),glyphPixels=(metrics.actualBoundingBoxAscent||0)+(metrics.actualBoundingBoxDescent||0);
    canvas.width=Math.ceil(metrics.width+24);canvas.height=Math.ceil(glyphPixels+24);
    const worldPerPixel=INTERNAL_DIMENSION_GLYPH_HEIGHT/glyphPixels,width=canvas.width*worldPerPixel,height=canvas.height*worldPerPixel;
    return {canvas,glyphPixels,width:vertical?height:width,height:vertical?width:height};
  };
  const textLabel=(text:string,x:number,y:number,vertical:boolean,metrics=textMetrics(text,vertical))=>{
    const {canvas,glyphPixels}=metrics;
    drawRoomDimensionLabel(canvas,text,appearance);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
    const worldPerPixel=INTERNAL_DIMENSION_GLYPH_HEIGHT/glyphPixels,geometry=new THREE.PlaneGeometry(canvas.width*worldPerPixel,canvas.height*worldPerPixel);
    const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
    mesh.rotation.x=-Math.PI/2;if(vertical)mesh.rotation.z=Math.PI/2;mesh.position.set(x,.24,-y);mesh.renderOrder=2;
    mesh.userData.vizColor="dimension";mesh.userData.roomDimensionText=text;mesh.userData.dimensionGlyphHeight=INTERNAL_DIMENSION_GLYPH_HEIGHT;mesh.userData.glyphRatio=glyphPixels/canvas.height;
    return {mesh,width:vertical?geometry.parameters.height:geometry.parameters.width,height:vertical?geometry.parameters.width:geometry.parameters.height};
  };
  for(const measurement of data.measurements){
    const a=measurement.start,b=measurement.end,length=measurement.length;if(!Number.isFinite(length)||length<=0)continue;
    const axis=measurement.axis,span=Math.hypot(b.x-a.x,b.y-a.y);if(span<=0)continue;
    const measurementGroup=new THREE.Group();measurementGroup.userData.priority=measurement.priority;measurementGroup.userData.measurementId=measurement.id;measurementGroup.userData.axis=axis;
    const displayLength=length/10,formatted=(displayLength<.05?displayLength.toFixed(2):displayLength.toFixed(1))+" m";
    const normal=axis==="x"?{x:0,y:1}:{x:1,y:0},epsilon=Math.min(2,Math.max(.75,length*.08));
    const xs=room.boundary.map(point=>point.x),ys=room.boundary.map(point=>point.y),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    let offsets=[epsilon,-epsilon,epsilon*1.75,-epsilon*1.75,0];
    if(data.shape==="rectangular")offsets=axis==="x"?[minY+epsilon-a.y,maxY-epsilon-a.y]:[maxX-epsilon-a.x,minX+epsilon-a.x];
    const preferred=offsets.map(offset=>({start:{x:a.x+normal.x*offset,y:a.y+normal.y*offset},end:{x:b.x+normal.x*offset,y:b.y+normal.y*offset}}));
    let accepted:{start:Point;end:Point;label:Point;vertical:boolean;width:number;height:number}|null=null;
    const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2},tick=Math.min(2,Math.max(1.5,length*.06));
    for(const candidate of preferred){
      if(!segmentContained(candidate.start,candidate.end))continue;
      const candidateMid={x:(candidate.start.x+candidate.end.x)/2,y:(candidate.start.y+candidate.end.y)/2};
      const endpoints=[candidate.start,candidate.end],segments=[{a:candidate.start,b:candidate.end},...endpoints.flatMap(endpoint=>[
        {a:axis==="x"?{x:endpoint.x,y:mid.y}:{x:mid.x,y:endpoint.y},b:endpoint},
        {a:axis==="x"?{x:endpoint.x,y:endpoint.y-tick/2}:{x:endpoint.x-tick/2,y:endpoint.y},b:axis==="x"?{x:endpoint.x,y:endpoint.y+tick/2}:{x:endpoint.x+tick/2,y:endpoint.y}},
      ])];
      if(!segments.every(segment=>segmentContained(segment.a,segment.b))||segments.some(segment=>occupied.some(box=>segmentHitsBounds(segment.a,segment.b,box))||occupiedSegments.some(existing=>segmentsConflict(segment.a,segment.b,existing.a,existing.b))))continue;
      const vertical=axis==="y",labelSize=textMetrics(formatted,vertical),width=labelSize.width,height=labelSize.height;
      for(const side of [1,-1]){
        const label={x:candidateMid.x+normal.x*side*(height/2+1.5),y:candidateMid.y+normal.y*side*(height/2+1.5)};
        if(!rectangleInside(label,width,height))continue;
        const collision=occupied.some(box=>Math.abs(label.x-box.center.x)<(width+box.width)/2+.5&&Math.abs(label.y-box.center.y)<(height+box.height)/2+.5);
        if(!collision&&!segments.some(segment=>segmentHitsBounds(segment.a,segment.b,{center:label,width,height,rotation:vertical?Math.PI/2:0}))){accepted={...candidate,label,vertical,width,height};break;}
      }
      if(accepted)break;
    }
    if(!accepted)continue;
    const {start,end,label,vertical}=accepted;
    measurementGroup.userData.dimensionEndpoints=[world(start,.22).toArray(),world(end,.22).toArray()];
    measurementGroup.add(line([world(start,.22),world(end,.22)],"dimension",appearance));
    for(const endpoint of [start,end]){
      const reference=axis==="x"?{x:endpoint.x,y:mid.y}:{x:mid.x,y:endpoint.y};
      if(Math.hypot(reference.x-endpoint.x,reference.y-endpoint.y)>.01)measurementGroup.add(line([world(reference,.22),world(endpoint,.22)],"dimension",appearance));
      const p1=axis==="x"?{x:endpoint.x,y:endpoint.y-tick/2}:{x:endpoint.x-tick/2,y:endpoint.y};
      const p2=axis==="x"?{x:endpoint.x,y:endpoint.y+tick/2}:{x:endpoint.x+tick/2,y:endpoint.y};
      measurementGroup.add(line([world(p1,.22),world(p2,.22)],"dimension",appearance));
    }
    const glyph=textLabel(formatted,label.x,label.y,vertical,textMetrics(formatted,vertical)).mesh;glyph.userData.priority=measurement.priority;glyph.userData.dimensionMeasurementId=measurement.id;measurementGroup.userData.glyphHeight=glyph.userData.dimensionGlyphHeight;measurementGroup.add(glyph);
    occupied.push({center:label,width:accepted.width,height:accepted.height,rotation:vertical?Math.PI/2:0});detailed.add(measurementGroup);
    occupiedSegments.push({a:start,b:end});
    for(const endpoint of [start,end]){const reference=axis==="x"?{x:endpoint.x,y:mid.y}:{x:mid.x,y:endpoint.y};if(Math.hypot(reference.x-endpoint.x,reference.y-endpoint.y)>.01)occupiedSegments.push({a:reference,b:endpoint});occupiedSegments.push({a:axis==="x"?{x:endpoint.x,y:endpoint.y-tick/2}:{x:endpoint.x-tick/2,y:endpoint.y},b:axis==="x"?{x:endpoint.x,y:endpoint.y+tick/2}:{x:endpoint.x+tick/2,y:endpoint.y}});}
  }
  const outlinePoints=[...room.boundary.map(point=>world(point,.26)),world(room.boundary[0],.26)];
  const outline=line(outlinePoints,"generation-strong",appearance);outline.userData.roomId=room.id;
  return {detailed,outline};
}
export function buildPlan(plan: FloorPlan, provisional=false, appearance: CanvasAppearance = "light", roomMeasurements?:ReadonlyMap<string,RoomDimensionData>) {
  const constructionHeight = 40;
  const roomTokens = ["room-1","room-2","room-3","room-4","room-5"];
  const colors = roomTokens.map(token => visualizationColor(token, appearance));
  const root = new THREE.Group(), foundation = new THREE.Group(), walls = new THREE.Group(), details = new THREE.Group(), symbols = new THREE.Group(), outlines = new THREE.Group(), labels = new THREE.Group(), dimensions = new THREE.Group();
  const roomVisuals = new Map<string,RoomVisual>(), roomDimensionVisuals=new Map<string,RoomDimensionVisual>();
  const matteMaterial = (token: string) => {
    const material = new THREE.MeshStandardMaterial({ color: visualizationColor(token, appearance), roughness: 1 });
    material.userData.vizColor = token;
    return material;
  };
  const foundationTop = matteMaterial("foundation-top"), foundationSide = matteMaterial("foundation-side");
  const foundationMaterials = [foundationTop, foundationSide];
  const openingTrim = new THREE.Group();
  const trimMaterials = new Map<string, THREE.MeshStandardMaterial>();
  const trimBox = (wall: Wall, token: string, start: number, end: number, bottom: number, top: number, depth: number) => {
    if (end - start < .001 || top <= bottom) return;
    let material = trimMaterials.get(token);
    if (!material) {
      material = matteMaterial(token);
      if (token === "door-frame") {
        // Draw the reveal on the boundary of the opening without narrowing it.
        material.polygonOffset = true;
        material.polygonOffsetFactor = material.polygonOffsetUnits = -1;
      }
      trimMaterials.set(token, material);
    }
    boxBetween(openingTrim, wall, start, end, bottom, top, depth, material);
  };
  plan.rooms.forEach((room) => {
    const colorIndex=Array.from(room.id).reduce((hash,char)=>(hash*31+char.charCodeAt(0))>>>0,0)%colors.length;
    const shape = new THREE.Shape(); room.boundary.forEach((p, i) => i ? shape.lineTo(p.x, p.y) : shape.moveTo(p.x, p.y)); shape.closePath();
    if (!provisional) {
      const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false }), foundationMaterials);
      slab.rotation.x = -Math.PI / 2; slab.position.y = -1.21; foundation.add(slab);
    }
    const material = new THREE.MeshBasicMaterial({ color: colors[colorIndex], side: THREE.DoubleSide });
    material.userData.vizColor = roomTokens[colorIndex];
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
    mesh.rotation.x = -Math.PI / 2; mesh.userData.roomId=room.id; mesh.userData.roomType=room.room_type;
    const positions=mesh.geometry.getAttribute("position"), vertexMap:number[]=[];
    // ponytail: vertex mapping is quadratic in contour size; current room boundaries are small, replace with indexed coordinate lookup if high-vertex imports appear.
    for(let vertex=0;vertex<positions.count;vertex++){let match=0,best=Infinity;for(let i=0;i<room.boundary.length;i++){const error=Math.hypot(positions.getX(vertex)-room.boundary[i].x,positions.getY(vertex)-room.boundary[i].y);if(error<best){best=error;match=i;}}vertexMap.push(best<.001?match:-1);}
    mesh.userData.vertexMap=vertexMap; root.add(mesh);
    let roomOutline:THREE.Line|null=null;
    if (!plan.walls.length) {
      const outline=[...room.boundary.map(p=>world(p,.15)),world(room.boundary[0],.15)];
      const outlineToken=provisional?"plan-provisional":"room-outline";
      roomOutline=line(outline,outlineToken,appearance);roomOutline.userData.roomId=room.id;outlines.add(roomOutline);
    }
    const xs = room.boundary.map(p => p.x), ys = room.boundary.map(p => p.y);
    const rectangular = room.boundary.length === 4 && new Set(xs).size === 2 && new Set(ys).size === 2;
    const roomMeasurement=roomMeasurements?.get(room.id);
    const roomAxes=roomMeasurement?.measurements.filter(item=>item.category==="room").sort((a,b)=>a.axis.localeCompare(b.axis))??[];
    const dimensions = roomMeasurement
      ? roomMeasurement.shape==="rectangular"&&roomAxes.length>=2
        ? `${(roomAxes.find(item=>item.axis==="x")!.length/10).toFixed(1)} × ${(roomAxes.find(item=>item.axis==="y")!.length/10).toFixed(1)} m`
        : Number.isFinite(roomMeasurement.area)&&roomMeasurement.area>0?`${(roomMeasurement.area/100).toFixed(1)} m²`:""
      : rectangular ? `${((Math.max(...xs)-Math.min(...xs)) / 10).toFixed(1)} × ${((Math.max(...ys)-Math.min(...ys)) / 10).toFixed(1)} m` : "";
    const displayName = roomDisplayName(room.name, room.room_type);
    let annotation:THREE.Mesh|null=null, defaultMeasurementLabel:THREE.Mesh|null=null, annotationGroup:THREE.Group|null=null,defaultMeasurementVisible=!!dimensions;
    if(roomMeasurement){
      annotationGroup=roomAnnotation(displayName,dimensions,room.boundary,appearance);
      if(annotationGroup){const layout=annotationGroup.userData.roomAnnotation as {nameMesh:THREE.Mesh|null;dimensionMesh:THREE.Mesh|null};annotation=layout.nameMesh;defaultMeasurementLabel=layout.dimensionMesh;labels.add(annotationGroup);}
    }else{
      annotation=roomLabel(room.id,displayName,dimensions,room.boundary,appearance);
      if(annotation)labels.add(annotation);
    }
    if(roomMeasurement){
      const type=room.room_type.toLowerCase(),bathroom=/bath|ensuite/.test(type),secondary=/veranda|porch|balcony/.test(type),hallway=type.includes("hallway"),primary=/bedroom|living|dining|kitchen|garage/.test(type);
      const compactOnly=(bathroom&&roomMeasurement.area<1800)||(secondary&&roomMeasurement.area<3000);
      const candidates=hallway?roomMeasurement.measurements.slice().sort((a,b)=>b.priority-a.priority).slice(0,2):roomMeasurement.shape==="rectangular"?roomMeasurement.measurements:[...(["x","y"] as const).flatMap(axis=>roomMeasurement.measurements.filter(item=>item.axis===axis).sort((a,b)=>b.priority-a.priority).slice(0,1))];
      let defaultDimensions:THREE.Group|null=null;
      if(!compactOnly&&(primary||hallway||bathroom||secondary||roomMeasurement.area>=3000)&&candidates.length){
        const layout=(annotationGroup?.userData.roomAnnotation as {layout?:RoomAnnotationLayout}|undefined)?.layout;
        const built=buildRoomDimensionVisual(room,{...roomMeasurement,measurements:candidates},appearance,layout);
        const placedAxes=new Set(built.detailed.children.map(group=>String(group.userData.axis)));
        if(roomMeasurement.shape==="rectangular")defaultMeasurementVisible=!!dimensions&&!(placedAxes.has("x")&&placedAxes.has("y"));
        else defaultMeasurementVisible=!!dimensions;
        if(built.detailed.children.length){defaultDimensions=built.detailed;root.add(defaultDimensions);}else disposeTree(built.detailed);
        disposeTree(built.outline);
      }
      if(defaultMeasurementLabel)defaultMeasurementLabel.userData.defaultMeasurementVisible=defaultMeasurementVisible;
      const annotationData=annotationGroup?.userData.roomAnnotation as {defaultMeasurementVisible?:boolean}|undefined;
      if(annotationData)annotationData.defaultMeasurementVisible=defaultMeasurementVisible;
      roomDimensionVisuals.set(room.id,{roomId:room.id,defaultLabel:defaultMeasurementLabel,defaultMeasurementVisible,defaultDimensions,detailed:null,outline:null,annotationGroup});
    }
    roomVisuals.set(room.id,{id:room.id,type:room.room_type,boundary:room.boundary.map(point=>({...point})),mesh,outline:roomOutline,label:annotation});
  });
  if (!plan.walls.length) for(const opening of plan.openings) {
    const points=[world(opening.start,.25),world(opening.end,.25)];
    addOpeningSymbol(symbols, points[0], points[1], opening, appearance);
  }
  const exterior = matteMaterial("wall-exterior"), interior = matteMaterial("wall-interior"), wallTop = matteMaterial("wall-top");
  const exteriorTop = matteMaterial("wall-top");
  wallTop.shadowSide = exteriorTop.shadowSide = THREE.DoubleSide;
  const presentationMaterials = [
    { material: wallTop, plan: "wall-plan-interior", model: "wall-top" },
    { material: exteriorTop, plan: "wall-plan-exterior", model: "wall-top" },
  ];
  const hiddenJunctionCap = new THREE.MeshBasicMaterial({ transparent:true, opacity:0, depthWrite:false });
  const door = plan.walls.length && plan.openings.some(opening => opening.opening_type === "door" && opening.purpose !== "cased_opening")
    ? new THREE.MeshStandardMaterial({ color: visualizationColor("door",appearance), roughness: .8 }) : null;
  if (door) door.userData.vizColor="door";
  const glassToken = provisional ? "window" : "window-glass";
  const window = plan.walls.length && plan.openings.some(opening => opening.opening_type === "window")
    ? new THREE.MeshStandardMaterial({ color: visualizationColor(glassToken,appearance), transparent: true, opacity: .5, depthWrite: false, roughness: .9 }) : null;
  if (window) window.userData.vizColor=glassToken;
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
  const joins = retainedWalls.map(() => ({ cuts: [] as [number, number][], before: 0, after: 0, hiddenBefore:false, hiddenAfter:false }));
  const thicknessOf = (wall: Wall & {presentationKind?:string}) => wall.presentationKind === "exterior" ? WALL_THICKNESS.exterior : WALL_THICKNESS.interior;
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
    // Stop caps just inside the crossing wall to avoid visible coplanar seams.
    const junctionInset = .03;
    joins[second].cuts.push([st-halfPrimary+junctionInset, st+halfPrimary-junctionInset]);
    if (pt < .001) { joins[first].before = Math.max(joins[first].before, halfSecondary-junctionInset); }
    if (pt > plen-.001) { joins[first].after = Math.max(joins[first].after, halfSecondary-junctionInset); }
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
  // Restore the small overlap for exact collinear continuations after endpoint cleanup.
  for (let i=0;i<retainedWalls.length;i++) for (let j=i+1;j<retainedWalls.length;j++) {
    const a=retainedWalls[i],b=retainedWalls[j],al=distance(a.start,a.end),bl=distance(b.start,b.end);
    const ax=(a.end.x-a.start.x)/al,ay=(a.end.y-a.start.y)/al,bx=(b.end.x-b.start.x)/bl,by=(b.end.y-b.start.y)/bl;
    if (Math.abs(ax*by-ay*bx)>.0001 || Math.abs((b.start.x-a.start.x)*ay-(b.start.y-a.start.y)*ax)>.001) continue;
    for (const [aEnd,aPoint] of [["start",a.start],["end",a.end]] as const) for (const [bEnd,bPoint] of [["start",b.start],["end",b.end]] as const) if (distance(aPoint,bPoint)<.001) {
      let overlap=.03;
      for (const other of retainedWalls) {
        if (other===a || other===b) continue;
        const ol=distance(other.start,other.end),ox=(other.end.x-other.start.x)/ol,oy=(other.end.y-other.start.y)/ol;
        if (Math.abs(ax*oy-ay*ox)<.9999) continue;
        const along=(aPoint.x-other.start.x)*ox+(aPoint.y-other.start.y)*oy;
        const across=Math.abs((aPoint.x-other.start.x)*oy-(aPoint.y-other.start.y)*ox);
        if (across<.001 && along>=-.001 && along<=ol+.001) overlap=Math.max(overlap,thicknessOf(other)/2-.03);
      }
      const owner = a.id.localeCompare(b.id) <= 0 ? i : j;
      const ownerEnd = owner === i ? aEnd : bEnd, otherEnd = owner === i ? bEnd : aEnd;
      const otherIndex = owner === i ? j : i;
      joins[owner][ownerEnd==="start"?"before":"after"]=Math.max(joins[owner][ownerEnd==="start"?"before":"after"],overlap);
      joins[owner][ownerEnd==="start"?"hiddenBefore":"hiddenAfter"]=true;
      const otherLength=distance(retainedWalls[otherIndex].start,retainedWalls[otherIndex].end);
      joins[otherIndex].cuts.push(otherEnd==="start" ? [0,overlap] : [otherLength-overlap,otherLength]);
    }
  }
  for (const [index, wall] of retainedWalls.entries()) {
    const length=distance(wall.start,wall.end), join=joins[index];
    if (join.before || join.after) join.cuts = join.cuts.filter(([from,to]) =>
      !(join.before > 0 && from <= join.before && to >= -join.before) &&
      !(join.after > 0 && to >= length-join.after && from <= length+join.after));
  }
  const apron = new THREE.Group();
  const wallContactVertices: number[] = [];
  const apronEdges: Parameters<typeof groundContact>[0] = [];
  const foundationEdges: Parameters<typeof groundContact>[0] = [];
  if (!provisional) {
    const footprintWalls = retainedWalls.filter(wall => wall.presentationKind === "exterior").map(wall => ({...wall, start:{...wall.start}, end:{...wall.end}}));
    const slab = apronGeometry(plan.rooms, footprintWalls);
    if (slab) {
      const material = matteMaterial("apron");
      apron.add(new THREE.Mesh(slab.geometry, material));
      presentationMaterials.push({ material, plan: "apron-plan", model: "apron" });
      for (const edge of slab.edges) apronEdges.push(edge);
    }
  }
  for (const [index, wall] of retainedWalls.entries()) {
    const length = distance(wall.start, wall.end); if (length < 0.001) continue;
    const dx = (wall.end.x - wall.start.x) / length, dz = -(wall.end.y - wall.start.y) / length;
    const thickness = thicknessOf(wall), material = wall.presentationKind === "exterior" ? exterior : interior;
    const topMaterial = wall.presentationKind === "exterior" ? exteriorTop : wallTop;
    // Local +Z is the right-hand side in plan coordinates after the Y-to-Z mapping.
    const adjacent = wall.room_ids.map(id => roomById.get(id)).filter((room): room is FloorPlan["rooms"][number] => !!room);
    const contains = (point: Point, polygon: Point[]) => {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i], b = polygon[j];
        if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x) inside = !inside;
      }
      return inside;
    };
    const boundaries = [0, length, ...adjacent.flatMap(room => room.boundary.map(point => (point.x-wall.start.x)*dx-(point.y-wall.start.y)*dz))]
      .filter(value => value >= 0 && value <= length).sort((a,b) => a-b).filter((value,i,all) => i === 0 || value-all[i-1] > .001);
    const at = (along:number, side:number) => adjacent.filter(room => contains({
      x:wall.start.x+dx*along-side*dz*.01, y:wall.start.y-dz*along-side*dx*.01,
    },room.boundary));
    const samples = boundaries.slice(1).map((end,i) => ({start:boundaries[i],end,rooms:[at((boundaries[i]+end)/2,1),at((boundaries[i]+end)/2,-1)]}));
    const unresolved = adjacent.filter(room => !samples.some(sample => sample.rooms.some(rooms => rooms.includes(room))));
    // An unlocated associated internal room is safer than guessing that side is outside.
    const fallback = unresolved.some(room => room.room_type !== "veranda") ? interior : unresolved.length ? exterior : adjacent.length ? exterior : material;
    const intervals: {start:number;end:number;sides:THREE.Material[]}[] = [];
    for (const sample of samples) {
      const sides = sample.rooms.map(rooms => rooms.some(room => room.room_type !== "veranda") ? interior : rooms.length ? exterior : fallback);
      const previous = intervals[intervals.length-1];
      if (previous && previous.sides.every((side,i) => side === sides[i])) previous.end = sample.end;
      else intervals.push({start:sample.start,end:sample.end,sides});
    }
    if (intervals.length) { intervals[0].start = -Infinity; intervals[intervals.length-1].end = Infinity; }
    const sides = intervals[0]?.sides ?? [fallback,fallback];
    const wallBox = (group:THREE.Group, start:number, end:number, bottom:number, top:number, taperStart = false, taperEnd = false) => {
      const atJunction = (value:number) => joins[index].cuts.some(([from,to]) => Math.abs(value-from)<.001 || Math.abs(value-to)<.001);
      const startCap = atJunction(start) || (start<0 && joins[index].hiddenBefore) ? hiddenJunctionCap : material;
      const endCap = atJunction(end) || (end>length && joins[index].hiddenAfter) ? hiddenJunctionCap : material;
      const mesh = boxBetween(group,wall,start,end,bottom,top,thickness,[endCap,startCap,topMaterial,material,sides[0],sides[1]]);
      if (mesh) mesh.castShadow = !provisional;
      if (mesh && bottom === 0 && !provisional) for (const room of adjacent) {
        addWallContact(wallContactVertices, roomVisuals.get(room.id)!.mesh.geometry, wall.start, dx, dz, start, end, thickness/2,
          taperStart && start >= 0 && !atJunction(start), taperEnd && end <= length && !atJunction(end));
      }
      if (mesh && intervals.length > 1) {
        (mesh as THREE.Mesh<THREE.BufferGeometry>).geometry = assignFaceIntervals(mesh.geometry,(start+end)/2,intervals,interior,exterior,[[ -Infinity,Infinity ]],{start:startCap,end:endCap});
        mesh.material = [material,interior,exterior,topMaterial,startCap,endCap];
      }
      return mesh;
    };
    if (!provisional) {
      const footing = boxBetween(foundation, wall, -joins[index].before, length + joins[index].after, -1.21, -.02, thickness, foundationMaterials);
      if (footing) {
        const geometry = footing.geometry;
        const { start, count } = geometry.groups[2]; // BoxGeometry's +Y face.
        geometry.clearGroups();
        geometry.addGroup(0, start, 1);
        geometry.addGroup(start, count, 0);
        geometry.addGroup(start + count, geometry.index!.count - start - count, 1);
      }
      // Non-orthogonal plans may have foundations without an apron.
      if (!apronEdges.length) for (const interval of intervals) for (const side of [0,1]) {
        if (interval.sides[side] !== exterior) continue;
        const edgePoint = (along: number): [number, number] => {
          const offset = (side === 0 ? -1 : 1) * thickness / 2;
          return [wall.start.x + along*dx + offset*dz, -wall.start.y + along*dz - offset*dx];
        };
        const a = edgePoint(Math.max(interval.start, 0)), b = edgePoint(Math.min(interval.end, length));
        foundationEdges.push(side === 0 ? [b,a] : [a,b]);
      }
    }
    const junctionSpans = (start:number, end:number) => {
      let spans: [number, number][] = [[start,end]];
      for (const [from,to] of joins[index].cuts) spans = spans.flatMap(([a,b]) =>
        to <= a || from >= b ? [[a,b]] : [[a,Math.min(b,from)],[Math.max(a,to),b]]);
      return spans.filter(([a,b]) => b-a >= .001);
    };
    const addSolid = (start: number, end: number) => {
      if (end - start < .001) return;
      if (start === 0) start -= joins[index].before;
      if (end === length) end += joins[index].after;
      const meetsSill = (along: number) => openings.some(({ start, end, opening }) => opening.opening_type === "window" && (along === start || along === end));
      for (const [a, b] of junctionSpans(start,end)) wallBox(walls, a, b, 0, constructionHeight, !meetsSill(a), !meetsSill(b));
    };
    const sourceOpenings = openingsOnWall(wall, plan.openings);
    const cuts = [...new Set(sourceOpenings.flatMap(({start,end}) => [start,end]))].sort((a,b) => a-b);
    const openings: ReturnType<typeof openingsOnWall> = [];
    for (let i=1;i<cuts.length;i++) {
      const start=cuts[i-1], end=cuts[i]; if (end-start < .001) continue;
      const midpoint=(start+end)/2;
      const candidates=sourceOpenings.filter(item => item.start <= midpoint && item.end >= midpoint);
      if (!candidates.length) continue;
      // Passage openings own conflicts with windows; ties stay deterministic by opening id.
      candidates.sort((a,b) => Number(b.opening.opening_type === "door" || b.opening.purpose === "cased_opening") - Number(a.opening.opening_type === "door" || a.opening.purpose === "cased_opening") || a.opening.id.localeCompare(b.opening.id));
      const chosen=candidates[0], previous=openings[openings.length-1];
      if (previous && previous.opening.id === chosen.opening.id && Math.abs(previous.end-start)<.001) previous.end=end;
      else openings.push({start,end,opening:chosen.opening});
    }
    let cursor = 0;
    for (const { start, end, opening } of openings) {
      addSolid(cursor, start);
      const project = (point:Point) => (point.x-wall.start.x)*dx-(point.y-wall.start.y)*dz;
      const fullStart = Math.min(project(opening.start),project(opening.end));
      const fullEnd = Math.max(project(opening.start),project(opening.end));
      const endpoint = (along:number) => Math.abs(fullStart-along) < .001 || Math.abs(fullEnd-along) < .001;
      const spans = junctionSpans(start,end);
      const isWindow = opening.opening_type === "window";
      if (isWindow) {
        const sill = 9, head = 21;
        const frame = .4, frameDepth = .6, sillTop = sill + .35;
        const mullion = (fullStart + fullEnd) / 2;
        for (const [a,b] of spans) {
          wallBox(details, a, b, 0, sill);
          if (provisional) continue;
          const jamb = Math.min(frame, (b-a)/2);
          const left = endpoint(a) ? a+jamb : a, right = endpoint(b) ? b-jamb : b;
          trimBox(wall, "window-sill", a, b, sill, sillTop, thickness+.8);
          trimBox(wall, "window-frame", a, b, sillTop, sillTop+frame, frameDepth);
          trimBox(wall, "window-frame", a, b, head-frame, head, frameDepth);
          trimBox(wall, "window-frame", a, left, sillTop+frame, head-frame, frameDepth);
          trimBox(wall, "window-frame", right, b, sillTop+frame, head-frame, frameDepth);
          if (fullEnd - fullStart >= 12-.001) {
            trimBox(wall, "window-frame", Math.max(left, mullion-.175), Math.min(right, mullion+.175), sillTop+frame, head-frame, frameDepth);
          }
          if (window) boxBetween(details, wall, left, right, sillTop+frame, head-frame, Math.min(.35, thickness * .4), window);
        }
        if (provisional && window) boxBetween(details, wall, start, end, sill, head, Math.min(.35, thickness * .4), window);
        const startPoint = new THREE.Vector3(wall.start.x + dx * start, .25, -wall.start.y + dz * start), endPoint = new THREE.Vector3(wall.start.x + dx * end, .25, -wall.start.y + dz * end);
        addOpeningSymbol(symbols, startPoint, endPoint, opening, appearance, thickness, endpoint(start), endpoint(end));
      }
      const lintelBottom = isWindow ? 21 : 22;
      let lintel: THREE.Mesh | undefined;
      if (opening.purpose === "cased_opening") {
        // Build the curve from the complete opening, even when this wall covers only a fragment.
        const width = fullEnd-fullStart;
        const radius = Math.min(width / 2, lintelBottom);
        const shape = new THREE.Shape();
        shape.moveTo(0, lintelBottom - radius);
        shape.absarc(width / 2, lintelBottom - radius, radius, Math.PI, 0, true);
        shape.lineTo(width, constructionHeight); shape.lineTo(0, constructionHeight); shape.closePath();
        const clippingPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), constructionHeight);
        const archMaterials = [material, interior, exterior, wallTop].map(source => {
          const clone = source.clone(); clone.clippingPlanes = [clippingPlane]; clone.clipShadows = true; return clone;
        });
        const geometry = assignFaceIntervals(new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 32 }), fullStart, intervals, interior, exterior, spans);
        lintel = new THREE.Mesh(geometry, archMaterials);
        lintel.castShadow = !provisional;
        lintel.position.set(wall.start.x + dx * fullStart + dz * thickness / 2, 0, -wall.start.y + dz * fullStart - dx * thickness / 2);
        lintel.rotation.y = -Math.atan2(dz, dx); lintel.userData.arch = true; details.add(lintel);
        // Close the clipped arch at the cut height without filling its opening.
        for (const side of [0, 1]) for (const [from,to] of spans) {
          const cap = new THREE.Mesh(new THREE.PlaneGeometry(1, thickness), wallTop);
          cap.castShadow = !provisional;
          cap.rotation.set(-Math.PI/2, 0, -Math.atan2(dz, dx));
          cap.userData.archCap = { side, radius, width, base:lintelBottom-radius, x:wall.start.x+dx*fullStart, z:-wall.start.y+dz*fullStart, dx, dz, from:from-fullStart, to:to-fullStart };
          details.add(cap);
        }
      } else for (const [a,b] of spans) {
        const part = wallBox(details, a, b, lintelBottom, constructionHeight);
        if (part) part.userData.lintelBottom = lintelBottom;
      }
      if (lintel) lintel.userData.lintelBottom = lintelBottom;
      if (opening.opening_type === "door" && opening.purpose !== "cased_opening") {
        const startPoint = new THREE.Vector3(wall.start.x + dx * start, .25, -wall.start.y + dz * start), endPoint = new THREE.Vector3(wall.start.x + dx * end, .25, -wall.start.y + dz * end);
        addOpeningSymbol(symbols, startPoint, endPoint, opening, appearance, thickness, endpoint(start), endpoint(end));
        if (opening.purpose !== "open_passage") {
          if (!provisional) for (const [a,b] of spans) {
            trimBox(wall, "door-frame", a, b, lintelBottom, lintelBottom+.02, .4);
            if (a > .001 && endpoint(a)) trimBox(wall, "door-frame", a-.02, a, 0, lintelBottom, .4);
            if (b < length-.001 && endpoint(b)) trimBox(wall, "door-frame", b, b+.02, 0, lintelBottom, .4);
          }
          if (door) boxBetween(details, wall, start, end, .04, .16, .2, door);
        }
      }
      cursor = Math.max(cursor, end);
    }
    addSolid(cursor, length);
  }
  const extent = plan.rooms.length ? plan.rooms.flatMap(room => room.boundary) : plan.boundary;
  const xs = extent.map(p => p.x), ys = extent.map(p => p.y);
  const legacyDimensionsEnabled=roomMeasurements===undefined;
  if(legacyDimensionsEnabled)dimensions.add(buildDimensions({minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)},appearance));

  root.add(apron, foundation, walls, details, symbols, outlines, labels, dimensions);
  if (openingTrim.children.length) {
    batchOpeningTrim(openingTrim);
    details.add(openingTrim);
  }
  const floorFinishes = provisional ? null : buildFloorFinishes(roomVisuals.values(), appearance);
  if (floorFinishes) root.add(floorFinishes);
  const groundVertices = groundContact(apronEdges.length ? apronEdges : foundationEdges);
  const { wallContact, groundContact: groundShadow } = buildContactShading(wallContactVertices, groundVertices, APRON.bottom - .02, appearance);
  if (wallContact) root.add(wallContact);
  if (groundShadow) root.add(groundShadow);
  const shadowGeometry = !provisional && roomVisuals.size && retainedWalls.length
    ? mergeGeometries([...roomVisuals.values()].map(room => room.mesh.geometry)) : null;
  const floorShadow = shadowGeometry ? new THREE.Mesh(shadowGeometry, new THREE.ShadowMaterial({ opacity: FLOOR_SHADOW_OPACITY, depthWrite: false })) : null;
  if (floorShadow) {
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.position.y = .006;
    floorShadow.receiveShadow = true;
    floorShadow.visible = false;
    floorShadow.renderOrder = -3;
    root.add(floorShadow);
  }
  return { root, apron, foundation, walls, details, symbols, outlines, labels, dimensions, roomVisuals, roomDimensionVisuals, constructionHeight,
    wallContact, groundShadow, floorShadow, wallTop, presentationMaterials, openingTrim, floorFinishes, provisionalSymbols: !plan.walls.length, legacyDimensionsEnabled };
}

export function presentPlan(model: ReturnType<typeof buildPlan>, mode: "2d" | "3d", height: number, labels: boolean, dimensions: boolean, progress = mode === "2d" ? 0 : 1, appearance: CanvasAppearance = "light") {
  const planView = progress === 0;
  for (const { material, plan, model: modelToken } of model.presentationMaterials) {
    const token = planView ? plan : modelToken;
    if (material.userData.vizColor === token) continue;
    material.userData.vizColor = token;
    material.color.set(visualizationColor(token, appearance));
  }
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
  model.dimensions.visible = model.legacyDimensionsEnabled && dimensions;
  model.symbols.position.y = 0;
  model.outlines.position.y = 0;
  model.labels.visible = labels || dimensions;
  model.labels.children.forEach(object => {
    const annotation=object.userData.roomAnnotation as {nameMesh:THREE.Mesh|null;dimensionMesh:THREE.Mesh|null;nameScaleNormal?:number;nameScaleCompact?:number;measurementScale?:number;layout?:RoomAnnotationLayout}|undefined;
    if(annotation){
      object.visible=labels||dimensions;
      const nameVisible=labels,measurementVisible=dimensions&&annotation.dimensionMesh?.userData.defaultMeasurementVisible!==false;
      if(annotation.nameMesh){
        annotation.nameMesh.visible=nameVisible;
        const nameScale=labels&&dimensions?annotation.nameScaleCompact:annotation.nameScaleNormal;
        if(nameScale!==undefined)annotation.nameMesh.scale.setScalar(nameScale);
        const variant=annotation.nameMesh.userData.roomLabel as {lines:string[];dimensions:string;rasterScale:number;compact?:boolean}|undefined;
        if(variant&&variant.compact!==!!(labels&&dimensions)&&annotation.nameMesh.material instanceof THREE.MeshBasicMaterial&&annotation.nameMesh.material.map?.image instanceof HTMLCanvasElement){
          variant.compact=!!(labels&&dimensions);
          drawRoomLabel(annotation.nameMesh.material.map.image,variant.lines,variant.dimensions,appearance,variant.rasterScale,variant.compact);
          annotation.nameMesh.material.map.needsUpdate=true;
        }
        const local=annotation.layout?.nameOffset;if(local)annotation.nameMesh.position.set(labels&&!measurementVisible?0:local.x,.01,labels&&!measurementVisible?0:local.z);
      }
      if(annotation.dimensionMesh){annotation.dimensionMesh.visible=measurementVisible;const local=annotation.layout?.measurementOffset;if(local)annotation.dimensionMesh.position.set(!labels&&dimensions?0:local.x,.01,!labels&&dimensions?0:local.z);}
      return;
    }
    object.position.y = .035;
    const measurement = !!object.userData.roomMeasurement;
    object.visible = measurement ? dimensions : labels;
    const baseWidth = object.userData.roomLabel.width as number;
    const compact = !measurement && labels && dimensions;
    const variant = object.userData.roomLabel as { lines:string[]; dimensions:string; rasterScale:number; compact?:boolean };
    if (variant.compact !== compact) {
      variant.compact = compact;
      const texture = (object as THREE.Mesh).material as THREE.MeshBasicMaterial;
      drawRoomLabel(texture.map!.image as HTMLCanvasElement, variant.lines, variant.dimensions, appearance, variant.rasterScale, compact);
      texture.map!.needsUpdate = true;
    }
    object.scale.x = baseWidth * (measurement ? .7 : compact ? .75 : 1);
    object.scale.y = (object.userData.roomLabel.height as number) * (measurement ? .7 : compact ? .75 : 1);
  });
  model.details.traverse(object => {
    if (object instanceof THREE.Mesh && object.userData.archCap) {
      const cap = object.userData.archCap as {side:number; radius:number; width:number; base:number; x:number; z:number; dx:number; dz:number; from:number; to:number};
      const rise = visibleHeight-cap.base;
      const halfOpening = rise <= 0 ? cap.radius : rise >= cap.radius ? 0 : Math.sqrt(cap.radius**2-rise**2);
      const edge = cap.width/2 + (cap.side ? halfOpening : -halfOpening);
      const from = Math.max(cap.from, cap.side ? edge : 0), to = Math.min(cap.to, cap.side ? cap.width : edge);
      object.visible = rise >= 0 && visibleHeight < model.constructionHeight && to-from > .001;
      object.scale.x = Math.max(0,to-from);
      object.position.set(cap.x+cap.dx*(from+to)/2, visibleHeight, cap.z+cap.dz*(from+to)/2);
    }
    if (object instanceof THREE.Mesh && object.userData.arch) {
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.clippingPlanes![0].constant = visibleHeight;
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


