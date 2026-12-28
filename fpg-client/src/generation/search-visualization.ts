import * as THREE from "three";
import { visualizationColor, type CanvasAppearance } from "../visualization/colors";

export interface SearchPresentation { active:boolean; animated:boolean; disconnected:boolean; hasPreview:boolean; selected:boolean; preparingFinal:boolean; run:number|null; stage:string|null; elapsed:number|null; budget:number; alternative:boolean }
const stages:Record<string,[string,string]>={
  run_started:["Initial search","Solving spatial constraints"],requirements_preprocessing:["Preparing layout","Organizing spatial requirements"],solver_attempt:["Initial search","Exploring possible arrangements"],initial_geometry:["Developing layout","Building a first arrangement"],refinement:["Refining geometry","Improving room relationships"],refined_geometry:["Refining geometry","Checking the revised layout"],post_processed_geometry:["Post-processing layout","Resolving architectural details"],openings_geometry:["Generating openings","Placing doors and windows"],architectural_evaluation:["Evaluating candidate","Checking layout quality"],run_outcome:["Reviewing candidate","Comparing this layout"],quality_assessment:["Evaluating candidate","Checking layout quality"],additional_run:["Exploring another layout","Searching a new arrangement"],finished:["Preparing final model","Selecting the best candidate"],selected_floor_plan:["Preparing final model","Loading selected geometry"]
};
function drawText(canvas: HTMLCanvasElement, text: string, size: number, color: string, align: CanvasTextAlign) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.font = `650 ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(text, align === "left" ? 8 : canvas.width / 2, canvas.height / 2, canvas.width - 24);
}

function textPlane(text:string, width:number, height:number, size:number, token:string, appearance:CanvasAppearance, anisotropy:number, align:CanvasTextAlign="center") {
  const canvas=document.createElement("canvas"); canvas.width=1024; canvas.height=192;
  drawText(canvas, text, size, visualizationColor(token, appearance), align);
  const texture=new THREE.CanvasTexture(canvas); texture.colorSpace=THREE.SRGBColorSpace;
  // Preserve strokes when the camera compresses the floor along one axis.
  texture.anisotropy = anisotropy;
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
  mesh.rotation.x=-Math.PI/2; mesh.userData.generationText={text,size,token,align}; return mesh;
}
function line(points:THREE.Vector3[],token:string,appearance:CanvasAppearance,opacity=1) { const material=new THREE.LineBasicMaterial({color:visualizationColor(token,appearance),transparent:opacity<1,opacity,depthWrite:false}); material.userData.vizColor=token; return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),material); }
export class SearchVisualization {
  readonly group=new THREE.Group();
  private readonly timer:THREE.Mesh;
  private readonly description:THREE.Mesh;
  private readonly run:THREE.Mesh;
  private readonly heading:THREE.Mesh;
  private readonly detail:THREE.Mesh;
  private readonly budgetText:THREE.Mesh;
  private readonly budgetFill:THREE.Mesh;
  private readonly scanner:THREE.Line;
  private readonly trail:THREE.Mesh;
  private readonly rings:THREE.Line[]=[];
  private readonly arc:THREE.Line;
  private presentation:SearchPresentation={active:false,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,run:null,stage:null,elapsed:null,budget:1,alternative:false};
  private startedAt=0; private elapsedBase=0; private lastText=0; private lastShown=""; private raf:number|null=null; private fadeFrame:number|null=null; private coreFaded=false;
  private reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly motionQuery=matchMedia("(prefers-reduced-motion: reduce)");
  private readonly onMotionChange=(event:MediaQueryListEvent)=>{this.reduced=event.matches;if(this.reduced){this.stop();if(this.presentation.hasPreview){this.stopFade();this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;this.restoreCoreOpacity();}}else if(this.presentation.active&&this.presentation.animated&&!document.hidden)this.start();};
  private readonly onVisibility=()=>{if(document.hidden)this.stop();else if(this.presentation.active&&this.presentation.animated&&!this.reduced)this.start();};
  private appearance:CanvasAppearance;
  constructor(width:number,length:number,appearance:CanvasAppearance,render:()=>void, anisotropy:number) {
    this.appearance=appearance; this.group.userData.span=width;
    const short=Math.min(width,length), centerX=width/2, centerZ=-length/2, radius=short*.36;
    this.motionQuery.addEventListener("change",this.onMotionChange);document.addEventListener("visibilitychange",this.onVisibility);
    this.group.position.y=1.15;
    const corner=Math.min(width,length)*.065;for(const [x,z,sx,sz] of [[0,0,1,-1],[width,0,-1,-1],[width,-length,-1,1],[0,-length,1,1]]){this.group.add(line([new THREE.Vector3(x,0,z),new THREE.Vector3(x+sx*corner,0,z)],"generation-strong",appearance,.82),line([new THREE.Vector3(x,0,z),new THREE.Vector3(x,0,z+sz*corner)],"generation-strong",appearance,.82));}
    this.scanner=line([new THREE.Vector3(0,0,0),new THREE.Vector3(0,0,-length)],"generation-accent",appearance,.8); this.scanner.position.y=.06; this.group.add(this.scanner);
    const trailWidth=width*.2, trailCanvas=document.createElement("canvas");trailCanvas.width=256;trailCanvas.height=2;const trailContext=trailCanvas.getContext("2d")!,trailGradient=trailContext.createLinearGradient(0,0,256,0),trailColor=visualizationColor("generation-accent",appearance);trailGradient.addColorStop(0,`${trailColor}00`);trailGradient.addColorStop(1,`${trailColor}33`);trailContext.fillStyle=trailGradient;trailContext.fillRect(0,0,256,2);const trailTexture=new THREE.CanvasTexture(trailCanvas);trailTexture.colorSpace=THREE.SRGBColorSpace;
    this.trail=new THREE.Mesh(new THREE.PlaneGeometry(trailWidth,length),new THREE.MeshBasicMaterial({map:trailTexture,transparent:true,depthWrite:false,side:THREE.DoubleSide,opacity:0}));this.trail.rotation.x=-Math.PI/2;this.trail.position.set(trailWidth/2,0,-length/2);this.trail.userData.searchCore=true;this.group.add(this.trail);
    for(let i=0;i<3;i++){const points=Array.from({length:97},(_,n)=>new THREE.Vector3(Math.cos(n/96*Math.PI*2)*radius,0,Math.sin(n/96*Math.PI*2)*radius)); const ring=line(points,"generation-accent",appearance,.32); ring.position.set(centerX,.1,centerZ); this.rings.push(ring); this.group.add(ring);}
    const arcPoints=Array.from({length:34},(_,i)=>{const a=(i/33)*Math.PI*1.15;return new THREE.Vector3(Math.cos(a)*short*.115,0,Math.sin(a)*short*.115);}); this.arc=line(arcPoints,"generation-strong",appearance,.85); this.arc.position.set(centerX, .2, centerZ); this.group.add(this.arc);
    this.timer=textPlane("Waiting",short*.85,short*.16,96,"generation-primary",appearance,anisotropy); this.timer.position.set(centerX, .3, centerZ); this.group.add(this.timer);
    this.description=textPlane("Preparing generation",short*.75,short*.07,66,"generation-secondary",appearance,anisotropy); this.description.position.set(centerX,.3,centerZ+short*.19); this.group.add(this.description);
    const ax=-short*.52, aw=short*.42; this.run=textPlane("RUN 01",aw,short*.08,72,"generation-secondary",appearance,anisotropy,"left"); this.run.position.set(ax,.25,centerZ-short*.14); this.group.add(this.run);
    this.group.add(line([new THREE.Vector3(ax,.2,centerZ-short*.09),new THREE.Vector3(ax+aw,.2,centerZ-short*.09)],"generation-secondary",appearance,.55));
    this.heading=textPlane("Preparing generation",aw,short*.09,86,"generation-primary",appearance,anisotropy,"left"); this.heading.position.set(ax,.25,centerZ); this.group.add(this.heading);
    this.detail=textPlane("Waiting to start",aw,short*.08,72,"generation-secondary",appearance,anisotropy,"left"); this.detail.position.set(ax,.25,centerZ+short*.065); this.group.add(this.detail);
    const track=new THREE.Mesh(new THREE.PlaneGeometry(aw,Math.max(1,short*.007)),new THREE.MeshBasicMaterial({color:visualizationColor("generation-secondary",appearance),transparent:true,opacity:.25,depthWrite:false})); track.rotation.x=-Math.PI/2; track.position.set(ax+aw/2,.25,centerZ+short*.14); this.group.add(track);
    this.budgetFill=new THREE.Mesh(new THREE.PlaneGeometry(1,Math.max(1,short*.007)),new THREE.MeshBasicMaterial({color:visualizationColor("generation-strong",appearance),transparent:true,opacity:.8,depthWrite:false})); this.budgetFill.rotation.x=-Math.PI/2; this.budgetFill.position.set(ax,.27,centerZ+short*.14); this.budgetFill.scale.x=0; this.budgetFill.geometry.translate(.5,0,0); this.group.add(this.budgetFill);this.group.userData.budgetWidth=aw;
    this.budgetText=textPlane("Waiting for worker",aw,short*.08,66,"generation-secondary",appearance,anisotropy,"left"); this.budgetText.position.set(ax,.25,centerZ+short*.205); this.group.add(this.budgetText);
    this.timer.userData.hideWithPreview=true; this.description.userData.hideWithPreview=true; this.arc.userData.searchCore=true; this.rings.forEach(o=>o.userData.searchCore=true); this.scanner.userData.searchCore=true;
    this.group.userData.render=render; this.group.traverse(o=>{if(o instanceof THREE.Mesh)o.renderOrder=8;});
  }
  set(value:SearchPresentation) { const now=performance.now(), current=this.elapsed(now), starting=!this.presentation.active&&value.active; this.presentation=value; if(starting){this.startedAt=now;this.elapsedBase=value.elapsed??0;} else if(value.elapsed!==null&&value.elapsed>this.elapsedBase){this.elapsedBase=Math.max(value.elapsed,current??0);this.startedAt=now;} this.group.visible=value.active; if(!value.active){this.stop();this.stopFade();} else if(value.preparingFinal){this.stop();this.stopFade();this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;} else if(value.hasPreview){this.stop();this.fadeForPreview();} else {this.stopFade();this.coreFaded=false;this.group.traverse(o=>{if(o.userData.searchCore)o.visible=!value.disconnected;if(o.userData.hideWithPreview)o.visible=true;});this.restoreCoreOpacity();} this.updateText(true); if(value.active&&value.animated&&!value.hasPreview&&!value.preparingFinal&&!this.reduced)this.start(); else this.stop(); }
  private elapsed(now:number){return this.presentation.elapsed===null?null:Math.max(this.elapsedBase,(this.elapsedBase+(now-this.startedAt)/1000));}
  private updateText(force=false){const p=this.presentation, now=performance.now(); if(!force&&now-this.lastText<125)return; this.lastText=now;
    const elapsed=this.elapsed(now), stageText=p.preparingFinal?["Preparing final model","Loading authoritative walls"]:p.disconnected?["Connection interrupted","Checking generation status"]:p.stage===null?["Preparing generation","Waiting to start"]:p.alternative?["Exploring another layout","Searching a new arrangement"]:stages[p.stage]??["Initial search","Solving spatial constraints"], shown=elapsed===null?"Waiting":`${elapsed.toFixed(1)} s`, run=`RUN ${(p.run??1).toString().padStart(2,"0")}`, desc=p.preparingFinal?"Preparing final model":p.disconnected?"Connection interrupted":p.alternative?"Exploring another layout":p.active&&p.elapsed===null?"Preparing generation":"Searching for a layout", budget=elapsed===null?"Waiting for worker":`${elapsed.toFixed(1)} / ${Math.max(1,p.budget).toFixed(0)} s`;
    if(shown!==this.lastShown){this.lastShown=shown;this.draw(this.timer,shown);}
    this.draw(this.description,desc);this.draw(this.run,run);this.draw(this.heading,stageText[0]);this.draw(this.detail,p.elapsed===null?"Waiting to start":stageText[1]);this.draw(this.budgetText,budget);
    this.budgetFill.scale.x=(this.group.userData.budgetWidth as number)*(elapsed===null?0:Math.min(1,elapsed/Math.max(1,p.budget)));
  }
  private draw(mesh: THREE.Mesh, text: string) {
    const data = mesh.userData.generationText as { text: string; size: number; token: string; align: CanvasTextAlign };
    if (data.text === text) return;
    data.text = text;
    const texture = (mesh.material as THREE.MeshBasicMaterial).map!;
    drawText(texture.image as HTMLCanvasElement, text, data.size, visualizationColor(data.token, this.appearance), data.align);
    texture.needsUpdate = true;
  }
  private coreObjects(){return this.group.children.filter(object=>object.userData.searchCore||object.userData.hideWithPreview);}
  private coreMaterials(){return this.coreObjects().flatMap(object=>object instanceof THREE.Line||object instanceof THREE.Mesh?(Array.isArray(object.material)?object.material:[object.material]):[]);}
  private restoreCoreOpacity(){for(const material of this.coreMaterials())if(material.userData.searchOpacity!==undefined){material.opacity=material.userData.searchOpacity as number;delete material.userData.searchOpacity;}}
  private fadeForPreview(){if(this.coreFaded)return;if(this.reduced){this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;return;}if(this.fadeFrame!==null)return;const materials=this.coreMaterials();for(const material of materials)if(material.userData.searchOpacity===undefined)material.userData.searchOpacity=material.opacity;const start=performance.now(),tick=(now:number)=>{this.fadeFrame=null;const t=Math.min(1,(now-start)/180),opacity=1-t;for(const material of materials)material.opacity=(material.userData.searchOpacity as number)*opacity;(this.group.userData.render as ()=>void)();if(t<1)this.fadeFrame=requestAnimationFrame(tick);else{this.coreObjects().forEach(object=>object.visible=false);this.coreFaded=true;}};this.fadeFrame=requestAnimationFrame(tick);}
  private stopFade(){if(this.fadeFrame!==null)cancelAnimationFrame(this.fadeFrame);this.fadeFrame=null;}
  setAppearance(appearance:CanvasAppearance){if(appearance===this.appearance)return;this.appearance=appearance;this.group.traverse(o=>{if(o instanceof THREE.Line){const m=o.material as THREE.LineBasicMaterial;m.color.set(visualizationColor(m.userData.vizColor as string,appearance));}else if(o instanceof THREE.Mesh){const m=o.material as THREE.MeshBasicMaterial;if(m.color&&m.userData.vizColor)m.color.set(visualizationColor(m.userData.vizColor as string,appearance));const data=o.userData.generationText as {text:string}|undefined;if(data){const old=data.text;data.text="";this.draw(o,old);}}});const trailMaterial=this.trail.material,canvas=trailMaterial instanceof THREE.MeshBasicMaterial?trailMaterial.map?.image as HTMLCanvasElement|null:null;if(canvas&&trailMaterial instanceof THREE.MeshBasicMaterial){const ctx=canvas.getContext("2d")!,gradient=ctx.createLinearGradient(0,0,256,0),color=visualizationColor("generation-accent",appearance);ctx.clearRect(0,0,256,2);gradient.addColorStop(0,`${color}00`);gradient.addColorStop(1,`${color}33`);ctx.fillStyle=gradient;ctx.fillRect(0,0,256,2);trailMaterial.map!.needsUpdate=true;}}
  private start(){if(this.raf!==null||document.hidden)return;const tick=(now:number)=>{this.raf=null;if(!this.presentation.active||!this.presentation.animated||this.reduced||document.hidden)return;const elapsed=(now-this.startedAt)/1000;const span=this.group.userData.span as number,trailWidth=span*.2,sweep=(elapsed/3.8)%1,x=sweep*span;this.scanner.position.x=x;const edgeFade=Math.min(1,sweep/.04,(1-sweep)/.04);(this.scanner.material as THREE.LineBasicMaterial).opacity=.8*edgeFade;const shownWidth=Math.min(x,trailWidth);this.trail.scale.x=shownWidth/trailWidth;this.trail.position.x=x-shownWidth/2;(this.trail.material as THREE.MeshBasicMaterial).opacity=edgeFade;this.rings.forEach((ring,i)=>{const phase=(elapsed/2.5+i/3)%1;ring.scale.setScalar(.12+phase*.88);(ring.material as THREE.LineBasicMaterial).opacity=.32*(1-phase);});this.arc.rotation.y=-elapsed/3.7*Math.PI*2;this.updateText();(this.group.userData.render as ()=>void)();this.raf=requestAnimationFrame(tick);};this.raf=requestAnimationFrame(tick);}
  private stop(){if(this.raf!==null)cancelAnimationFrame(this.raf);this.raf=null;}
  dispose(){this.stop();this.stopFade();this.motionQuery.removeEventListener("change",this.onMotionChange);document.removeEventListener("visibilitychange",this.onVisibility);this.group.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.Line){o.geometry.dispose();for(const material of Array.isArray(o.material)?o.material:[o.material]){if(material instanceof THREE.MeshBasicMaterial&&material.map)material.map.dispose();material.dispose();}}});}
}
