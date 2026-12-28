import * as THREE from "three";
import type { Point } from "../visualization/floor-plan";
import { area, distance, signedArea, type LandDocument } from "./geometry";
import type { SpatialResult } from "./api";
import { label, line } from "../visualization/plan-geometry";
import { visualizationColor, type CanvasAppearance } from "../visualization/colors";

const vector = (p: Point, y = .3) => new THREE.Vector3(p.x,y,-p.y);
function polygon(group: THREE.Group, points: Point[], colorToken: string, edgeToken: string, height: number, opacity: number, appearance: CanvasAppearance) {
  if(points.length < 3) return;
  const shape=new THREE.Shape(); points.forEach((p,i)=>i?shape.lineTo(p.x,p.y):shape.moveTo(p.x,p.y)); shape.closePath();
  const material=new THREE.MeshBasicMaterial({color:visualizationColor(colorToken,appearance),transparent:opacity<1,opacity,side:THREE.DoubleSide,depthWrite:opacity===1}); material.userData.vizColor=colorToken;
  const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),material);
  mesh.rotation.x=-Math.PI/2; mesh.position.y=height; group.add(mesh);
  group.add(line([...points.map(p=>vector(p,height+.05)),vector(points[0],height+.05)],edgeToken,appearance));
}
export interface LandView { doc: LandDocument; selectedVertex: number | null; selectedEdge: number | null; previewEdge: number | null; result: SpatialResult | null; editing: boolean; suppressSummary?: boolean }
function vertexLabel(text:string,x:number,y:number,appearance:CanvasAppearance){
  const canvas=document.createElement("canvas");canvas.width=96;canvas.height=40;
  const context=canvas.getContext("2d")!;context.fillStyle=appearance==="dark"?"rgba(24,31,46,.94)":"rgba(255,255,255,.96)";context.strokeStyle=visualizationColor("land-selected",appearance);context.lineWidth=2;context.beginPath();context.roundRect(2,2,92,36,10);context.fill();context.stroke();
  context.font="600 32px system-ui,sans-serif";context.textAlign="center";context.textBaseline="middle";context.fillStyle=visualizationColor("label",appearance);context.fillText(text,48,20);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));sprite.position.set(x,.8,-y);sprite.scale.set(5.76,2.4,1);sprite.renderOrder=21;sprite.userData.landVertexLabel=true;return sprite;
}
function landLabel(text:string,x:number,z:number,y:number,pixels:number,token:string,appearance:CanvasAppearance){
  const sprite=label(text,x,z,y,2.4,token,appearance),texture=(sprite.material as THREE.SpriteMaterial).map!;
  const canvas=texture.image as HTMLCanvasElement;canvas.width=Math.min(2048,Math.max(512,text.length*38+48));canvas.height=96;
  const resized=canvas.getContext("2d")!;resized.font="600 72px system-ui,sans-serif";resized.textAlign="center";resized.textBaseline="middle";resized.fillStyle=visualizationColor(token,appearance);resized.fillText(text,canvas.width/2,48);texture.needsUpdate=true;
  sprite.userData.landAnnotationPixels=pixels;sprite.userData.landAnnotationAspect=canvas.width/canvas.height;return sprite;
}
export function buildLand(view: LandView, appearance: CanvasAppearance = "light") {
  const group=new THREE.Group(), {boundary,roads}=view.doc;
  polygon(group,boundary,"land-parcel","land-edge",.02,1,appearance);
  if(view.result) { polygon(group,view.result.buildable_boundary,"buildable","buildable-edge",.08,1,appearance); polygon(group,view.result.usable_boundary,"usable","usable-edge",.14,1,appearance); }
  const n=boundary.length, sign=signedArea(boundary)>=0?1:-1;
  boundary.forEach((a,i)=>{
    const b=boundary[(i+1)%n], len=distance(a,b), nx=(b.y-a.y)/len*sign, ny=-(b.x-a.x)/len*sign;
    if(roads.some(r=>r.boundary_edge_index===i) || view.previewEdge===i) {
      const d=roads.some(r=>r.boundary_edge_index===i)?12:8;
      const road=[{x:a.x+nx*1,y:a.y+ny*1},{x:b.x+nx*1,y:b.y+ny*1},{x:b.x+nx*d,y:b.y+ny*d},{x:a.x+nx*d,y:a.y+ny*d}];
      polygon(group,road,view.previewEdge===i?"road-preview":"road","land-edge",-.03,1,appearance);
      if(d>=11){const offset=d/2+.5,center=[{x:a.x+nx*offset,y:a.y+ny*offset},{x:b.x+nx*offset,y:b.y+ny*offset}];const marking=new THREE.Line(new THREE.BufferGeometry().setFromPoints(center.map(p=>vector(p,.02))),new THREE.LineDashedMaterial({color:visualizationColor("dimension",appearance),dashSize:2.4,gapSize:2.2,transparent:true,opacity:.7}));marking.computeLineDistances();group.add(marking);}
      group.add(landLabel(roads.find(r=>r.boundary_edge_index===i)?.road_type.replaceAll("_"," ") ?? "Road preview",(a.x+b.x)/2+nx*(d+4),-(a.y+b.y)/2-ny*(d+4),.4,12,"label",appearance));
    }
    group.add(line([vector(a,.5),vector(b,.5)],view.selectedEdge===i||view.previewEdge===i?"land-selected":"land-edge",appearance));
    const mid={x:(a.x+b.x)/2+nx*3,y:(a.y+b.y)/2+ny*3};
    group.add(landLabel(`${(len/10).toFixed(1)} m`,mid.x,-mid.y,.6,11,"dimension",appearance));
    if(view.editing) {
      const handleToken=view.selectedVertex===i?"handle-selected":"handle";
      const material=new THREE.MeshBasicMaterial({color:visualizationColor(handleToken,appearance),side:THREE.DoubleSide,depthTest:false}); material.userData.vizColor=handleToken;
      const circle=new THREE.Mesh(new THREE.CircleGeometry(1,24),material);
      circle.rotation.x=-Math.PI/2; circle.position.copy(vector(a,.8)); circle.renderOrder=20; circle.userData.handle=true; circle.userData.vertexIndex=i; circle.userData.handleScale=view.selectedVertex===i?7/6:5/6; group.add(circle);
      if(view.selectedVertex===i){const halo=new THREE.Mesh(new THREE.RingGeometry(1.1,1.45,24),new THREE.MeshBasicMaterial({color:visualizationColor("land-selected",appearance),transparent:true,opacity:.4,side:THREE.DoubleSide,depthTest:false}));halo.rotation.x=-Math.PI/2;halo.position.copy(vector(a,.79));halo.renderOrder=19;halo.userData.handle=true;halo.userData.handleScale=7/6;group.add(halo);}
      group.add(vertexLabel(`V${i+1}`,a.x+9.5,a.y-1.8,appearance));
    }
  });
  if(view.result && !view.suppressSummary) {
    const c=view.result.usable_boundary.reduce((s,p)=>({x:s.x+p.x/view.result!.usable_boundary.length,y:s.y+p.y/view.result!.usable_boundary.length}),{x:0,y:0});
    group.add(landLabel(`Usable space  ${(view.result.floor_width/10).toFixed(1)} x ${(view.result.floor_length/10).toFixed(1)} m`,c.x,-c.y,.6,14,"label",appearance));
  } else if (!view.suppressSummary) {
    const c=boundary.reduce((s,p)=>({x:s.x+p.x/n,y:s.y+p.y/n}),{x:0,y:0}); group.add(landLabel(`${(area(boundary)/100).toFixed(1)} m²`,c.x,-c.y,.6,15,"label",appearance));
  }
  return group;
}
