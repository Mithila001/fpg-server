import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/generation/search-visualization.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { SearchVisualization } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);

let canvasAllocations=0;
globalThis.document = {
  documentElement: {},
  addEventListener() {},
  removeEventListener() {},
  createElement: () => { canvasAllocations++; return {
    getContext: () => ({
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {}, clearRect() {}, fillText() {}, measureText: text => ({ width: String(text).length * 12 }),
    }),
  }; },
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#424a6b" });
globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });

const search = new SearchVisualization(120, 100, "light", () => {}, 8);
search.set({active:true,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"run_started",elapsed:1.2,budget:120,candidate:null});
const labels = []; search.group.traverse(object => { if (object.userData.generationText) labels.push(object); });
assert.equal(labels.length, 6, "removing the central timer leaves only the existing left-side information and status labels");
for (const label of labels) {
  assert.equal(label.rotation.x, -Math.PI / 2, "loading lettering stays on the floor plane");
  assert.equal(label.material.map.anisotropy, 8, "labels use the renderer's supported anisotropic filtering");
}
assert.equal(labels.some(label => label.userData.generationText.text === "RUN 01"), true, "run identity remains in world space");
assert.equal(labels.some(label => label.userData.generationText.text === "Initial search"), true, "stage activity remains in world space");
const elapsed=labels.find(label=>label.userData.generationText.text==="1.2 s");
assert.equal(elapsed.userData.generationText.align,"left","the left-side elapsed clock remains left aligned");
assert.equal(elapsed.userData.searchCore,undefined,"the left-side elapsed clock remains independent of central loading effects");
assert.equal(labels.some(label=>label.userData.searchCore&&label.userData.generationText.text==="1.2 s"),false,"no central timer is created");
const description=labels.find(label=>label.userData.generationText.text==="Searching for a layout");
assert.equal(description.userData.generationText.align,"center","central description uses centered texture alignment");
assert.equal(description.userData.searchCore,true,"central description fades with provisional geometry");
assert.equal(description.position.x,60,"central status label uses the envelope center x coordinate");
assert.equal(description.position.z,-50,"central status label uses the envelope center z coordinate");
assert.ok(description.renderOrder>search.group.children.find(object=>object.userData.searchCore&&object!==description)?.renderOrder,"status text renders above ripple rings");
const elapsedTexture=elapsed.material.map,firstElapsedVersion=elapsedTexture.version,allocatedCanvases=canvasAllocations,sceneChildCount=search.group.children.length;
search.set({active:true,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"run_started",elapsed:1.3,budget:120,candidate:null});
assert.equal(elapsed.material.map,elapsedTexture,"elapsed ticks reuse the existing texture");
assert.ok(elapsedTexture.version>firstElapsedVersion,"left-side elapsed text refreshes its existing texture");
assert.equal(canvasAllocations,allocatedCanvases,"elapsed ticks do not allocate additional canvases");
assert.equal(search.group.children.length,sceneChildCount,"elapsed ticks do not recreate scene geometry");
const versionBeforeHiddenTick=elapsedTexture.version,descriptionTexture=description.material.map,descriptionVersion=descriptionTexture.version;
search.set({active:true,animated:false,disconnected:false,hasPreview:true,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"initial_geometry",elapsed:1.3,budget:120,candidate:null});
assert.equal(description.visible,false,"provisional geometry hides the central description");
assert.equal(labels.find(label=>label.userData.generationText.text==="RUN 01").visible,true,"left-side run information remains visible with provisional geometry");
search.set({active:true,animated:false,disconnected:true,hasPreview:true,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"initial_geometry",elapsed:1.4,budget:120,candidate:null});
assert.equal(elapsedTexture.version>versionBeforeHiddenTick,true,"left-side elapsed text continues updating while provisional geometry is shown");
assert.equal(descriptionTexture.version,descriptionVersion,"hidden central description skips texture updates");
search.set({active:true,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"initial_geometry",elapsed:1.5,budget:120,candidate:null});
assert.equal(elapsed.userData.generationText.text,"1.5 s","left-side elapsed clock refreshes to the latest presentation");
assert.ok(elapsedTexture.version>versionBeforeHiddenTick,"elapsed text continues refreshing with provisional geometry");
assert.equal(elapsed.material.map,elapsedTexture,"elapsed updates reuse the original texture");
search.dispose();
function verifyTextureBounds(width,length) {
  const instance=new SearchVisualization(width,length,"light",()=>{},8),textMeshes=[];instance.group.traverse(object=>{if(object.userData.generationText)textMeshes.push(object);});
  for(const mesh of textMeshes){const image=mesh.material.map.image,planeAspect=mesh.geometry.parameters.width/mesh.geometry.parameters.height;assert.ok(image.width<=1024&&image.height<=1024,"generation text texture edges are capped at 1024 px");assert.ok(image.width>=1&&image.height>=1,"generation text texture edges remain valid");assert.ok(Math.abs(image.width/image.height-planeAspect)/planeAspect<.01,`bounded texture preserves plane aspect ratio (${image.width}x${image.height}, plane aspect ${planeAspect})`);}
  const elapsedDimensions=textMeshes.find(mesh=>mesh.userData.generationText.text==="Waiting").material.map.image;
  instance.dispose();return [elapsedDimensions.width,elapsedDimensions.height];
}
assert.deepEqual(verifyTextureBounds(2,1.6),verifyTextureBounds(2000,1600),"texture dimensions are independent of architectural scale");
let frameId=0;const frames=new Map();
globalThis.requestAnimationFrame=callback=>{const id=++frameId;frames.set(id,callback);return id;};
globalThis.cancelAnimationFrame=id=>frames.delete(id);
globalThis.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
const animated=new SearchVisualization(120,100,"light",()=>{},8);
const value={active:true,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"run_started",elapsed:2,budget:120,candidate:null};
animated.set(value);animated.set({...value,stage:"requirements_preprocessing"});animated.set({...value,stage:"refinement",candidate:{score:80,run:1,kind:"first"}});
while(frames.size){const pending=[...frames.values()];frames.clear();pending.forEach(callback=>callback(performance.now()+1000));}
const activity=animated.group.children.find(object=>object.userData.generationActivity);
const activityObjects=[];activity.traverse(object=>activityObjects.push(object));
const dot=activityObjects.find(object=>object.userData.activityDot),halo=activityObjects.find(object=>object.userData.activityHalo);
assert.ok(dot&&halo,"activity indicator keeps a filled dot and expanding halo in the Three.js scene");
assert.equal(dot.userData.vizColor,"activity-blue","geometry refinement uses the muted blue activity color");
assert.equal(halo.userData.vizColor,"activity-blue","halo follows the current activity color");
assert.equal(activity.children.length,1,"rapid stage transitions dispose the outgoing world-space text group");
const candidate=animated.group.children.find(object=>object.userData.generationCandidate);
const timeline=animated.group.children.find(object=>object.userData.generationTimeline);
assert.ok(candidate&&timeline,"candidate feedback and timeline remain in the Three.js scene");
assert.ok(Math.abs(timeline.position.z-candidate.position.z-11.5)<.01,"expanded timeline settles 0.115 short below candidate feedback");
assert.ok(candidate.children[0].position.x-1.8>0,"candidate check-circle stays fully inside the left information boundary");
assert.equal(candidate.children.find(object=>object.userData.generationText)?.userData.generationText.align,"left","candidate heading aligns immediately after its icon");
animated.dispose();
globalThis.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
const reduced=new SearchVisualization(120,100,"light",()=>{},8),reducedValue={...value,animated:true};
reduced.set(reducedValue);
const reducedActivity=reduced.group.children.find(object=>object.userData.generationActivity),reducedObjects=[];reducedActivity.traverse(object=>reducedObjects.push(object));
assert.equal((reducedObjects.find(object=>object.userData.activityHalo).material).opacity,0,"reduced motion keeps the activity dot and disables halo expansion");
assert.ok(reducedObjects.find(object=>object.userData.activityDot),"reduced motion retains the solid activity dot");
reduced.dispose();
console.log("World-space generation layout and interrupted stage transitions passed.");
