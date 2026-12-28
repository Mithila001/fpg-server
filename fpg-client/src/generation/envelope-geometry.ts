import * as THREE from "three";
import { buildDimensions, line } from "../visualization/plan-geometry";
import { visualizationColor, type CanvasAppearance } from "../visualization/colors";
import { envelopePoints } from "./requirements";

export interface EnvelopeView { width: number; length: number }
export function buildEnvelope(view: EnvelopeView, appearance: CanvasAppearance = "light") {
  const {width,length}=view, points=envelopePoints(width,length);
  const group=new THREE.Group();
  const shape=new THREE.Shape(); points.forEach((p,i)=>i?shape.lineTo(p.x,p.y):shape.moveTo(p.x,p.y)); shape.closePath();
  const material=new THREE.MeshBasicMaterial({color:visualizationColor("envelope-fill",appearance),transparent:true,opacity:.18,side:THREE.DoubleSide,depthWrite:false}); material.userData.vizColor="envelope-fill";
  const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),material);
  mesh.rotation.x=-Math.PI/2; mesh.position.y=.25; mesh.userData.envelopeFill=true; group.add(mesh);
  const vectors=points.map(p=>new THREE.Vector3(p.x,.7,-p.y)); group.add(line([...vectors,vectors[0]],"envelope-edge",appearance));
  const xs=points.map(point=>point.x), ys=points.map(point=>point.y);
  const dimensions=buildDimensions({minX:Math.min(...xs),maxX:Math.max(...xs),minY:Math.min(...ys),maxY:Math.max(...ys)},appearance,{offset:5,tickLength:4,labelGap:3,horizontalSide:"negativeY",verticalSide:"positiveX"});
  group.add(dimensions);
  return {group, boundary:points, dimensions};
}
