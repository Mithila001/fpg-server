import * as THREE from "three";
import { label, line } from "../visualization/plan-geometry";
import { visualizationColor, type CanvasAppearance } from "../visualization/colors";
import { envelopePoints } from "./requirements";

export interface EnvelopeView { width: number; length: number }
export function buildEnvelope(view: EnvelopeView, appearance: CanvasAppearance = "light") {
  const {width,length}=view, points=envelopePoints(width,length);
  const group=new THREE.Group();
  const shape=new THREE.Shape(); points.forEach((p,i)=>i?shape.lineTo(p.x,-p.y):shape.moveTo(p.x,-p.y)); shape.closePath();
  const material=new THREE.MeshBasicMaterial({color:visualizationColor("envelope-fill",appearance),transparent:true,opacity:.18,side:THREE.DoubleSide,depthWrite:false}); material.userData.vizColor="envelope-fill";
  const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),material);
  mesh.rotation.x=-Math.PI/2; mesh.position.y=.25; mesh.userData.envelopeFill=true; group.add(mesh);
  const vectors=points.map(p=>new THREE.Vector3(p.x,.7,p.y)); group.add(line([...vectors,vectors[0]],"envelope-edge",appearance));
  const widthLine=line([new THREE.Vector3(0,.7,-5),new THREE.Vector3(width,.7,-5)],"dimension",appearance);
  const lengthLine=line([new THREE.Vector3(width+5,.7,0),new THREE.Vector3(width+5,.7,length)],"dimension",appearance);
  const widthLabel=label(`Width  ${(width/10).toFixed(1)} m`,width/2,-8,1,2.5,"dimension",appearance);
  const lengthLabel=label(`Length  ${(length/10).toFixed(1)} m`,width+9,length/2,1,2.5,"dimension",appearance);
  widthLabel.userData.envelopeLabel=true; lengthLabel.userData.envelopeLabel=true;
  group.add(widthLine,lengthLine,widthLabel,lengthLabel);
  return {group, boundary:points};
}
