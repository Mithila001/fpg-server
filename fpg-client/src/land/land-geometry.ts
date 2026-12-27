import * as THREE from "three";
import type { Point } from "../visualization/floor-plan";
import { area, distance, signedArea, type LandDocument } from "./geometry";
import type { SpatialResult } from "./api";
import { label, line } from "../visualization/plan-geometry";

const vector = (p: Point, y = .3) => new THREE.Vector3(p.x,y,p.y);
function polygon(group: THREE.Group, points: Point[], color: number, height: number, opacity: number) {
  if(points.length < 3) return;
  const shape=new THREE.Shape(); points.forEach((p,i)=>i?shape.lineTo(p.x,-p.y):shape.moveTo(p.x,-p.y)); shape.closePath();
  const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color,transparent:opacity<1,opacity,side:THREE.DoubleSide,depthWrite:opacity===1}));
  mesh.rotation.x=-Math.PI/2; mesh.position.y=height; group.add(mesh);
  group.add(line([...points.map(p=>vector(p,height+.05)),vector(points[0],height+.05)],color===0xdce9dd?0x668e76:0x5b7770));
}
export interface LandView { doc: LandDocument; selectedVertex: number | null; selectedEdge: number | null; previewEdge: number | null; result: SpatialResult | null; editing: boolean; suppressSummary?: boolean }
export function buildLand(view: LandView) {
  const group=new THREE.Group(), {boundary,roads}=view.doc;
  polygon(group,boundary,0xe0ebe2,.02,1);
  if(view.result) { polygon(group,view.result.buildable_boundary,0xdce9dd,.08,1); polygon(group,view.result.usable_boundary,0xb7d9c6,.14,1); }
  const n=boundary.length, sign=signedArea(boundary)>=0?1:-1;
  boundary.forEach((a,i)=>{
    const b=boundary[(i+1)%n], len=distance(a,b), nx=(b.y-a.y)/len*sign, ny=-(b.x-a.x)/len*sign;
    if(roads.some(r=>r.boundary_edge_index===i) || view.previewEdge===i) {
      const d=roads.some(r=>r.boundary_edge_index===i)?12:8;
      const road=[{x:a.x+nx*1,y:a.y+ny*1},{x:b.x+nx*1,y:b.y+ny*1},{x:b.x+nx*d,y:b.y+ny*d},{x:a.x+nx*d,y:a.y+ny*d}];
      polygon(group,road,view.previewEdge===i?0xd5e3dc:0xd2dcda,-.03,1);
      group.add(label(roads.find(r=>r.boundary_edge_index===i)?.road_type.replaceAll("_"," ") ?? "Road preview",(a.x+b.x)/2+nx*d/2,(a.y+b.y)/2+ny*d/2,.4,2.7));
    }
    group.add(line([vector(a,.5),vector(b,.5)],view.selectedEdge===i||view.previewEdge===i?0x187765:0x526d63));
    const mid={x:(a.x+b.x)/2+nx*3,y:(a.y+b.y)/2+ny*3};
    group.add(label(`${(len/10).toFixed(1)} m`,mid.x,mid.y,.6,2.4));
    if(view.editing) {
      const circle=new THREE.Mesh(new THREE.CircleGeometry(1,24),new THREE.MeshBasicMaterial({color:view.selectedVertex===i?0x186c5c:0xffffff,side:THREE.DoubleSide,depthTest:false}));
      circle.rotation.x=-Math.PI/2; circle.position.copy(vector(a,.8)); circle.renderOrder=20; circle.userData.handle=true; group.add(circle);
    }
  });
  if(view.result && !view.suppressSummary) {
    const c=view.result.usable_boundary.reduce((s,p)=>({x:s.x+p.x/view.result!.usable_boundary.length,y:s.y+p.y/view.result!.usable_boundary.length}),{x:0,y:0});
    group.add(label(`Usable space  ${(view.result.floor_width/10).toFixed(1)} x ${(view.result.floor_length/10).toFixed(1)} m`,c.x,c.y,.6,3));
  } else if (!view.suppressSummary) {
    const c=boundary.reduce((s,p)=>({x:s.x+p.x/n,y:s.y+p.y/n}),{x:0,y:0}); group.add(label(`${(area(boundary)/100).toFixed(1)} m²`,c.x,c.y,.6,3));
  }
  return group;
}
