import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({entryPoints:["src/visualization/ventilation-airflow.ts"],bundle:true,platform:"node",format:"esm",write:false});
const {prepareAirflowStreams,VentilationAirflowOverlay} = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const rect = (a,b) => ({points:[{x:a,y:0},{x:b,y:0},{x:b,y:10},{x:a,y:10}]});
const nodes = [{id:"left",kind:"room",geometry:rect(0,10)},{id:"right",kind:"room",geometry:rect(10,20)},{id:"exterior:west",kind:"exterior",geometry:null}];
const opening = (id,x,type) => ({id,opening_type:type,purpose:"room_connection",start:{x,y:4},end:{x,y:6},connected_room_ids:[]});
const door = opening("door",10,"door"), window = opening("window",0,"window");
const connections = [
 {id:"door-connection",start_node_id:"left",end_node_id:"right",opening_id:"door",geometry:[door.start,door.end],category:"internal_door",is_virtual:false},
 {id:"window-connection",start_node_id:"left",end_node_id:"exterior:west",opening_id:"window",geometry:[window.start,window.end],category:"general_window",is_virtual:false}];
const flow = (connection_id,source_node_id,target_node_id,opening_id,airflow_m3_s) => ({connection_id,source_node_id,target_node_id,opening_id,airflow_m3_s});
const directions = [{wind_direction:"front",physical_metrics:{airflows:[flow("door-connection","right","left","door",.3),flow("window-connection","exterior:west","left","window",.1)]}},{wind_direction:"back",physical_metrics:{airflows:[flow("door-connection","left","right","door",.6)]}}];
const visualization = {analysis:{nodes,connections,directions}}, plan = {project_units_per_meter:10,openings:[door,window]};
const streams = prepareAirflowStreams(visualization,"front",plan);
assert.equal(streams.length,2); assert.equal(streams[0].category,"internal");
assert.equal(streams[0].normal.x,-1,"direction follows physical source and target");
assert.equal(streams[1].normal.x,1); assert.equal(streams[1].category,"inflow");
assert.equal(streams[1].sill,9); assert.equal(streams[1].head,21);
const weakFront = {...visualization,analysis:{...visualization.analysis,directions:[
  {...directions[0],physical_metrics:{airflows:[flow("door-connection","right","left","door",.01)]}},
  directions[1],
]}};
assert.equal(prepareAirflowStreams(weakFront,"front",plan).length,1,"a stronger scenario must not hide the selected direction's valid airflow");
assert.equal(streams[0].lanes.length,1,"ordinary openings use a single lateral lane");
const duplicated = {...visualization,analysis:{...visualization.analysis,directions:[{...directions[0],physical_metrics:{airflows:[...directions[0].physical_metrics.airflows,flow("door-connection","right","left","door",.3),flow("window-connection","exterior:west","left","window",.001)]}}]}};
assert.equal(prepareAirflowStreams(duplicated,"front",plan).length,2,"duplicate connections and insignificant flows do not add visual streams");
assert.equal(prepareAirflowStreams(visualization,null,plan).length,0);
assert.equal(prepareAirflowStreams(visualization,"unknown",plan).length,0);
const failed = {...visualization,analysis:{...visualization.analysis,directions:[{...directions[0],status:"failed"}]}};
assert.equal(prepareAirflowStreams(failed,"front",plan).length,0,"failed directional results never animate stale physical flows");
assert.equal(prepareAirflowStreams(visualization,"front",{...plan,openings:[]}).length,0);
const other = prepareAirflowStreams(visualization,"back",plan);
assert.equal(other[0].normal.x,1); assert.ok(other[0].magnitude > streams[0].magnitude);
globalThis.document={documentElement:{}}; globalThis.getComputedStyle=()=>({getPropertyValue:()=>"#55aabb"});
const overlay = new VentilationAirflowOverlay(); overlay.setData(visualization,"front",plan,"light");
assert.equal(overlay.hasStreams,true); const mesh=overlay.group.children[0], geometry=mesh.geometry;
assert.equal(mesh.scale.x,1,"outlines never scale the distributed mesh");
const core=overlay.group.children[1];
assert.equal(mesh.geometry.getAttribute("position").getX(0),core.geometry.getAttribute("position").getX(0),"glyph outline preserves connection position");
assert.equal(mesh.geometry.getAttribute("motion").getX(0),core.geometry.getAttribute("motion").getX(0),"glyph outline preserves animation phase");
assert.notEqual(mesh.geometry.getAttribute("glyph").getX(0),core.geometry.getAttribute("glyph").getX(0),"glyph outline expands the local arrow shape");
overlay.setData(visualization,"front",plan,"light"); assert.equal(overlay.group.children[0].geometry,geometry);
overlay.update(10,1,5,true); assert.equal(mesh.material.uniforms.time.value,0); assert.equal(mesh.material.uniforms.wallHeight.value,5);
overlay.setData(visualization,null,plan,"light"); assert.equal(overlay.hasStreams,false);
overlay.dispose(); assert.equal(overlay.group.children.length,0);
console.log("ventilation flow direction, opening placement, and lifecycle checks passed");
