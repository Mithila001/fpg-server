import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/generation/search-visualization.ts"],
  bundle: true, platform: "node", format: "esm", write: false,
});
const { SearchVisualization } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);

globalThis.document = {
  documentElement: {},
  addEventListener() {},
  removeEventListener() {},
  createElement: () => ({
    getContext: () => ({
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {}, clearRect() {}, fillText() {}, measureText: text => ({ width: String(text).length * 12 }),
    }),
  }),
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#424a6b" });
globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });

const search = new SearchVisualization(120, 100, "light", () => {}, 8);
search.set({active:true,animated:false,disconnected:false,hasPreview:false,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"run_started",elapsed:1.2,budget:120,candidate:null});
const labels = []; search.group.traverse(object => { if (object.userData.generationText) labels.push(object); });
assert.equal(labels.length, 7);
for (const label of labels) {
  assert.equal(label.rotation.x, -Math.PI / 2, "loading lettering stays on the floor plane");
  assert.equal(label.material.map.anisotropy, 8, "labels use the renderer's supported anisotropic filtering");
}
assert.equal(labels.some(label => label.userData.generationText.text === "RUN 01"), true, "run identity remains in world space");
assert.equal(labels.some(label => label.userData.generationText.text === "Initial search"), true, "stage activity remains in world space");
const timer=labels.find(label=>label.userData.generationText.text==="1.2 s");
assert.equal(timer.userData.generationText.align,"center","central timer uses centered texture alignment");
assert.equal(timer.userData.searchCore,true,"central timer fades with provisional geometry");
assert.ok(Math.abs(timer.material.map.image.width/timer.material.map.image.height-timer.geometry.parameters.width/timer.geometry.parameters.height)<.01,"text texture and plane share an aspect ratio");
const description=labels.find(label=>label.userData.generationText.text==="Searching for a layout");
assert.equal(description.userData.generationText.align,"center","central description uses centered texture alignment");
assert.equal(description.userData.searchCore,true,"central description fades with provisional geometry");
search.set({active:true,animated:false,disconnected:false,hasPreview:true,selected:false,preparingFinal:false,queued:false,cancelling:false,submitting:false,run:1,stage:"initial_geometry",elapsed:1.3,budget:120,candidate:null});
assert.equal(timer.visible,false,"provisional geometry hides the central timer");
assert.equal(description.visible,false,"provisional geometry hides the central description");
assert.equal(labels.find(label=>label.userData.generationText.text==="RUN 01").visible,true,"left-side run information remains visible with provisional geometry");
search.dispose();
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
assert.equal(activityObjects.filter(object=>object.userData.activityIndicator).length,1,"rapid stage transitions keep one activity indicator");
assert.equal(activity.children.length,1,"rapid stage transitions dispose the outgoing world-space text group");
const candidate=animated.group.children.find(object=>object.userData.generationCandidate);
const timeline=animated.group.children.find(object=>object.userData.generationTimeline);
assert.ok(candidate&&timeline,"candidate feedback and timeline remain in the Three.js scene");
assert.ok(Math.abs(timeline.position.z-candidate.position.z-11.5)<.01,"expanded timeline settles 0.115 short below candidate feedback");
assert.ok(candidate.children[0].position.x-1.8>0,"candidate check-circle stays fully inside the left information boundary");
assert.equal(candidate.children.find(object=>object.userData.generationText)?.userData.generationText.align,"left","candidate heading aligns immediately after its icon");
animated.dispose();
console.log("World-space generation layout and interrupted stage transitions passed.");
