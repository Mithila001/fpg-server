import * as THREE from "three";
import { buildLand } from "../land/land-geometry";
import type { LandDocument } from "../land/geometry";
import type { SpatialResult } from "../land/api";
import { label, line } from "../visualization/plan-geometry";
import { envelopePoints } from "./requirements";

export interface EnvelopeView { width: number; length: number; context?: { doc: LandDocument; result: SpatialResult }; showContext?: boolean }
export function buildEnvelope(view: EnvelopeView) {
  const {width,length,context}=view, points=envelopePoints(width,length,context?.result.placement);
  const group=context && view.showContext!==false ? buildLand({doc:context.doc,selectedVertex:null,selectedEdge:null,previewEdge:null,result:context.result,editing:false,suppressSummary:true}) : new THREE.Group();
  const shape=new THREE.Shape(); points.forEach((p,i)=>i?shape.lineTo(p.x,-p.y):shape.moveTo(p.x,-p.y)); shape.closePath();
  const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:0x6fa38c,transparent:true,opacity:context?.result?.usable_boundary ? .50 : .65,side:THREE.DoubleSide,depthWrite:false}));
  mesh.rotation.x=-Math.PI/2; mesh.position.y=.25; mesh.userData.envelopeFill=true; group.add(mesh);
  const vectors=points.map(p=>new THREE.Vector3(p.x,.7,p.y)); group.add(line([...vectors,vectors[0]],0x245d4c));
  const center=points.reduce((s,p)=>({x:s.x+p.x/4,y:s.y+p.y/4}),{x:0,y:0});
  const caption=label(`Floor envelope  ${(width/10).toFixed(1)} x ${(length/10).toFixed(1)} m`,center.x,center.y,1,2.8); caption.userData.envelopeLabel=true; group.add(caption);
  return {group, boundary: context && view.showContext!==false ? context.doc.boundary : points};
}
