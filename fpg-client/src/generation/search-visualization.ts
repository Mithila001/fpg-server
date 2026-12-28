import * as THREE from "three";
import { visualizationColor, type CanvasAppearance } from "../visualization/colors";

export interface SearchPresentation { active:boolean; animated:boolean; disconnected:boolean; hasPreview:boolean; selected:boolean; preparingFinal:boolean; queued:boolean; cancelling:boolean; submitting:boolean; run:number|null; stage:string|null; elapsed:number|null; budget:number; candidate:{score:number|null;run:number|null;kind:"first"|"better"|"target"}|null }
const stages:Record<string,[string,string]>={run_started:["Initial search","Looking for layouts that fit your needs"],requirements_preprocessing:["Preparing layout","Preparing your requirements"],solver_attempt:["Initial search","Looking for layouts that fit your needs"],initial_geometry:["Developing layout","Arranging the rooms"],refinement:["Refining geometry","Improving the floor plan"],refined_geometry:["Refining geometry","Improving the floor plan"],post_processed_geometry:["Post-processing layout","Fine-tuning the layout"],openings_geometry:["Generating openings","Placing doors and windows"],architectural_evaluation:["Evaluating candidate","Checking floor plan quality"],quality_assessment:["Evaluating candidate","Checking floor plan quality"],run_outcome:["Reviewing candidate","Comparing floor plans"],additional_run:["Exploring another layout","Trying a different arrangement"],finished:["Preparing final model","Finalizing your floor plan"],selected_floor_plan:["Preparing final model","Finalizing your floor plan"]};
function drawText(canvas:HTMLCanvasElement,text:string,size:number,color:string,align:CanvasTextAlign="left") {
  const context=canvas.getContext("2d")!;context.clearRect(0,0,canvas.width,canvas.height);context.fillStyle=color;const inset=Math.min(18,canvas.width*.035),available=canvas.width-inset*2;let fontSize=size;context.font=`650 ${fontSize}px system-ui, sans-serif`;const measured=context.measureText(text).width;if(measured>available)fontSize*=available/measured;context.font=`650 ${fontSize}px system-ui, sans-serif`;context.textAlign=align;context.textBaseline="middle";const x=align==="left"?inset:align==="center"?canvas.width/2:canvas.width-inset;context.fillText(text,x,canvas.height/2);
}
function textPlane(text:string,width:number,height:number,size:number,token:string,appearance:CanvasAppearance,anisotropy:number,align:CanvasTextAlign="left") {
  const canvas=document.createElement("canvas"),aspect=width/height,maxTextureEdge=1024;canvas.width=Math.max(1,Math.round(maxTextureEdge*Math.min(1,aspect)));canvas.height=Math.max(1,Math.round(maxTextureEdge*Math.min(1,1/aspect)));const context=canvas.getContext("2d")!,inset=Math.min(18,canvas.width*.035),pixelsPerUnit=canvas.height/height;let fontSize=size*pixelsPerUnit/.72;context.font=`650 ${fontSize}px system-ui, sans-serif`;const available=canvas.width-inset*2,measured=context.measureText(text).width;if(measured>available)fontSize*=available/measured;drawText(canvas,text,fontSize,visualizationColor(token,appearance),align);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=anisotropy;
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
  mesh.rotation.x=-Math.PI/2;mesh.userData.generationText={text,size:fontSize,token,align};return mesh;
}
function line(points:THREE.Vector3[],token:string,appearance:CanvasAppearance,opacity=1) {
  const material=new THREE.LineBasicMaterial({color:visualizationColor(token,appearance),transparent:opacity<1,opacity,depthWrite:false});
  material.userData.vizColor=token;
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),material);
}
export class SearchVisualization {
  readonly group=new THREE.Group();
  private readonly description:THREE.Mesh;
  private readonly runText:THREE.Mesh;
  private readonly elapsedText:THREE.Mesh;
  private readonly budgetText:THREE.Mesh;
  private readonly budgetFill:THREE.Mesh;
  private readonly timelineGroup=new THREE.Group();
  private readonly activityGroup=new THREE.Group();
  private activityKey="";
  private runKey="RUN 01";
  private activityCurrent:THREE.Group|null=null;
  private activityExit:THREE.Group|null=null;
  private activityFrame:number|null=null;
  private runFrame:number|null=null;
  private timelineFrame:number|null=null;
  private candidateFrame:number|null=null;
  private timelineTarget:number|null=null;
  private candidateGroup:THREE.Group|null=null;
  private candidateKey="";
  private readonly activityX:number;
  private readonly activityWidth:number;
  private readonly activityZ:number;
  private readonly anisotropy:number;
  private readonly scanner:THREE.Line;
  private readonly trail:THREE.Mesh;
  private readonly rings:THREE.Line[]=[];
  private activityDot:THREE.Mesh|null=null;
  private activityHalo:THREE.Mesh|null=null;
  private activityColor="activity-neutral";
  private presentation:SearchPresentation={active:false,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:null,stage:null,elapsed:null,budget:1,candidate:null};
  private raf:number|null=null;
  private fadeFrame:number|null=null;
  private coreFaded=false;
  private reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly motionQuery=matchMedia("(prefers-reduced-motion: reduce)");
  private readonly onMotionChange=(event:MediaQueryListEvent)=>{this.reduced=event.matches;if(this.reduced){this.stop();this.setHaloPhase(0,false);this.finishActivityTransition();if(this.runFrame!==null)cancelAnimationFrame(this.runFrame);this.runFrame=null;this.runText.position.z=this.activityZ;this.setOpacity(this.runText,1);for(const frame of [this.timelineFrame,this.candidateFrame])if(frame!==null)cancelAnimationFrame(frame);this.timelineFrame=this.candidateFrame=null;this.timelineGroup.position.z=this.activityZ+(this.group.userData.short as number)*(.215+(this.presentation.candidate ? .115 : 0));if(this.candidateGroup){this.candidateGroup.scale.setScalar(1);this.setOpacity(this.candidateGroup,1);}if(this.presentation.hasPreview){this.stopFade();this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;this.restoreCoreOpacity();}}else if(this.presentation.active&&this.presentation.animated&&!document.hidden)this.start();};
  private readonly onVisibility=()=>{if(document.hidden)this.stop();else if(this.presentation.active&&this.presentation.animated&&!this.reduced)this.start();};
  private appearance:CanvasAppearance;
  constructor(width:number,length:number,appearance:CanvasAppearance,render:()=>void,anisotropy:number) {
    this.appearance=appearance;this.anisotropy=anisotropy;this.group.userData.span=width;
    const short=Math.min(width,length),centerX=width/2,centerZ=-length/2,radius=short*.36;
    this.group.userData.short=short;this.activityX=-short*.52;this.activityWidth=short*.42;this.activityZ=centerZ-short*.16;
    this.motionQuery.addEventListener("change",this.onMotionChange);document.addEventListener("visibilitychange",this.onVisibility);
    this.group.position.y=1.15;
    const corner=short*.065;
    for(const [x,z,sx,sz] of [[0,0,1,-1],[width,0,-1,-1],[width,-length,-1,1],[0,-length,1,1]]) {
      this.group.add(line([new THREE.Vector3(x,0,z),new THREE.Vector3(x+sx*corner,0,z)],"generation-strong",appearance,.82),line([new THREE.Vector3(x,0,z),new THREE.Vector3(x,0,z+sz*corner)],"generation-strong",appearance,.82));
    }
    this.scanner=line([new THREE.Vector3(0,0,0),new THREE.Vector3(0,0,-length)],"generation-accent",appearance,.8);this.scanner.position.y=.06;this.group.add(this.scanner);
    const trailWidth=width*.2,trailCanvas=document.createElement("canvas");trailCanvas.width=256;trailCanvas.height=2;
    const trailContext=trailCanvas.getContext("2d")!,trailGradient=trailContext.createLinearGradient(0,0,256,0),trailColor=visualizationColor("generation-accent",appearance);
    trailGradient.addColorStop(0,`${trailColor}00`);trailGradient.addColorStop(1,`${trailColor}33`);trailContext.fillStyle=trailGradient;trailContext.fillRect(0,0,256,2);
    const trailTexture=new THREE.CanvasTexture(trailCanvas);trailTexture.colorSpace=THREE.SRGBColorSpace;
    this.trail=new THREE.Mesh(new THREE.PlaneGeometry(trailWidth,length),new THREE.MeshBasicMaterial({map:trailTexture,transparent:true,depthWrite:false,side:THREE.DoubleSide,opacity:0}));
    this.trail.rotation.x=-Math.PI/2;this.trail.position.set(trailWidth/2,0,-length/2);this.trail.userData.searchCore=true;this.group.add(this.trail);
    for(let i=0;i<3;i++) {
      const points=Array.from({length:97},(_,n)=>new THREE.Vector3(Math.cos(n/96*Math.PI*2)*radius,0,Math.sin(n/96*Math.PI*2)*radius));
      const ring=line(points,"generation-accent",appearance,.32);ring.position.set(centerX,.1,centerZ);this.rings.push(ring);this.group.add(ring);
    }
    this.description=textPlane("Searching for a layout",short*.75,short*.07,short*.035,"generation-secondary",appearance,anisotropy,"center");this.description.position.set(centerX,.3,centerZ);this.description.renderOrder=10;this.description.userData.searchCore=true;this.group.add(this.description);
    const ax=this.activityX,aw=this.activityWidth,sz=short;
    this.runText=textPlane("RUN 01",aw,sz*.045,sz*.023,"generation-secondary",appearance,anisotropy,"left");this.runText.position.set(ax+aw/2,.3,this.activityZ);this.group.add(this.runText);
    this.group.add(line([new THREE.Vector3(ax,.26,this.activityZ+sz*.045),new THREE.Vector3(ax+aw,.26,this.activityZ+sz*.045)],"generation-secondary",appearance,.48));
    this.activityGroup.position.set(ax+aw/2,.3,this.activityZ+sz*.095);this.activityGroup.userData.generationActivity=true;this.group.add(this.activityGroup);
    this.elapsedText=textPlane("Waiting",aw*.56,sz*.07,sz*.043,"generation-primary",appearance,anisotropy,"left");
    this.elapsedText.position.set(aw*.28,.3,0);this.timelineGroup.add(this.elapsedText);
    this.budgetText=textPlane("120 s",aw*.4,sz*.06,sz*.025,"generation-secondary",appearance,anisotropy,"right");
    this.budgetText.position.set(aw*.8,.3,0);this.timelineGroup.add(this.budgetText);
    const barHeight=Math.max(.7,sz*.006),track=new THREE.Mesh(new THREE.PlaneGeometry(aw,barHeight),new THREE.MeshBasicMaterial({color:visualizationColor("generation-secondary",appearance),transparent:true,opacity:.28,depthWrite:false}));
    track.rotation.x=-Math.PI/2;track.position.set(aw/2,.26,sz*.045);this.timelineGroup.add(track);
    this.budgetFill=new THREE.Mesh(new THREE.PlaneGeometry(aw,barHeight),new THREE.MeshBasicMaterial({color:visualizationColor("generation-strong",appearance),transparent:true,opacity:.9,depthWrite:false}));
    this.budgetFill.rotation.x=-Math.PI/2;this.budgetFill.geometry.translate(aw/2,0,0);this.budgetFill.position.set(0,.28,sz*.05);this.budgetFill.scale.x=0;this.timelineGroup.add(this.budgetFill);
    (track.material as THREE.MeshBasicMaterial).userData.vizColor="generation-secondary";(this.budgetFill.material as THREE.MeshBasicMaterial).userData.vizColor="generation-strong";
    this.timelineGroup.position.set(ax,.3,this.activityZ+sz*.215);this.timelineGroup.userData.generationTimeline=true;this.group.add(this.timelineGroup);
    this.rings.forEach(object=>object.userData.searchCore=true);this.scanner.userData.searchCore=true;
    this.group.userData.render=render;this.group.traverse(object=>{if(object instanceof THREE.Mesh)object.renderOrder=8;});
  }
  set(value:SearchPresentation) {
    this.presentation=value;this.group.visible=value.active;
    if(!value.active){this.stop();this.stopFade();}
    else if(value.preparingFinal){this.stop();this.stopFade();this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;}
    else if(value.hasPreview){this.stop();this.fadeForPreview();}
    else {this.stopFade();this.coreFaded=false;this.group.traverse(object=>{if(object.userData.searchCore)object.visible=!value.disconnected;});this.restoreCoreOpacity();}
    if(value.active&&this.description.visible)this.draw(this.description,value.preparingFinal?"Preparing final model":value.disconnected?"Checking connection":"Searching for a layout");
    this.updateInformation(value);
    if(value.active&&value.animated&&!this.reduced)this.start();else {this.stop();this.setHaloPhase(0,false);}
  }
  private activity(value:SearchPresentation):[string,string] {
    if(value.preparingFinal)return ["Preparing final model","Finalizing your floor plan"];
    if(value.disconnected)return ["Connection interrupted","Checking connection"];
    if(value.submitting)return ["Preparing generation","Getting things ready"];
    if(value.queued)return ["Waiting in queue","Waiting to start"];
    if(value.cancelling)return ["Cancellation requested","Stopping generation"];
    return value.stage===null?["Preparing generation","Getting things ready"]:stages[value.stage]??["Initial search","Looking for layouts that fit your needs"];
  }
  private updateInformation(value:SearchPresentation) {
    const [heading,detail]=this.activity(value),key=`${heading}\u0000${detail}`;
    if(key!==this.activityKey){this.activityKey=key;this.updateActivity(heading,detail);}
    const color=this.activityColorFor(value);if(color!==this.activityColor){this.activityColor=color;this.setActivityColor(color);}
    const run=`RUN ${(value.run??1).toString().padStart(2,"0")}`;
    if(run!==this.runKey){this.runKey=run;this.draw(this.runText,run);this.animateRun();}
    this.draw(this.elapsedText,value.elapsed===null?"Waiting":`${value.elapsed.toFixed(1)} s`);
    this.draw(this.budgetText,`${value.budget.toFixed(0)} s`);
    const ratio=value.elapsed===null?0:Math.min(1,value.elapsed/Math.max(1,value.budget));
    this.budgetFill.scale.x=ratio;
    this.updateCandidate(value.candidate);
    this.animateTimeline(value.candidate!==null);
  }
  private updateActivity(heading:string,detail:string) {
    const next=new THREE.Group(),size=this.group.userData.short as number,width=this.activityWidth;
    const dotDiameter=size*.038*.43,dotRadius=dotDiameter/2,reserved=dotDiameter*2.7,textWidth=width-reserved;
    const halo=new THREE.Mesh(new THREE.CircleGeometry(1,32),new THREE.MeshBasicMaterial({color:visualizationColor(this.activityColor,this.appearance),transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide}));
    (halo.material as THREE.MeshBasicMaterial).userData.vizColor=this.activityColor;
    halo.rotation.x=-Math.PI/2;halo.position.set(-width/2+reserved*.45,.002,0);halo.scale.setScalar(dotRadius);halo.userData.vizColor=this.activityColor;halo.userData.activityHalo=true;next.add(halo);
    const dot=new THREE.Mesh(new THREE.CircleGeometry(dotRadius,24),new THREE.MeshBasicMaterial({color:visualizationColor(this.activityColor,this.appearance),depthWrite:false,side:THREE.DoubleSide}));
    (dot.material as THREE.MeshBasicMaterial).userData.vizColor=this.activityColor;
    dot.rotation.x=-Math.PI/2;dot.position.set(-width/2+reserved*.45,.004,0);dot.userData.vizColor=this.activityColor;dot.userData.activityDot=true;next.add(dot);
    this.activityHalo=halo;this.activityDot=dot;
    const title=textPlane(heading,textWidth,size*.06,size*.038,"generation-primary",this.appearance,this.anisotropy,"left");
    const desc=textPlane(detail,textWidth,size*.045,size*.025,"generation-secondary",this.appearance,this.anisotropy,"left");
    title.position.set(-width/2+reserved+textWidth/2,0,0);desc.position.set(-width/2+reserved+textWidth/2,0,size*.05);next.add(title,desc);
    if(this.activityFrame!==null)cancelAnimationFrame(this.activityFrame);this.activityFrame=null;
    if(this.activityExit){this.activityGroup.remove(this.activityExit);this.disposeGroup(this.activityExit);}this.activityExit=null;
    const previous=this.activityCurrent;this.activityCurrent=next;this.activityGroup.add(next);
    if(!previous||this.reduced){if(previous){this.activityGroup.remove(previous);this.disposeGroup(previous);}return;}
    this.activityExit=previous;next.position.z=size*.025;this.setOpacity(next,0);
    const start=performance.now(),tick=(now:number)=>{this.activityFrame=null;const t=Math.min(1,(now-start)/350),ease=1-(1-t)**3;next.position.z=size*.025*(1-ease);this.setOpacity(next,ease);previous.position.z=-size*.02*ease;this.setOpacity(previous,1-ease);(this.group.userData.render as ()=>void)();if(t<1)this.activityFrame=requestAnimationFrame(tick);else{this.activityGroup.remove(previous);this.disposeGroup(previous);this.activityExit=null;this.setOpacity(next,1);}};
    this.activityFrame=requestAnimationFrame(tick);
  }
  private activityColorFor(value:SearchPresentation):string {
    if(value.disconnected||value.cancelling||value.queued)return "activity-amber";
    if(value.preparingFinal||value.stage==="post_processed_geometry"||value.stage==="openings_geometry"||value.stage==="finished"||value.stage==="selected_floor_plan")return "activity-green";
    if(value.stage==="initial_geometry"||value.stage==="refinement"||value.stage==="refined_geometry"||value.stage==="architectural_evaluation"||value.stage==="quality_assessment"||value.stage==="run_outcome")return "activity-blue";
    return "activity-neutral";
  }
  private setActivityColor(color:string){
    for(const object of [this.activityDot,this.activityHalo])if(object?.material instanceof THREE.MeshBasicMaterial){object.material.color.set(visualizationColor(color,this.appearance));object.material.userData.vizColor=color;object.userData.vizColor=color;}
  }
  private setHaloPhase(phase:number,enabled=true){
    if(!this.activityHalo)return;const eased=1-(1-phase)**2;this.activityHalo.scale.setScalar((this.group.userData.short as number)*.038*.43*.5*(1+eased*.8));(this.activityHalo.material as THREE.MeshBasicMaterial).opacity=!enabled||this.reduced?0:.23*(1-phase);
  }
  private animateRun(){
    if(this.runFrame!==null)cancelAnimationFrame(this.runFrame);this.runFrame=null;
    if(this.reduced){this.setOpacity(this.runText,1);return;}
    const size=this.group.userData.short as number,start=performance.now();this.runText.position.z=this.activityZ+size*.012;this.setOpacity(this.runText,0);
    const tick=(now:number)=>{this.runFrame=null;const t=Math.min(1,(now-start)/180),ease=1-(1-t)**3;this.runText.position.z=this.activityZ+size*.012*(1-ease);this.setOpacity(this.runText,ease);(this.group.userData.render as ()=>void)();if(t<1)this.runFrame=requestAnimationFrame(tick);};this.runFrame=requestAnimationFrame(tick);
  }
  private updateCandidate(candidate:SearchPresentation["candidate"]) {
    const key=candidate?`${candidate.kind}:${candidate.run}:${candidate.score}`:"";
    if(key===this.candidateKey)return;this.candidateKey=key;if(this.candidateFrame!==null)cancelAnimationFrame(this.candidateFrame);this.candidateFrame=null;
    if(this.candidateGroup){this.group.remove(this.candidateGroup);this.disposeGroup(this.candidateGroup);this.candidateGroup=null;}
    if(!candidate)return;
    const size=this.group.userData.short as number,iconSize=size*.018,title=candidate.kind==="target"?"Target quality reached":candidate.kind==="better"?"Better layout found":"Suitable layout found",detail=candidate.kind==="better"?"Exploring further options":candidate.kind==="first"?"Looking for better options":null;
    const group=new THREE.Group(),circle=Array.from({length:49},(_,i)=>new THREE.Vector3(Math.cos(i/48*Math.PI*2)*iconSize,0,Math.sin(i/48*Math.PI*2)*iconSize));
    const mark=line(circle,"generation-success",this.appearance,1),check=line([new THREE.Vector3(-iconSize*.48,0,0),new THREE.Vector3(-iconSize*.08,0,iconSize*.38),new THREE.Vector3(iconSize*.56,0,-iconSize*.4)],"generation-success",this.appearance,1);mark.position.x=check.position.x=iconSize*1.35;
    group.add(mark,check);const x=iconSize*2.7,width=this.activityWidth-x;
    const titleMesh=textPlane(title,width,size*.045,size*.027,"generation-success",this.appearance,this.anisotropy,"left");titleMesh.position.set(x+width/2,.01,0);group.add(titleMesh);
    if(detail){const detailMesh=textPlane(detail,width,size*.04,size*.023,"generation-success",this.appearance,this.anisotropy,"left");detailMesh.position.set(x+width/2,.01,size*.04);group.add(detailMesh);}
    group.position.set(this.activityX,.3,this.activityZ+size*.215);group.userData.generationCandidate=true;this.group.add(group);this.candidateGroup=group;
    if(!this.reduced){if(this.candidateFrame!==null)cancelAnimationFrame(this.candidateFrame);const start=performance.now();group.scale.setScalar(.98);this.setOpacity(group,0);const tick=(now:number)=>{this.candidateFrame=null;const t=Math.min(1,(now-start-300)/200),ease=1-(1-t)**3;group.scale.setScalar(.98+.02*ease);this.setOpacity(group,ease);(this.group.userData.render as ()=>void)();if(t<1)this.candidateFrame=requestAnimationFrame(tick);};this.candidateFrame=requestAnimationFrame(tick);}
  }
  private animateTimeline(hasCandidate:boolean){
    const size=this.group.userData.short as number,target=this.activityZ+size*(.215+(hasCandidate ? .115 : 0));
    if(this.reduced){if(this.timelineFrame!==null)cancelAnimationFrame(this.timelineFrame);this.timelineFrame=null;this.timelineGroup.position.z=target;return;}
    if(this.timelineTarget===target)return;this.timelineTarget=target;
    if(Math.abs(this.timelineGroup.position.z-target)<.01)return;
    if(this.timelineFrame!==null)cancelAnimationFrame(this.timelineFrame);const from=this.timelineGroup.position.z,start=performance.now(),tick=(now:number)=>{this.timelineFrame=null;const t=Math.min(1,(now-start)/270),ease=1-(1-t)**3;this.timelineGroup.position.z=from+(target-from)*ease;(this.group.userData.render as ()=>void)();if(t<1)this.timelineFrame=requestAnimationFrame(tick);};this.timelineFrame=requestAnimationFrame(tick);
  }
  private setOpacity(object:THREE.Object3D,opacity:number){object.traverse(child=>{if(child instanceof THREE.Mesh){const materials=Array.isArray(child.material)?child.material:[child.material];materials.forEach(material=>{material.transparent=true;material.opacity=opacity;});}else if(child instanceof THREE.Line){child.material.transparent=true;child.material.opacity=opacity;}});}
  private disposeGroup(group:THREE.Group){group.traverse(object=>{if(object instanceof THREE.Mesh||object instanceof THREE.Line){object.geometry.dispose();for(const material of Array.isArray(object.material)?object.material:[object.material]){if(material instanceof THREE.MeshBasicMaterial&&material.map)material.map.dispose();material.dispose();}}});}
  private coreObjects(){return this.group.children.filter(object=>object.userData.searchCore);}
  private draw(mesh:THREE.Mesh,text:string){const data=mesh.userData.generationText as {text:string;size:number;token:string;align:CanvasTextAlign};if(data.text===text)return;data.text=text;const texture=(mesh.material as THREE.MeshBasicMaterial).map!;drawText(texture.image as HTMLCanvasElement,text,data.size,visualizationColor(data.token,this.appearance),data.align);texture.needsUpdate=true;}
  private finishActivityTransition(){if(this.activityFrame!==null)cancelAnimationFrame(this.activityFrame);this.activityFrame=null;if(this.activityExit){this.activityGroup.remove(this.activityExit);this.disposeGroup(this.activityExit);this.activityExit=null;}if(this.activityCurrent){this.activityCurrent.position.z=0;this.setOpacity(this.activityCurrent,1);}}
  private coreMaterials(){return this.coreObjects().flatMap(object=>object instanceof THREE.Line||object instanceof THREE.Mesh?(Array.isArray(object.material)?object.material:[object.material]):[]);}
  private restoreCoreOpacity(){for(const material of this.coreMaterials())if(material.userData.searchOpacity!==undefined){material.opacity=material.userData.searchOpacity as number;delete material.userData.searchOpacity;}}
  private fadeForPreview(){if(this.coreFaded)return;if(this.reduced){this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;return;}if(this.fadeFrame!==null)return;const materials=this.coreMaterials();for(const material of materials)if(material.userData.searchOpacity===undefined)material.userData.searchOpacity=material.opacity;const start=performance.now(),tick=(now:number)=>{this.fadeFrame=null;const t=Math.min(1,(now-start)/180),opacity=1-t;for(const material of materials)material.opacity=(material.userData.searchOpacity as number)*opacity;(this.group.userData.render as ()=>void)();if(t<1)this.fadeFrame=requestAnimationFrame(tick);else{this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;}};this.fadeFrame=requestAnimationFrame(tick);}
  private stopFade(){if(this.fadeFrame!==null)cancelAnimationFrame(this.fadeFrame);this.fadeFrame=null;}
  setAppearance(appearance:CanvasAppearance){if(appearance===this.appearance)return;this.appearance=appearance;this.group.traverse(object=>{if(object instanceof THREE.Line){const material=object.material as THREE.LineBasicMaterial;material.color.set(visualizationColor(material.userData.vizColor as string,appearance));}else if(object instanceof THREE.Mesh){const material=object.material as THREE.MeshBasicMaterial;if(material.color&&material.userData.vizColor)material.color.set(visualizationColor(material.userData.vizColor as string,appearance));const data=object.userData.generationText as {text:string}|undefined;if(data&&(object!==this.description||object.visible)){const old=data.text;data.text="";this.draw(object,old);}}});const material=this.trail.material,canvas=material instanceof THREE.MeshBasicMaterial?material.map?.image as HTMLCanvasElement|null:null;if(canvas&&material instanceof THREE.MeshBasicMaterial){const context=canvas.getContext("2d")!,gradient=context.createLinearGradient(0,0,256,0),color=visualizationColor("generation-accent",appearance);context.clearRect(0,0,256,2);gradient.addColorStop(0,`${color}00`);gradient.addColorStop(1,`${color}33`);context.fillStyle=gradient;context.fillRect(0,0,256,2);material.map!.needsUpdate=true;}}
  private start(){if(this.raf!==null||document.hidden)return;const startedAt=performance.now(),tick=(now:number)=>{this.raf=null;if(!this.presentation.active||!this.presentation.animated||this.reduced||document.hidden)return;const elapsed=(now-startedAt)/1000;this.setHaloPhase((elapsed/1.6)%1);if(!this.presentation.hasPreview&&!this.presentation.preparingFinal&&!this.presentation.disconnected){const span=this.group.userData.span as number,trailWidth=span*.2,sweep=(elapsed/3.8)%1,x=sweep*span;this.scanner.position.x=x;const edgeFade=Math.min(1,sweep/.04,(1-sweep)/.04);(this.scanner.material as THREE.LineBasicMaterial).opacity=.8*edgeFade;const shownWidth=Math.min(x,trailWidth);this.trail.scale.x=shownWidth/trailWidth;this.trail.position.x=x-shownWidth/2;(this.trail.material as THREE.MeshBasicMaterial).opacity=edgeFade;this.rings.forEach((ring,i)=>{const phase=(elapsed/2.5+i/3)%1;ring.scale.setScalar(.12+phase*.88);(ring.material as THREE.LineBasicMaterial).opacity=.32*(1-phase);});}(this.group.userData.render as ()=>void)();this.raf=requestAnimationFrame(tick);};this.raf=requestAnimationFrame(tick);}
  private stop(){if(this.raf!==null)cancelAnimationFrame(this.raf);this.raf=null;}
  dispose(){this.stop();this.stopFade();this.finishActivityTransition();for(const frame of [this.runFrame,this.timelineFrame,this.candidateFrame])if(frame!==null)cancelAnimationFrame(frame);this.runFrame=this.timelineFrame=this.candidateFrame=null;this.motionQuery.removeEventListener("change",this.onMotionChange);document.removeEventListener("visibilitychange",this.onVisibility);this.group.traverse(object=>{if(object instanceof THREE.Mesh||object instanceof THREE.Line){object.geometry.dispose();for(const material of Array.isArray(object.material)?object.material:[object.material]){if(material instanceof THREE.MeshBasicMaterial&&material.map)material.map.dispose();material.dispose();}}});}
}
