import type { AnalyticalVisualization } from "./analytics-types";
import type { FloorPlan, Point, Room, Wall, Opening } from "../visualization/floor-plan";
import type { SpatialResult } from "../land/api";
import type { LandDocument } from "../land/geometry";
import type { GenerationRequest } from "./requirements";

export type JobState = "queued"|"running"|"succeeded"|"unsuccessful"|"failed"|"cancelled";
export type Termination = "target_reached"|"acceptable_fallback"|"budget_exhausted"|"error"|"cancelled"|"shutdown";
export interface Job { id:string; state:JobState; termination:Termination|null; submitted_at:number; started_at:number|null; finished_at:number|null; progress:string|null }
export interface GeometryPayload { kind:"geometry"; selected:boolean; boundary:Point[]; rooms:Room[]; openings:Opening[]; placement:SpatialResult["placement"]|null; project_units_per_meter:10 }
export interface ProgressPayload { kind:"progress"; state:JobState; progress_kind:string|null }
export interface AssessmentPayload { kind:"assessment"; progress_kind:string; score:number|null }
export interface TerminalPayload { kind:"terminal"; state:JobState; termination:Termination; result_available:boolean; result_url:string|null }
export interface StreamEvent { job_id:string; type:"progress"|"geometry"|"assessment"|"terminal"; run:number|null; stage:string; iteration:number|null; outcome:string|null; elapsed_seconds:number; message:string|null; payload:ProgressPayload|GeometryPayload|AssessmentPayload|TerminalPayload }
export interface FinalRoom extends Room { parent_room_id:string|null; width:number; length:number; area:number; area_square_metres:number; edge_lengths:number[] }
export interface FinalWall extends Wall { length:number; exterior_side:string|null }
export interface FinalFloorPlan extends FloorPlan { rooms:FinalRoom[]; walls:FinalWall[]; width:number; length:number; placement:SpatialResult["placement"]|null }
export interface Metric { name:string; value:number|null; unit:string|null }
export interface Finding { code:string; message:string; severity:string; subject_ids:string[]; metrics:Metric[] }
export interface Evaluation { key:string; group:string; status:string; score:number|null; contribution:number; findings:Finding[]; metrics:Metric[]; visualization:AnalyticalVisualization|null }
export interface GenerationResult { job_id:string; termination:Termination; quality:"accepted"; passed_critical:true; duration_seconds:number; score:number; warnings:string[]; floor_plan:FinalFloorPlan; evaluations:Evaluation[] }
export interface SubmittedSnapshot { request:GenerationRequest; context?:{doc:LandDocument;result:SpatialResult} }

const obj=(v:unknown):v is Record<string,unknown>=>typeof v==="object" && v!==null && !Array.isArray(v);
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const text=(v:unknown):v is string=>typeof v==="string";
const nullableText=(v:unknown)=>v===null||text(v);
const point=(v:unknown):v is Point=>obj(v)&&finite(v.x)&&finite(v.y);
const polygon=(v:unknown):v is Point[]=>Array.isArray(v)&&v.length>=3&&v.every(point);
const list=(v:unknown,check:(item:unknown)=>boolean)=>Array.isArray(v)&&v.every(check);
const placement=(v:unknown)=>{
  if(v===null)return true;
  if(!obj(v)||!point(v.origin)||!Array.isArray(v.x_axis)||v.x_axis.length!==2||!v.x_axis.every(finite)||!Array.isArray(v.y_axis)||v.y_axis.length!==2||!v.y_axis.every(finite))return false;
  const [a,b]=v.x_axis, [c,d]=v.y_axis;
  return Math.abs(Math.hypot(a,b)-1)<=1e-7 && Math.abs(Math.hypot(c,d)-1)<=1e-7 && Math.abs(a*c+b*d)<=1e-7 && a*d-b*c>0;
};
const room=(v:unknown)=>obj(v)&&text(v.id)&&text(v.room_type)&&text(v.name)&&polygon(v.boundary);
const wall=(v:unknown)=>obj(v)&&text(v.id)&&text(v.kind)&&point(v.start)&&point(v.end)&&list(v.room_ids,text);
const opening=(v:unknown)=>obj(v)&&text(v.id)&&text(v.opening_type)&&text(v.purpose)&&point(v.start)&&point(v.end)&&list(v.connected_room_ids,text);
const states:JobState[]=["queued","running","succeeded","unsuccessful","failed","cancelled"];
const terms:Termination[]=["target_reached","acceptable_fallback","budget_exhausted","error","cancelled","shutdown"];
export const isTerminal=(state:JobState)=>state!=="queued"&&state!=="running";
export function parseJob(v:unknown):Job {
  if(!obj(v)||!text(v.id)||!states.includes(v.state as JobState)||(v.termination!==null&&!terms.includes(v.termination as Termination))||!finite(v.submitted_at)||(v.started_at!==null&&!finite(v.started_at))||(v.finished_at!==null&&!finite(v.finished_at))||!nullableText(v.progress)) throw new Error("The server returned an invalid job status.");
  return v as unknown as Job;
}
export function parseEvent(v:unknown,jobId:string):StreamEvent|null {
  if(!obj(v)||v.job_id!==jobId||!text(v.type)||!obj(v.payload)||v.payload.kind!==v.type||!text(v.stage)||!finite(v.elapsed_seconds)||v.elapsed_seconds<0||(v.run!==null&&!Number.isInteger(v.run))||(v.iteration!==null&&!Number.isInteger(v.iteration))||!nullableText(v.outcome)||!nullableText(v.message)) return null;
  const p=v.payload;
  if(v.type==="progress" && (!states.includes(p.state as JobState)||!nullableText(p.progress_kind))) return null;
  if(v.type==="geometry" && (p.project_units_per_meter!==10||typeof p.selected!=="boolean"||!polygon(p.boundary)||!list(p.rooms,room)||!list(p.openings,opening)||!placement(p.placement))) return null;
  if(v.type==="assessment" && (!text(p.progress_kind)||(p.score!==null&&!finite(p.score)))) return null;
  if(v.type==="terminal" && (!states.includes(p.state as JobState)||!isTerminal(p.state as JobState)||!terms.includes(p.termination as Termination)||typeof p.result_available!=="boolean"||!nullableText(p.result_url))) return null;
  if(!["progress","geometry","assessment","terminal"].includes(v.type)) return null;
  return v as unknown as StreamEvent;
}
export function parseResult(v:unknown,jobId:string):GenerationResult {
  if(!obj(v)||v.job_id!==jobId||!terms.includes(v.termination as Termination)||v.quality!=="accepted"||v.passed_critical!==true||!finite(v.duration_seconds)||!finite(v.score)||!list(v.warnings,text)||(v.evaluations!==undefined&&!Array.isArray(v.evaluations))||!obj(v.floor_plan)) throw new Error("The server returned an invalid generation result.");
  const p=v.floor_plan;
  const finalRoom=(v:unknown)=>room(v)&&obj(v)&&nullableText(v.parent_room_id)&&finite(v.width)&&finite(v.length)&&finite(v.area)&&finite(v.area_square_metres)&&list(v.edge_lengths,finite);
  const finalWall=(v:unknown)=>wall(v)&&obj(v)&&finite(v.length)&&nullableText(v.exterior_side);
  const metric=(v:unknown)=>obj(v)&&text(v.name)&&(v.value===null||finite(v.value))&&nullableText(v.unit);
  const finding=(v:unknown)=>obj(v)&&text(v.code)&&text(v.message)&&text(v.severity)&&list(v.subject_ids,text)&&list(v.metrics,metric);
  const evaluation=(value:unknown)=>obj(value)&&text(value.key)&&text(value.group)&&text(value.status)&&(value.score===null||finite(value.score))&&finite(value.contribution)&&list(value.findings,finding)&&list(value.metrics,metric)&&(value.visualization===undefined||value.visualization===null||(obj(value.visualization) && ["traffic","privacy","ventilation"].includes(value.visualization.type as string)));
  const evaluations=(v.evaluations??[]) as unknown[];
  if(p.project_units_per_meter!==10||!polygon(p.boundary)||!list(p.rooms,finalRoom)||!list(p.walls,finalWall)||!list(p.openings,opening)||!finite(p.width)||p.width<=0||!finite(p.length)||p.length<=0||!placement(p.placement)||!list(evaluations,evaluation)) throw new Error("The server returned invalid floor-plan geometry or evaluation data.");
  return {...v,evaluations:evaluations.map(item=>{const value=item as Record<string,unknown>;return {...value,visualization:value.visualization??null};})} as unknown as GenerationResult;
}
export function previewPlan(payload:GeometryPayload):FloorPlan { return {boundary:payload.boundary,rooms:payload.rooms,walls:[] as Wall[],openings:payload.openings,project_units_per_meter:10}; }
