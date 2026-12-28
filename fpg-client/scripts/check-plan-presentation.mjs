import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Box3, DirectionalLight, Raycaster, Vector3 } from "three";

const bundle = await build({
  stdin: { contents: 'export { buildPlan, buildDimensions, presentPlan, disposeTree } from "./src/visualization/plan-geometry.ts"; export { PlanViewport, floorWorkspacePlacement } from "./src/visualization/plan-viewport.ts"; export { buildEnvelope } from "./src/generation/envelope-geometry.ts"; export { buildLand } from "./src/land/land-geometry.ts"; export { sampleFloorPlan } from "./src/visualization/sample-floor-plan.ts"; export { applyVisualizationAppearance } from "./src/visualization/colors.ts"; export { openingsOnWall } from "./src/visualization/wall-openings.ts";', resolveDir: process.cwd() },
  bundle: true, platform: "node", format: "esm", write: false,
});
globalThis.HTMLCanvasElement = class {
  getContext() {
    return { fillText() {}, clearRect() {}, resetTransform() {}, scale() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, measureText(text) { return { width: text.length * 55 }; } };
  }
};
globalThis.document = { documentElement: {}, createElement: () => new HTMLCanvasElement() };
globalThis.getComputedStyle = () => ({ getPropertyValue: name => name.startsWith("--viz-dark-") ? "#303030" : "#808080" });
const { buildPlan, buildDimensions, buildEnvelope, buildLand, PlanViewport, floorWorkspacePlacement, presentPlan, disposeTree, sampleFloorPlan, applyVisualizationAppearance, openingsOnWall } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const sitePlacement={origin:{x:25,y:40},x_axis:[0,1],y_axis:[-1,0]};
assert.equal(floorWorkspacePlacement("floor",sitePlacement),null,"floor workspace keeps result geometry in the same local frame as its envelope");
assert.equal(floorWorkspacePlacement("land",sitePlacement),sitePlacement,"site placement remains available outside floor-workspace presentation");
const landDoc={boundary:[{x:0,y:0},{x:100,y:0},{x:100,y:80},{x:0,y:80}],roads:[{boundary_edge_index:0,role:"main_entry",road_type:"main_road"}]};
const landView=buildLand({doc:landDoc,selectedVertex:1,selectedEdge:0,previewEdge:null,result:null,editing:true},"dark");
assert.equal(landView.children.filter(child=>child.userData.handle).length,5,"editing land has four screen-scaled handles plus a selected halo");
assert.equal(landView.children.filter(child=>child.userData.landVertexLabel).length,4,"each editing vertex has a visible index label");
assert.ok(landView.children.some(child=>child.material?.isLineDashedMaterial),"a wide road strip has a dashed center marking");
assert.ok(landView.children.find(child=>child.userData.vizText==="main road").position.z>0,"road label sits beyond the road strip instead of covering its centerline");
disposeTree(landView);
const reviewLand=buildLand({doc:landDoc,selectedVertex:null,selectedEdge:0,previewEdge:null,result:{project_units_per_meter:10,buildable_boundary:landDoc.boundary,usable_boundary:landDoc.boundary,floor_width:118,floor_length:90,floor_width_alignment:"parallel_to_entry_road",placement:{origin:{x:0,y:0},x_axis:[1,0],y_axis:[0,1]},duration_seconds:1},editing:false},"light");
const usableCaption=reviewLand.children.find(child=>child.userData.vizText?.startsWith("Usable space"));
assert.ok(usableCaption.userData.landAnnotationAspect>5.33,"long usable-space text gets a wide enough canvas to avoid clipping");
disposeTree(reviewLand);
const sharedDimensions=buildDimensions({minX:0,maxX:100,minY:0,maxY:150});
assert.equal(sharedDimensions.children.length,8,"shared dimensions contain two measurement lines, four endpoint ticks and two labels");
assert.deepEqual(sharedDimensions.children.filter(child=>child.userData.vizLabel==="dimension").map(child=>child.userData.vizText),["10.0 m","15.0 m"]);
const envelope=buildEnvelope({width:100,length:150});
assert.equal(envelope.dimensions.children.length,8,"envelope owns one complete dimension group");
assert.deepEqual(envelope.dimensions.children.filter(child=>child.userData.vizLabel==="dimension").map(child=>child.userData.vizText),["10.0 m","15.0 m"]);
assert.equal(envelope.dimensions.children[0].geometry.getAttribute("position").getZ(0),5,"envelope width line sits below the boundary in the default front-bottom view");
assert.ok(envelope.dimensions.children.filter(child=>child.userData.vizLabel==="dimension").every(label=>label.material.map.image.width<=1024&&label.material.map.image.height<=1024),"dimension textures stay within the bounded texture size");
const model = buildPlan(sampleFloorPlan);
{
  const roomLabels=[...model.roomVisuals.values()].map(room=>room.label).filter(Boolean);
  assert.ok(roomLabels.length>0&&roomLabels.every(label=>label.userData.roomLabel.dimensions),"room names and sizes stay in the original combined labels");
  assert.equal(model.roomDimensionVisuals.size,0,"the active plan has no experimental internal dimension visuals");
  assert.equal(model.dimensions.children[0].children.filter(child=>child.userData.vizLabel==="dimension").length,2,"the active plan has one original exterior measurement per axis");
  const label=roomLabels[0],baseScale=label.scale.clone(),texture=label.material.map;
  presentPlan(model,"2d",28,true,true);
  assert.ok(label.visible&&label.scale.equals(baseScale));
  presentPlan(model,"2d",28,true,false);
  assert.ok(label.visible&&label.scale.equals(baseScale)&&label.material.map===texture,"Dimensions does not resize, redraw, or hide room-size labels");
  presentPlan(model,"2d",28,false,true);
  assert.ok(!label.visible&&model.dimensions.visible,"Dimensions shows exterior measurements without room annotations");
  presentPlan(model,"2d",28,false,false);
  assert.ok(!label.visible&&!model.dimensions.visible,"both display controls off hides both annotation types");
}
{
  // Exercise the viewport's presentation methods on the shared model without a WebGL context.
  const viewport = Object.assign(Object.create(PlanViewport.prototype), {
    model, workspace: "floor", provisional: false, presentation: 1, planTransition: null, transitionFrame: null,
    settings: { mode: "3d", wallHeight: 3, appearance: "dark" },
    keyLight: new DirectionalLight(), shadowDirection: new Vector3(1, 2, 1).normalize(),
    renderer: { shadowMap: {} }, shadowModel: null, shadowUpdates: 0,
    trafficHeatmap: { group: { visible: false } }, ventilationHeatmap: { group: { visible: false } },
    walkingRoutes: { group: { visible: true } },
  });
  viewport.applyArchitecturalEffects();
  const contact = model.wallContact.material.opacity, ground = model.groundShadow.material.opacity;
  const room = model.roomVisuals.values().next().value.mesh.material.color;
  applyVisualizationAppearance(model.root, "dark");
  const roomBase = room.clone();
  viewport.setAnalyticalRoomStyle(false, true);
  for (const [traffic, ventilation, shadow, wall, finish] of [
    [false, false, .25, 1, .085],
    [true, false, .1875, .85, .06375],
    [true, true, .15, .75, .051],
    [false, false, .25, 1, .085],
  ]) {
    viewport.trafficHeatmap.group.visible = traffic;
    viewport.ventilationHeatmap.group.visible = ventilation;
    viewport.setAnalyticalRoomStyle(traffic || ventilation);
    viewport.applyArchitecturalEffects();
    viewport.updateFloorShadow();
    assert.ok(model.floorFinishes.visible && model.wallContact.visible && model.floorShadow.visible && viewport.keyLight.castShadow);
    assert.equal(model.floorShadow.material.opacity, shadow);
    assert.equal(model.wallContact.material.opacity, contact * wall);
    assert.equal(model.groundShadow.material.opacity, ground);
    assert.ok(model.floorFinishes.children.every(mesh => Math.abs(mesh.material.opacity - finish) < 1e-12));
    assert.equal(viewport.shadowUpdates, 1, "analytical presentation reuses the shadow map");
  }
  assert.ok(room.equals(roomBase), "turning off analytical presentation restores the current theme's room color");
  viewport.settings.mode = "2d";
  viewport.presentation = 0;
  viewport.applyArchitecturalEffects();
  viewport.updateFloorShadow();
  assert.ok(!model.floorFinishes.visible && !model.wallContact.visible && !model.floorShadow.visible && !viewport.keyLight.castShadow);
  applyVisualizationAppearance(model.root, "light");
}
assert.ok(model.foundation.children.length > 0, "foundation is part of the shared model");
assert.ok(model.wallContact && model.groundShadow && model.wallContact.material.map === model.groundShadow.material.map, "contact meshes share one gradient");
const contactAt = (mesh, x, y) => new Raycaster(new Vector3(x, 1, -y), new Vector3(0, -1, 0)).intersectObject(mesh)[0];
const hasContact = (mesh, x, y) => !!contactAt(mesh, x, y);
assert.ok(hasContact(model.wallContact, 18, 1.5), "walls below windows retain floor contact");
assert.ok(!hasContact(model.wallContact, 18, -1.5), "floor contact stays inside rooms");
assert.ok(!hasContact(model.wallContact, 44, 28), "doorway stays clear");
assert.ok(!hasContact(model.wallContact, 74, 39), "cased passage stays clear");
assert.ok(contactAt(model.wallContact, 44, 23.9)?.uv.y < .2 && contactAt(model.wallContact, 44, 22.5)?.uv.y > .99, "contact tapers at a door jamb");
assert.ok(contactAt(model.wallContact, 10.1, 1.5)?.uv.y > .99, "contact stays continuous below a window");
assert.ok(hasContact(model.groundShadow, -8, 30) && !hasContact(model.groundShadow, -12, 30), "ground shading follows the apron with a limited spread");
const provisional = buildPlan(sampleFloorPlan, true);
assert.ok(!provisional.wallContact && !provisional.groundShadow && !provisional.floorShadow && !provisional.floorFinishes
  && !provisional.openingTrim.children.length, "provisional geometry has no finishes or decorative trim");
assert.ok(model.floorShadow?.receiveShadow && model.floorShadow.material.isShadowMaterial && !model.floorShadow.castShadow, "one floor layer receives directional shadows");
assert.ok(model.walls.children.every(wall => wall.castShadow) && model.labels.children.every(label => !label.castShadow));
const glass = model.details.children.filter(detail => detail.material?.userData?.vizColor === "window-glass");
assert.ok(glass.length && glass.every(detail => !detail.castShadow), "glazing does not cast shadows");
assert.ok(model.floorFinishes.children.length === 2 && model.floorFinishes.children.every(mesh => mesh.material.map.generateMipmaps), "sample tiles and planks each use one mipmapped batch");
disposeTree(provisional.root);
const arch = model.details.children.find(mesh => mesh.userData.arch);
assert.ok(arch, "cased opening has an arch");
model.root.updateMatrixWorld(true);
assert.equal(new Raycaster(new Vector3(65, 20, -38.5), new Vector3(1, 0, 0)).intersectObject(arch).length, 0, "arch center remains open");
assert.ok(new Raycaster(new Vector3(65, 20, -34.2), new Vector3(1, 0, 0)).intersectObject(arch).length, "arch shoulder contains wall");
applyVisualizationAppearance(model.root, "dark");
assert.equal(model.walls.children[0].material[0].color.getHexString(), "303030", "theme updates wall materials");
assert.deepEqual(model.foundation.children[0].material.map(material => material.userData.vizColor), ["foundation-top", "foundation-side"]);
assert.ok(model.foundation.children[0].material.every(material => material.color.getHexString() === "303030"), "theme updates both foundation materials");
const root = model.root, wallMeshes = [...model.walls.children], wallGeometries = wallMeshes.map(mesh => mesh.geometry);
const roomLabels = [...model.labels.children];
const nameLabels = roomLabels.filter(label => !label.userData.roomMeasurement);
const measurementLabels = roomLabels.filter(label => label.userData.roomMeasurement);
assert.equal(nameLabels.length, sampleFloorPlan.rooms.length);
assert.equal(model.roomVisuals.size, sampleFloorPlan.rooms.length, "provisional morph references cover each room");
assert.ok([...model.roomVisuals.values()].every(room => room.mesh.userData.vertexMap.length === room.mesh.geometry.getAttribute("position").count && room.mesh.userData.vertexMap.every(index => index >= 0)), "shape vertices map back to source polygon vertices");
assert.ok(nameLabels.every(label => label.isMesh && label.material.depthTest && !label.material.depthWrite && label.userData.roomLabel.name));
assert.ok(!measurementLabels.some(label => label.userData.roomLabel.id === "kitchen"), "irregular rooms do not claim rectangular dimensions");
assert.ok(model.root.children.some(object => object.isMesh && object.material.isMeshBasicMaterial), "floors use unlit colors shared across modes");
assert.deepEqual(nameLabels.map(label => label.userData.roomLabel.id), sampleFloorPlan.rooms.map(room => room.id));
assert.ok(wallMeshes.length > 0 && model.symbols.children.length > 0 && model.details.children.length > 0);
presentPlan(model, "2d", 28, true, true);
assert.ok(model.walls.scale.y > 0 && model.symbols.visible && !model.details.visible && model.dimensions.visible);
assert.ok(model.labels.visible && roomLabels.every(label => label.position.y > 0 && label.scale.x > 0));
presentPlan(model, "2d", 28, true, false);
assert.ok(model.labels.visible && !model.dimensions.visible, "overall dimensions must not control room labels");
model.root.updateMatrixWorld(true);
const firstLabel = roomLabels[0];
assert.ok(new Raycaster(new Vector3(firstLabel.position.x, 10, firstLabel.position.z), new Vector3(0, -1, 0)).intersectObject(firstLabel).length, "room label must face the 2D camera");
const wallRay = new Raycaster(new Vector3(45, 100, -10), new Vector3(0, -1, 0));
const wallHits = wallRay.intersectObjects(model.walls.children);
assert.ok(wallHits.length, "the interior wall must face the overhead camera");
assert.ok(wallHits[0].point.y > 0, "the interior wall must be in front of the floor surface");
assert.equal(wallHits[0].object.material[wallHits[0].face.materialIndex].userData.vizColor, "wall-plan-interior");
const [exteriorHit] = new Raycaster(new Vector3(5, 100, 0), new Vector3(0, -1, 0)).intersectObjects(model.walls.children);
const exteriorTop = exteriorHit.object.material[exteriorHit.face.materialIndex];
assert.equal(exteriorTop.userData.vizColor, "wall-plan-exterior");
assert.equal(model.apron.children[0].material.userData.vizColor, "apron-plan");
const labelTexture = firstLabel.material.map;
applyVisualizationAppearance(model.root, "dark");
assert.equal(exteriorTop.color.getHexString(), "303030", "dark canvas recolors the existing 2D wall top");
assert.equal(firstLabel.material.map, labelTexture, "theme retains the existing room text texture");
const symbolAt = (x,y) => new Raycaster(new Vector3(x, 10, -y), new Vector3(0, -1, 0)).intersectObjects(model.symbols.children)[0]?.object.material.userData.vizColor;
assert.equal(symbolAt(18, 0), "window-plan-glass");
assert.equal(symbolAt(18, .77), "window-plan-frame");
assert.equal(symbolAt(45, 28), "door-plan");
assert.equal(symbolAt(75, 39), undefined, "a cased passage has no 2D symbol");
const doorwayRay = new Raycaster(new Vector3(45, 100, -28), new Vector3(0, -1, 0));
assert.equal(doorwayRay.intersectObjects(model.walls.children).length, 0, "the doorway must remain open in plan view");
presentPlan(model, "3d", 28, true, true, .25);
assert.equal(model.walls.scale.y * model.constructionHeight, 7);
assert.equal(arch.material[0].clippingPlanes[0].constant, 7, "the arch is cut at the visible wall height");
assert.ok(model.symbols.visible && model.symbols.children[0].material.opacity > 0 && model.symbols.children[0].material.opacity < 1);
for (const detail of model.details.children.filter(mesh => mesh.visible && mesh.userData.verticalRange)) {
  const [bottom, top] = detail.userData.verticalRange;
  assert.ok(detail.position.y + (top - bottom) * detail.scale.y / 2 <= 7 + 1e-9);
}
presentPlan(model, "3d", 35, true, true);
assert.equal(model.wallTop.userData.vizColor, "wall-top", "3D restores its wall top material color");
assert.equal(exteriorTop.userData.vizColor, "wall-top");
assert.equal(model.apron.children[0].material.userData.vizColor, "apron");
assert.equal(model.walls.scale.y * model.constructionHeight, 35);
assert.ok(!model.symbols.visible && model.details.visible && model.dimensions.visible);
assert.deepEqual(model.labels.children, roomLabels);
assert.ok(roomLabels.every(label => label.position.y > 0 && label.scale.x > 0));
model.root.updateMatrixWorld(true);
assert.ok(new Raycaster(new Vector3(firstLabel.position.x, 50, firstLabel.position.z), new Vector3(0, -1, 0)).intersectObject(firstLabel).length, "room label must face the 3D camera");
const observer = new Vector3(-20, 12, firstLabel.position.z);
const sightline = new Raycaster(observer, firstLabel.position.clone().sub(observer).normalize());
const wallBeforeLabel = sightline.intersectObjects(model.walls.children)[0];
const seenLabel = sightline.intersectObject(firstLabel)[0];
assert.ok(wallBeforeLabel && seenLabel && wallBeforeLabel.distance < seenLabel.distance, "a wall must occlude a room label behind it");
const windowRay = new Raycaster(new Vector3(18, 15, 10), new Vector3(0, 0, -1));
assert.ok(windowRay.intersectObjects(model.details.children).some(hit => (Array.isArray(hit.object.material) ? hit.object.material[hit.face.materialIndex] : hit.object.material).transparent), "window glazing must remain in the opening");
const trimAt = (x, height) => new Raycaster(new Vector3(x,height,10),new Vector3(0,0,-1)).intersectObject(model.openingTrim)[0]?.object.material.userData.vizColor;
assert.equal(trimAt(18.5, 15), "window-frame", "a wide window has one central mullion");
assert.equal(trimAt(18, 15), undefined, "the pane beside the mullion remains open");
assert.equal(trimAt(18, 9.2), "window-sill", "sill sits below the pane");
assert.equal(new Raycaster(new Vector3(43,10,-28),new Vector3(1,0,0)).intersectObject(model.openingTrim).filter(hit => hit.distance < 4).length, 0, "doorway trim preserves the open width");
for (const lintel of model.details.children.filter(mesh => mesh.userData.lintelBottom !== undefined && !mesh.userData.arch)) {
  assert.equal(lintel.position.y + (model.constructionHeight - lintel.userData.lintelBottom) * lintel.scale.y / 2, 35);
}
for (const height of [5, 15, 22, 40]) {
  presentPlan(model, "3d", height, true, true);
  assert.equal(model.walls.scale.y * model.constructionHeight, height);
  for (const detail of model.details.children.filter(mesh => mesh.userData.verticalRange)) {
    const [bottom, top] = detail.userData.verticalRange;
    assert.equal(detail.visible, height > bottom);
    if (detail.visible) assert.ok(detail.position.y + (top-bottom)*detail.scale.y/2 <= height+1e-9);
  }
  assert.equal(arch.material[0].clippingPlanes[0].constant, height);
  for (const trim of model.openingTrim.children.filter(mesh => mesh.visible)) {
    const [bottom, top] = trim.userData.verticalRange;
    assert.ok(trim.position.y + (top-bottom)*trim.scale.y/2 <= height+1e-9, "trim follows the wall cut");
  }
  for (const cap of model.details.children.filter(mesh => mesh.userData.archCap && mesh.visible)) {
    assert.equal(cap.position.y, height, "arch cut caps follow the selected height");
    assert.ok(cap.scale.x > 0);
  }
  assert.ok(model.dimensions.visible && model.dimensions.children[0].children.slice(-2).every(label => label.isMesh && label.material.depthTest));
}
presentPlan(model, "2d", 22, true, true);
assert.equal(model.root, root);
assert.deepEqual(model.walls.children, wallMeshes);
assert.deepEqual(model.walls.children.map(mesh => mesh.geometry), wallGeometries);
disposeTree(root);
const preview = buildPlan({ ...sampleFloorPlan, walls: [] }, true);
presentPlan(preview, "2d", 28, true, true);
assert.equal(preview.outlines.position.y, 0);
assert.equal(preview.symbols.position.y, 0);
presentPlan(preview, "3d", 28, true, true);
assert.equal(preview.outlines.position.y, 0);
assert.equal(preview.symbols.position.y, 0);
assert.ok(preview.symbols.visible && preview.outlines.children.length > 0);
disposeTree(preview.root);
const concave = buildPlan({ ...sampleFloorPlan, walls: [], openings: [], rooms: [{ id:"l", name:"L", room_type:"living_room", boundary:[{x:0,y:0},{x:20,y:0},{x:20,y:10},{x:10,y:10},{x:10,y:20},{x:0,y:20}] }] });
concave.root.updateMatrixWorld(true);
const concaveLabel = concave.labels.children[0];
assert.ok(concaveLabel, "a concave room receives a label");
assert.equal(concaveLabel.userData.roomLabel.dimensions,"3.0 m²","irregular rooms show polygon area instead of bounding-box dimensions");
const labelWidth = concaveLabel.rotation.z ? concaveLabel.scale.y : concaveLabel.scale.x;
const labelHeight = concaveLabel.rotation.z ? concaveLabel.scale.x : concaveLabel.scale.y;
for (const x of [concaveLabel.position.x-labelWidth/2, concaveLabel.position.x+labelWidth/2]) for (const y of [-concaveLabel.position.z-labelHeight/2, -concaveLabel.position.z+labelHeight/2]) {
  assert.ok(x >= 1.2-1e-8 && y >= 1.2-1e-8 && x <= 18.8+1e-8 && y <= 18.8+1e-8 && (x <= 8.8+1e-8 || y <= 8.8+1e-8), "the complete label stays clear of the concave room boundary");
}
assert.ok(concave.apron.children.length, "concave building has a unified apron");
const apronHit = (x,y) => new Raycaster(new Vector3(x,5,-y),new Vector3(0,-1,0)).intersectObjects(concave.apron.children).length > 0;
assert.ok(apronHit(-3,5) && apronHit(15,13), "apron follows exterior and concave recess");
assert.ok(!apronHit(5,5) && !apronHit(19,19), "apron excludes building interior and distant notch");
assert.ok(new Raycaster(new Vector3(5, 5, -15), new Vector3(0,-1,0)).intersectObjects(concave.foundation.children).length, "foundation covers concave room");
assert.equal(new Raycaster(new Vector3(15, 5, -15), new Vector3(0,-1,0)).intersectObjects(concave.foundation.children).length, 0, "foundation leaves the notch empty");
disposeTree(concave.root);
const triangle = buildPlan({ ...sampleFloorPlan, walls: [], openings: [], rooms: [{ id:"t", name:"Triangular room", room_type:"living_room", boundary:[{x:0,y:0},{x:40,y:0},{x:20,y:40}] }] });
const triangleLabel = triangle.labels.children[0];
assert.ok(triangleLabel, "a sloped room receives a contained label");
const tw = triangleLabel.rotation.z ? triangleLabel.scale.y : triangleLabel.scale.x;
const th = triangleLabel.rotation.z ? triangleLabel.scale.x : triangleLabel.scale.y;
for (const x of [triangleLabel.position.x-tw/2, triangleLabel.position.x+tw/2]) for (const y of [-triangleLabel.position.z-th/2, -triangleLabel.position.z+th/2]) {
  assert.ok(y >= 0 && x >= y/2 && x <= 40-y/2, "label remains inside a sloped boundary");
}
disposeTree(triangle.root);
const special = buildPlan({
  ...sampleFloorPlan,
  rooms: [
    { id: "v", room_type: "veranda", name: "V", boundary: [{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}] },
    { id: "g", room_type: "garage", name: "G", boundary: [{x:10,y:0},{x:20,y:0},{x:20,y:10},{x:10,y:10}] },
  ],
  walls: [
    { id:"v-front", kind:"exterior", room_ids:["v"], start:{x:0,y:0}, end:{x:10,y:0} },
    { id:"g-front", kind:"exterior", room_ids:["g"], start:{x:10,y:0}, end:{x:20,y:0} },
    { id:"g-back", kind:"exterior", room_ids:["g"], start:{x:10,y:10}, end:{x:20,y:10} },
    { id:"shared", kind:"shared", room_ids:["v","g"], start:{x:10,y:0}, end:{x:10,y:10} },
  ], openings: [],
});
assert.equal(special.walls.children.length, 2, "remove veranda exterior and garage front while preserving shared and rear walls");
special.root.updateMatrixWorld(true);
assert.ok(special.apron.children.length, "adjacent rooms get an apron");
assert.equal(new Raycaster(new Vector3(10,5,-5),new Vector3(0,-1,0)).intersectObjects(special.apron.children).length,0,"no apron on shared room boundaries");
const dimensionLine = special.dimensions.children[0].children[0].geometry.getAttribute("position");
assert.equal(dimensionLine.getX(0), 0); assert.equal(dimensionLine.getX(1), 20);
const lengthLine = special.dimensions.children[0].children[1].geometry.getAttribute("position");
assert.equal(lengthLine.getZ(0), 0); assert.equal(lengthLine.getZ(1), -10);
special.root.updateMatrixWorld(true);
const junctionHits = new Raycaster(new Vector3(10, 50, -10), new Vector3(0,-1,0)).intersectObjects(special.walls.children);
assert.equal(new Set(junctionHits.map(hit => hit.object)).size, 1, "junction has one wall surface");
assert.ok(new Raycaster(new Vector3(9.6, 50, -10.4), new Vector3(0,-1,0)).intersectObjects(special.walls.children).length, "outside corner has no gap");
disposeTree(special.root);
const tee = buildPlan({ ...sampleFloorPlan, rooms: [], openings: [], walls: [
  { id:"left", kind:"exterior", room_ids:[], start:{x:0,y:0}, end:{x:10,y:0} },
  { id:"right", kind:"exterior", room_ids:[], start:{x:10,y:0}, end:{x:20,y:0} },
  { id:"stem", kind:"shared", room_ids:[], start:{x:10,y:0}, end:{x:10,y:10} },
] });
tee.root.updateMatrixWorld(true);
for (const x of [9.5, 9.8, 10, 10.2, 10.5]) for (const y of [-.4, 0, .4]) {
  const hits = new Raycaster(new Vector3(x, 50, -y), new Vector3(0,-1,0)).intersectObjects(tee.walls.children);
  assert.equal(new Set(hits.map(hit => hit.object)).size, 1, "collinear continuation fills the complete T-junction without overlap");
}
disposeTree(tee.root);
// Compare complete sampled footprints across input permutations and reversed endpoints.
for (const [name, walls] of Object.entries({
  cross: [{id:"a",kind:"exterior",start:{x:-10,y:0},end:{x:10,y:0}},{id:"b",kind:"shared",start:{x:0,y:-10},end:{x:0,y:10}}],
  elbow: [{id:"a",kind:"exterior",start:{x:-10,y:0},end:{x:0,y:0}},{id:"b",kind:"shared",start:{x:0,y:0},end:{x:0,y:10}}],
  close: [{id:"a",kind:"exterior",start:{x:-10,y:0},end:{x:10,y:0}},{id:"b",kind:"shared",start:{x:0,y:0},end:{x:0,y:10}},{id:"c",kind:"shared",start:{x:1.5,y:0},end:{x:1.5,y:10}}],
})) {
  let reference;
  for (const reverse of [false, true]) for (const reorder of [false, true]) {
    let list = walls.map(w => ({...w,room_ids:[],start:reverse ? w.end : w.start,end:reverse ? w.start : w.end}));
    if (reorder) list = list.reverse();
    const scene = buildPlan({...sampleFloorPlan,rooms:[],openings:[],walls:list}); scene.root.updateMatrixWorld(true);
    const footprint=[];
    for (let x=-2; x<=2; x+=.2) for (let y=-2; y<=2; y+=.2) {
      const hits = new Raycaster(new Vector3(x+.013,30,-y-.017),new Vector3(0,-1,0)).intersectObjects(scene.walls.children);
      const owners = new Set(hits.map(hit=>hit.object));
      assert.ok(owners.size<=1, `${name} junction overlaps at ${x},${y}`);
      footprint.push(owners.size);
    }
    if (reference) assert.deepEqual(footprint,reference,`${name} footprint must not depend on ordering`); else reference=footprint;
    disposeTree(scene.root);
  }
}
// Opening solids and ordinary wall solids must share junction ownership.
{
  const scene = buildPlan({...sampleFloorPlan, rooms:[], walls:[
    {id:"primary",kind:"exterior",room_ids:[],start:{x:0,y:-10},end:{x:0,y:10}},
    {id:"secondary",kind:"shared",room_ids:[],start:{x:-10,y:0},end:{x:10,y:0}},
  ],openings:[{id:"window",opening_type:"window",purpose:"window",start:{x:-3,y:0},end:{x:3,y:0},connected_room_ids:[]}]});
  presentPlan(scene,"3d",40,true,true); scene.root.updateMatrixWorld(true);
  for (const height of [4,30]) {
    const point = new Vector3(.1,height,-.1);
    const owners = [...scene.walls.children,...scene.details.children].filter(mesh => mesh.visible && new Box3().setFromObject(mesh).containsPoint(point));
    assert.ok(owners.length <= 1,"opening wall solids do not overlap a crossing wall");
  }
  disposeTree(scene.root);
}
// An arch remains one opening while its wall material yields to a crossing wall.
{
  const scene = buildPlan({...sampleFloorPlan,rooms:[],walls:[
    {id:"primary",kind:"exterior",room_ids:[],start:{x:0,y:-10},end:{x:0,y:10}},
    {id:"secondary",kind:"shared",room_ids:[],start:{x:-10,y:0},end:{x:10,y:0}},
  ],openings:[{id:"arch",opening_type:"door",purpose:"cased_opening",start:{x:-3,y:0},end:{x:3,y:0},connected_room_ids:[]}]});
  presentPlan(scene,"3d",40,true,true); scene.root.updateMatrixWorld(true);
  assert.equal(scene.details.children.filter(mesh=>mesh.userData.arch).length,1);
  const hits = new Raycaster(new Vector3(.1,50,-.1),new Vector3(0,-1,0)).intersectObjects([...scene.walls.children,...scene.details.children]);
  assert.equal(new Set(hits.map(hit=>hit.object)).size,1,"arch lintel does not overlap crossing wall");
  disposeTree(scene.root);
}
// A segmented wall renders fragments of the same full-width arch curve.
for (const reverse of [false,true]) {
  const walls = [[0,10],[10,20]].map(([a,b],i) => ({id:`w${i}`,kind:"shared",room_ids:[],start:{x:reverse?b:a,y:0},end:{x:reverse?a:b,y:0}}));
  const scene=buildPlan({...sampleFloorPlan,rooms:[],walls,openings:[{id:"arch",opening_type:"door",purpose:"cased_opening",start:{x:6,y:0},end:{x:14,y:0},connected_room_ids:[]}]});
  presentPlan(scene,"3d",40,true,true); scene.root.updateMatrixWorld(true);
  const hit=(x,height)=>new Raycaster(new Vector3(x,height,3),new Vector3(0,0,-1)).intersectObjects(scene.details.children).some(h=>h.object.userData.arch);
  assert.ok(hit(6.5,20.5),"outer shoulder uses the full opening radius");
  assert.ok(!hit(9,20.5) && !hit(11,20.5),"arch stays open across the segment boundary");
  disposeTree(scene.root);
}
// Fragmented windows do not gain a false jamb at the wall segment boundary.
{
  const walls=[[0,10],[10,20]].map(([a,b],i)=>({id:`w${i}`,kind:"shared",room_ids:[],start:{x:a,y:0},end:{x:b,y:0}}));
  const scene=buildPlan({...sampleFloorPlan,rooms:[],walls,openings:[{id:"window",opening_type:"window",purpose:"window",start:{x:6,y:0},end:{x:14,y:0},connected_room_ids:[]}]});
  assert.equal(scene.symbols.children.filter(mesh => mesh.material.userData.vizColor === "window-plan-frame").length, 6,
    "only the two real window endpoints have jamb strokes");
  assert.equal(scene.symbols.children.filter(mesh => mesh.material.userData.vizColor === "window-plan-glass").length, 2);
  disposeTree(scene.root);
}
// Overlapping compatible windows render their union once.
{
  const walls=[{id:"w",kind:"shared",room_ids:[],start:{x:0,y:0},end:{x:20,y:0}}];
  const openings=[[4,12],[8,16]].map(([a,b],i)=>({id:`o${i}`,opening_type:"window",purpose:i ? "ventilation" : "window",start:{x:a,y:0},end:{x:b,y:0},connected_room_ids:[]}));
  const scene=buildPlan({...sampleFloorPlan,rooms:[],walls,openings});
  assert.ok(scene.symbols.children.filter(mesh => mesh.material.userData.vizColor === "window-plan-frame").length <= 8,
    "overlapping windows do not duplicate endpoint symbols");
  assert.ok(scene.details.children.filter(mesh=>mesh.material?.userData?.vizColor==="window-glass").length <= 3,"overlapping windows form one non-overlapping pane union");
  disposeTree(scene.root);
}
// Passage openings take precedence over overlapping glazing regardless of input order.
for (const reverse of [false,true]) {
  const wall={id:"w",kind:"shared",room_ids:[],start:{x:0,y:0},end:{x:20,y:0}};
  const openings=[
    {id:"window",opening_type:"window",purpose:"window",start:{x:4,y:0},end:{x:14,y:0},connected_room_ids:[]},
    {id:"door",opening_type:"door",purpose:"door",start:{x:10,y:0},end:{x:18,y:0},connected_room_ids:[]},
  ]; if (reverse) openings.reverse();
  const scene=buildPlan({...sampleFloorPlan,rooms:[],walls:[wall],openings}); scene.root.updateMatrixWorld(true);
  const paneAt=x=>new Raycaster(new Vector3(x,15,2),new Vector3(0,0,-1)).intersectObjects(scene.details.children).some(hit=>hit.object.material.userData.vizColor==="window-glass");
  assert.ok(paneAt(7),"window portion outside the doorway remains glazed");
  assert.ok(!paneAt(12),"doorway wins the conflicting window span");
  assert.ok(!paneAt(16),"door remains clear outside the window span");
  disposeTree(scene.root);
}
// Physical side material must remain stable when endpoints are reversed.
for (const reverse of [false, true]) for (const kind of ["outside", "garage", "veranda"]) {
  const rooms = [{id:"inside", name:"Inside", room_type:"living_room", boundary:[{x:0,y:0},{x:20,y:0},{x:20,y:10},{x:0,y:10}]}];
  if (kind !== "outside") rooms.push({id:"other", name:"Other", room_type:kind, boundary:[{x:0,y:10},{x:20,y:10},{x:20,y:20},{x:0,y:20}]});
  const ends = [{x:0,y:10},{x:20,y:10}]; if (reverse) ends.reverse();
  const scene = buildPlan({...sampleFloorPlan, rooms, openings:[], walls:[{id:"wall", kind:kind === "outside" ? "exterior" : "shared", room_ids:rooms.map(room => room.id), start:ends[0], end:ends[1]}]});
  scene.root.updateMatrixWorld(true);
  const face = (y, direction) => {
    const hit = new Raycaster(new Vector3(10,10,-y),new Vector3(0,0,direction)).intersectObjects(scene.walls.children)[0];
    return hit.object.material[hit.face.materialIndex].userData.vizColor;
  };
  assert.equal(face(5,-1), "wall-interior", `inside face ${kind} reversed=${reverse}`);
  assert.equal(face(15,1), kind === "garage" ? "wall-interior" : "wall-exterior", `opposite face ${kind} reversed=${reverse}`);
  disposeTree(scene.root);
}
// Local face orientation also holds for vertical walls and reversed endpoints.
for (const reverse of [false,true]) {
  const rooms=[{id:"r",name:"Room",room_type:"living_room",boundary:[{x:0,y:0},{x:10,y:0},{x:10,y:20},{x:0,y:20}]}];
  const ends=[{x:10,y:0},{x:10,y:20}]; if (reverse) ends.reverse();
  const scene=buildPlan({...sampleFloorPlan,rooms,openings:[],walls:[{id:"w",kind:"exterior",room_ids:["r"],start:ends[0],end:ends[1]}]}); scene.root.updateMatrixWorld(true);
  const materialAt=(x,direction) => { const hit=new Raycaster(new Vector3(x,10,-10),new Vector3(direction,0,0)).intersectObjects(scene.walls.children)[0]; return hit.object.material[hit.face.materialIndex].userData.vizColor; };
  assert.equal(materialAt(5,1),"wall-interior"); assert.equal(materialAt(15,-1),"wall-exterior"); disposeTree(scene.root);
}
// One authoritative wall can border a veranda and a garage at different positions.
for (const reverse of [false,true]) for (const purpose of ["window","cased_opening"]) {
  const rooms = [
    {id:"inside",name:"Inside",room_type:"living_room",boundary:[{x:0,y:0},{x:20,y:0},{x:20,y:10},{x:0,y:10}]},
    {id:"veranda",name:"Veranda",room_type:"veranda",boundary:[{x:0,y:10},{x:10,y:10},{x:10,y:20},{x:0,y:20}]},
    {id:"garage",name:"Garage",room_type:"garage",boundary:[{x:10,y:10},{x:20,y:10},{x:20,y:20},{x:10,y:20}]},
  ];
  const ends = [{x:0,y:10},{x:20,y:10}]; if (reverse) ends.reverse();
  const opening = {id:"o",opening_type:purpose === "window" ? "window" : "door",purpose,start:{x:2,y:10},end:{x:18,y:10},connected_room_ids:["inside"]};
  const scene = buildPlan({...sampleFloorPlan,rooms,walls:[{id:"wall",kind:"shared",room_ids:rooms.map(room=>room.id),start:ends[0],end:ends[1]}],openings:[opening]});
  presentPlan(scene,"3d",40,true,true); scene.root.updateMatrixWorld(true);
  const token = (x,y,height) => {
    const hit = new Raycaster(new Vector3(x,height,-y),new Vector3(0,0,y<10 ? -1 : 1)).intersectObjects([...scene.walls.children,...scene.details.children])[0];
    assert.ok(hit, `wall face at ${x},${y},${height}`);
    return (Array.isArray(hit.object.material) ? hit.object.material[hit.face.materialIndex] : hit.object.material).userData.vizColor;
  };
  for (const x of [5,15]) {
    assert.equal(token(x,5,30),"wall-interior","opening wall faces inside");
    assert.equal(token(x,15,30),x===5 ? "wall-exterior" : "wall-interior","opening wall follows adjacent region");
  }
  assert.equal(token(1,15,30),"wall-exterior"); assert.equal(token(19,15,30),"wall-interior");
  disposeTree(scene.root);
}
// All openings in both supplied plans associate to one authoritative wall.
for (const id of ["4f54d50e-50b4-49d4-be1e-570b5fcefcb9","ec725bac-cee0-474d-a939-cfeb5ff9a22e"]) {
  const plan = JSON.parse(await readFile(`dev/fixtures/floor-plans/floor-plan-${id}.json`,"utf8")).result.floor_plan;
  for (const opening of plan.openings) assert.equal(plan.walls.filter(wall => openingsOnWall(wall,[opening]).length).length,1,`${opening.id} has exactly one supporting wall`);
}
// Endpoint openings retain their full projected interval; excluded walls emit no details.
{
  const opening={id:"o",opening_type:"window",purpose:"window",start:{x:0,y:0},end:{x:4,y:0},connected_room_ids:["v"]};
  const wall={id:"w",kind:"exterior",room_ids:["v"],start:{x:0,y:0},end:{x:10,y:0}};
  assert.deepEqual(openingsOnWall(wall,[opening]).map(({start,end})=>[start,end]),[[0,4]]);
  const scene=buildPlan({...sampleFloorPlan,rooms:[{id:"v",name:"Veranda",room_type:"veranda",boundary:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}]}],walls:[wall],openings:[opening]});
  assert.equal(scene.walls.children.length,0); assert.equal(scene.details.children.length,0); assert.equal(scene.symbols.children.length,0); disposeTree(scene.root);
}
const saved = JSON.parse(await readFile("dev/fixtures/floor-plans/floor-plan-ec725bac-cee0-474d-a939-cfeb5ff9a22e.json", "utf8")).result.floor_plan;
const savedModel = buildPlan(saved);
presentPlan(savedModel, "3d", 28, true, true);
savedModel.root.updateMatrixWorld(true);
const wallAt = (x,y) => new Raycaster(new Vector3(x,50,-y),new Vector3(0,-1,0)).intersectObjects(savedModel.walls.children);
assert.ok(wallAt(55.5,117.5).length, "collinear thickness transition keeps its perpendicular junction filled");
assert.ok(wallAt(81.5,117.5).length, "stepped exterior corner stays connected");
const wallFaceAt = (x,y) => {
  const [hit] = new Raycaster(new Vector3(x,10,-y+2),new Vector3(0,0,-1)).intersectObjects(savedModel.walls.children);
  return hit?.object.material[hit.face.materialIndex].userData.vizColor;
};
assert.equal(wallFaceAt(70,66), "wall-interior", "garage-to-kitchen wall remains interior");
assert.equal(wallFaceAt(20,22), "wall-exterior", "living-to-veranda wall is presented as exposed exterior");
disposeTree(savedModel.root);
console.log("Shared plan presentation checks passed.");
