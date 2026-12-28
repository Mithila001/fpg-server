import assert from "node:assert/strict";
import { GenerationController } from "../src/generation/use-generation";

const values=new Map();
globalThis.sessionStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
let source;
function captureSource(value) {source=value;}
class FakeEventSource {
  listeners=new Map(); onopen=null; onerror=null; closed=false;
  constructor() {captureSource(this);}
  addEventListener(type,callback) {this.listeners.set(type,callback);}
  fire(type,value) {this.listeners.get(type)?.({data:JSON.stringify(value)});}
  close() {this.closed=true;}
}
globalThis.EventSource=FakeEventSource;
const job=(state,termination=null)=>({id:"job-a",state,termination,submitted_at:1,started_at:2,finished_at:state==="succeeded"?3:null,progress:null});
const points=[{x:0,y:0},{x:40,y:0},{x:40,y:40},{x:0,y:40}];
const room={id:"room-1",room_type:"bedroom",name:"Selected",boundary:points,parent_room_id:null,width:40,length:40,area:1600,area_square_metres:16,edge_lengths:[40,40,40,40]};
const result={job_id:"job-a",termination:"acceptable_fallback",quality:"accepted",passed_critical:true,duration_seconds:3,score:81,warnings:[],floor_plan:{boundary:points,rooms:[room],walls:[],openings:[],width:40,length:40,placement:null,project_units_per_meter:10},evaluations:[]};
let status="running",results=0,statusChecks=0;
globalThis.fetch=async (url)=>{
  if(url.endsWith("/generation/jobs")) return Response.json(job("running"),{status:202});
  if(url.endsWith("/cancel")) {status="succeeded";return Response.json({code:"job_terminal",message:"Job ended"},{status:409});}
  if(url.endsWith("/result")) {results++;return results===1?Response.json({code:"retry",message:"Temporary error"},{status:503}):Response.json(result);}
  statusChecks++;return Response.json(job(status,status==="succeeded"?"acceptable_fallback":null));
};
const states=[];const controller=new GenerationController(state=>states.push(state),()=>{});
const request={floor_limits:{max_width:40,max_length:40},aspect_ratio:"1:1",rooms:[{room_type:"bedroom",id:"room-1",name:"Bedroom"}],budget_seconds:60};
await controller.start({request});assert.equal(controller.state.phase,"running");assert.ok(source);
source.onopen();const event={job_id:"job-a",type:"geometry",run:1,stage:"initial_geometry",iteration:null,outcome:null,elapsed_seconds:1,message:null,payload:{kind:"geometry",selected:false,boundary:points,rooms:[{...room,name:"Preview"}],openings:[],placement:null,project_units_per_meter:10}};
source.fire("geometry",event);assert.equal(controller.state.preview.rooms[0].name,"Preview");
await new Promise(resolve=>setTimeout(resolve,140));assert.ok(controller.state.elapsed>1,"execution time advances without another server event, after preview geometry arrives");
source.onerror();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(controller.state.connection,"disconnected");assert.equal(controller.state.phase,"running");assert.ok(statusChecks);
await controller.cancel();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(controller.state.phase,"result_error");assert.equal(results,1);assert.equal(source.closed,true);
source.fire("terminal",{...event,type:"terminal",payload:{kind:"terminal",state:"succeeded",termination:"acceptable_fallback",result_available:true,result_url:"/generation/jobs/job-a/result"}});assert.equal(results,1);
await controller.fetchResult();assert.equal(controller.state.phase,"completed");assert.equal(controller.state.elapsed,result.duration_seconds,"the final timer reconciles to authoritative result duration");assert.equal(controller.state.result.floor_plan.rooms[0].name,"Selected");assert.equal(controller.state.preview.rooms[0].name,"Preview");
controller.reset();source.fire("geometry",event);assert.equal(controller.state.preview,null);controller.dispose();
assert.ok(states.some(state=>state.phase==="cancelling"));
console.log("Generation lifecycle simulation passed.");
