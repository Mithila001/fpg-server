import type { Point } from "../visualization/floor-plan";

export interface LandLimits { minimum_land_vertices: number; maximum_land_vertices: number; maximum_absolute_coordinate: number }
export interface Road { boundary_edge_index: number; role: string; road_type: string }
export interface LandDocument { boundary: Point[]; roads: Road[] }
export const initialLand: LandDocument = { boundary: [{x: 0, y: 0}, {x: 180, y: 0}, {x: 180, y: 240}, {x: 0, y: 240}], roads: [] };
export const snap = (value: number) => Math.round(value);
export const signedArea = (points: Point[]) => points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0) / 2;
export const area = (points: Point[]) => Math.abs(signedArea(points));
const cross = (a: Point, b: Point, c: Point) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const onSegment = (a: Point, b: Point, c: Point, eps: number) => Math.abs(cross(a,b,c)) <= eps && c.x >= Math.min(a.x,b.x)-eps && c.x <= Math.max(a.x,b.x)+eps && c.y >= Math.min(a.y,b.y)-eps && c.y <= Math.max(a.y,b.y)+eps;
function intersects(a: Point,b: Point,c: Point,d: Point,eps: number) {
  const ab1=cross(a,b,c), ab2=cross(a,b,d), cd1=cross(c,d,a), cd2=cross(c,d,b);
  return ((ab1 > eps && ab2 < -eps || ab1 < -eps && ab2 > eps) && (cd1 > eps && cd2 < -eps || cd1 < -eps && cd2 > eps)) || onSegment(a,b,c,eps) || onSegment(a,b,d,eps) || onSegment(c,d,a,eps) || onSegment(c,d,b,eps);
}
export function validateBoundary(points: Point[], limits: LandLimits): string | null {
  if (points.length < Math.max(4, limits.minimum_land_vertices) || points.length > Math.min(100, limits.maximum_land_vertices)) return `Use ${Math.max(4, limits.minimum_land_vertices)}–${Math.min(100, limits.maximum_land_vertices)} vertices.`;
  if (points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isInteger(p.x) || !Number.isInteger(p.y) || Math.abs(p.x) > limits.maximum_absolute_coordinate || Math.abs(p.y) > limits.maximum_absolute_coordinate)) return "Coordinates must be whole project units within the configured range.";
  if (new Set(points.map(p => `${p.x},${p.y}`)).size !== points.length) return "Vertices cannot overlap.";
  const tolerance = 1e-7 + 1e-9 * Math.max(1, ...points.flatMap(p => [Math.abs(p.x), Math.abs(p.y)]));
  // ponytail: pairwise intersection checks are O(n?), bounded by the API limit of 100 vertices; use a sweep-line if that limit grows.
  for (let i=0; i<points.length; i++) {
    const a=points[i], b=points[(i+1)%points.length];
    if (Math.hypot(a.x-b.x,a.y-b.y) < 1) return "Boundary edges must be at least 0.1 m long.";
    for (let j=i+1; j<points.length; j++) if (j !== i+1 && !(i===0 && j===points.length-1) && intersects(a,b,points[j],points[(j+1)%points.length],tolerance)) return "Boundary edges cannot intersect.";
  }
  if (area(points) <= tolerance) return "Land area must be greater than zero.";
  let direction = 0;
  for (let i=0; i<points.length; i++) {
    const turn=cross(points[i],points[(i+1)%points.length],points[(i+2)%points.length]);
    if (Math.abs(turn) <= tolerance) return "Adjacent boundary edges cannot be collinear.";
    if (direction && Math.sign(turn)!==direction) return "The land boundary must be convex.";
    direction=Math.sign(turn);
  }
  return null;
}
export function moveVertex(points: Point[], index: number, p: Point, limits: LandLimits): Point[] | null {
  if (index < 0 || index >= points.length || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const next = points.map((v,i) => i===index ? {x:snap(p.x),y:snap(p.y)} : v);
  return validateBoundary(next, limits) ? null : next;
}
export function addVertex(points: Point[], limits: LandLimits): Point[] | null {
  if (points.length >= Math.min(100, limits.maximum_land_vertices)) return null;
  let index=0; for(let i=1;i<points.length;i++) if(distance(points[i],points[(i+1)%points.length])>distance(points[index],points[(index+1)%points.length])) index=i;
  const a=points[index], b=points[(index+1)%points.length], length=distance(a,b), sign=signedArea(points)>=0?1:-1;
  const mx=(a.x+b.x)/2, my=(a.y+b.y)/2, nx=(b.y-a.y)/length*sign, ny=-(b.x-a.x)/length*sign, offset=Math.max(1,length*.15);
  for(const side of [1,-1]) { const candidate={x:snap(mx+nx*offset*side),y:snap(my+ny*offset*side)}, next=[...points.slice(0,index+1),candidate,...points.slice(index+1)]; if(!validateBoundary(next,limits)) return next; }
  return null;
}
export function removeVertex(points: Point[], index: number, limits: LandLimits): Point[] | null {
  if(index<0 || index>=points.length) return null; const next=points.filter((_,i)=>i!==index); return validateBoundary(next,limits)?null:next;
}
export function scaleArea(points: Point[], target: number, limits: LandLimits): Point[] | null {
  if(!Number.isFinite(target)||target<=0||area(points)<=0) return null;
  const center={x:points.reduce((s,p)=>s+p.x,0)/points.length,y:points.reduce((s,p)=>s+p.y,0)/points.length}, factor=Math.sqrt(target/area(points));
  const next=points.map(p=>({x:snap(center.x+(p.x-center.x)*factor),y:snap(center.y+(p.y-center.y)*factor)})); return validateBoundary(next,limits)?null:next;
}
export function changeBoundary(doc: LandDocument, boundary: Point[]): LandDocument {
  if (doc.boundary.length === boundary.length && doc.boundary.every((p,i)=>p.x===boundary[i].x && p.y===boundary[i].y)) return doc;
  return { boundary, roads: [] };
}
export const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y);
export function nearestEdge(p: Point, points: Point[]) {
  let best={index:-1,distance:Infinity};
  points.forEach((a,index)=>{const b=points[(index+1)%points.length], dx=b.x-a.x,dy=b.y-a.y, den=dx*dx+dy*dy; if(!den)return; const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/den)); const dist=Math.hypot(p.x-(a.x+t*dx),p.y-(a.y+t*dy)); if(dist<best.distance) best={index,distance:dist};}); return best;
}
