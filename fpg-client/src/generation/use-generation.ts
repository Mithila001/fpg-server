import { useEffect, useRef, useState } from "react";
import { ApiError, apiBase } from "../land/api";
import { cancelJob, eventsUrl, getJob, getResult, submitJob } from "./job-api";
import { isTerminal, parseEvent, type Job, type SubmittedSnapshot, type Termination } from "./job-types";
import { applyEvent, applyStatus, initialGeneration, terminalPhase, type GenerationState } from "./job-state";

const storageKey="fpg.active-generation.v1";
const message=(error:unknown)=>error instanceof Error?error.message:"An unexpected error occurred.";
function validSaved(value:unknown):value is {id:string;snapshot:SubmittedSnapshot;server:string} {
  if(!value || typeof value!=="object") return false;
  const v=value as {id?:unknown;snapshot?:SubmittedSnapshot;server?:unknown};
  const s=v.snapshot, limits=s?.request?.floor_limits;
  if(typeof v.id!=="string" || !v.id || v.id.length>200 || v.server!==apiBase || !limits || !Number.isFinite(limits.max_width) || limits.max_width<=0 || !Number.isFinite(limits.max_length) || limits.max_length<=0 || !Array.isArray(s?.request.rooms) || !s.request.rooms.length || s.request.rooms.length>30 || !s.request.rooms.every(room=>room && typeof room.room_type==="string" && typeof room.id==="string" && typeof room.name==="string" && (room.requested_size===undefined || typeof room.requested_size==="string")) || !(typeof s.request.aspect_ratio==="string" || Number.isFinite(s.request.aspect_ratio)) || !Number.isFinite(s.request.budget_seconds) || s.request.budget_seconds<=0) return false;
  if(s.context) {
    const points=(data:unknown)=>Array.isArray(data)&&data.length>=3&&data.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));
    const p=s.context.result?.placement;
    if(!points(s.context.doc?.boundary)||!Array.isArray(s.context.doc?.roads)||!s.context.doc.roads.every(road=>road && Number.isInteger(road.boundary_edge_index) && typeof road.role==="string" && typeof road.road_type==="string")||!Number.isFinite(s.context.result?.floor_width)||!Number.isFinite(s.context.result?.floor_length)||!points(s.context.result?.buildable_boundary)||!points(s.context.result?.usable_boundary)||!p||!Number.isFinite(p.origin?.x)||!Number.isFinite(p.origin?.y)||!Array.isArray(p.x_axis)||p.x_axis.length!==2||!p.x_axis.every(Number.isFinite)||!Array.isArray(p.y_axis)||p.y_axis.length!==2||!p.y_axis.every(Number.isFinite)) return false;
  }
  if(s.context && JSON.stringify(s.request.placement)!==JSON.stringify(s.context.result.placement)) return false;
  if(!s.context && s.request.placement) return false;
  return true;
}
export class GenerationController {
  state:GenerationState=initialGeneration;
  private stream:EventSource|null=null;
  private abort=new AbortController();
  private sequence=0;
  private terminal=false;
  private reconciling=false;
  private fetching=false;
  private cancelBusy=false;
  private disposed=false;
  private clockBase:number|null=null;
  private clockAt:number|null=null;
  private clockCorrection=0;
  private lastServerElapsed=-1;
  private clockStarted=false;
  private clockTimer:ReturnType<typeof setInterval>|null=null;
  private emit:(state:GenerationState)=>void;
  private onRestore:(snapshot:SubmittedSnapshot)=>void;
  constructor(emit:(state:GenerationState)=>void, onRestore:(snapshot:SubmittedSnapshot)=>void) {this.emit=emit;this.onRestore=onRestore;}
  private set(patch:Partial<GenerationState>) { if(this.disposed)return; this.state={...this.state,...patch}; this.emit(this.state); }
  private clockValue(now=performance.now()) {
    if(this.clockBase===null||this.clockAt===null)return this.state.displayElapsed;
    const elapsed=Math.max(0,(now-this.clockAt)/1000),adjustment=Math.max(-elapsed*.25,Math.min(elapsed*.25,this.clockCorrection));
    this.clockCorrection-=adjustment;this.clockBase+=elapsed+adjustment;this.clockAt=now;
    return this.clockBase;
  }
  private syncClock(serverElapsed:number) {
    if(!Number.isFinite(serverElapsed)||serverElapsed<0||serverElapsed<this.lastServerElapsed)return;
    this.clockStarted=true;
    const now=performance.now(),current=this.clockValue(now);this.lastServerElapsed=serverElapsed;
    if(current===null){this.clockBase=serverElapsed;this.clockCorrection=0;}else this.clockCorrection+=serverElapsed-current;
    this.clockAt=now;
    if(this.clockTimer===null)this.clockTimer=setInterval(()=>this.set({displayElapsed:this.clockValue()}),100);
  }
  private stopClock(finalElapsed?:number) {
    if(this.clockTimer!==null)clearInterval(this.clockTimer);this.clockTimer=null;
    if(finalElapsed!==undefined)this.set({elapsed:finalElapsed,displayElapsed:finalElapsed});
    else if(this.clockAt!==null)this.set({displayElapsed:this.clockValue()});
    this.clockAt=null;this.clockCorrection=0;this.lastServerElapsed=-1;this.clockBase=null;this.clockStarted=false;
  }
  private persist(id:string,snapshot:SubmittedSnapshot) { try { sessionStorage.setItem(storageKey,JSON.stringify({id,snapshot,server:apiBase})); } catch { /* Recovery is optional when storage is unavailable. */ } }
  private clearStored() { try {sessionStorage.removeItem(storageKey);} catch { /* Storage can be disabled. */ } }
  private closeStream() {this.stream?.close();this.stream=null;}
  async restore() {
    let saved:unknown; try {const raw=sessionStorage.getItem(storageKey); if(!raw)return; saved=JSON.parse(raw);} catch {return;}
    if(!validSaved(saved)) {this.clearStored();return;}
    this.sequence++; const token=this.sequence;
    this.set({...initialGeneration,phase:"queued",jobId:saved.id,snapshot:saved.snapshot,connection:"connecting",message:"Checking your previous generation…"});
    this.onRestore(saved.snapshot);
    try {const job=await getJob(saved.id,this.abort.signal);if(this.disposed||token!==this.sequence)return;
      if(isTerminal(job.state)) this.finishJob(job); else {this.state=applyStatus(this.state,job);this.emit(this.state);if(job.state==="running")this.syncClock(job.started_at===null?0:Math.max(0,Date.now()/1000-job.started_at));this.connect(saved.id,token);}
    } catch(error) { if(this.disposed||token!==this.sequence)return; if(error instanceof ApiError && error.status===404) this.expired(); else {this.set({connection:"disconnected",error:"Could not check the previous job. Retry the connection."}); this.connect(saved.id,token);} }
  }
  async start(snapshot:SubmittedSnapshot) {
    if(this.state.phase!=="idle") return;
    const token=++this.sequence; this.terminal=false; this.abort.abort();this.abort=new AbortController();
    const captured=structuredClone(snapshot);
    this.set({...initialGeneration,phase:"submitting",snapshot:captured,message:"Submitting generation…"});
    try {
      const job=await submitJob(captured.request,this.abort.signal); if(this.disposed||token!==this.sequence)return;
      this.persist(job.id,captured);this.set({jobId:job.id,phase:job.state==="running"?"running":"queued",connection:"connecting",message:null});if(job.state==="running")this.syncClock(job.started_at===null?0:Math.max(0,Date.now()/1000-job.started_at));
      if(isTerminal(job.state)) this.finishJob(job); else this.connect(job.id,token);
    } catch(error) {
      if(this.disposed||token!==this.sequence)return;
      this.set({...initialGeneration,error:error instanceof ApiError?message(error):"Submission could not be confirmed. The server may have accepted it; check the server before starting another job."});
    }
  }
  private connect(id:string,token:number) {
    this.closeStream(); if(this.disposed||this.terminal)return;
    let source:EventSource;
    try {source=new EventSource(eventsUrl(id));}
    catch {this.set({connection:"disconnected",error:"Live updates could not start. Check the job status to retry."});return;}
    this.stream=source;
    source.onopen=()=>{if(this.stream===source&&token===this.sequence)this.set({connection:"connected",error:null});};
    source.onerror=()=>{if(this.stream!==source||token!==this.sequence||this.terminal)return;this.set({connection:"disconnected",error:"Live updates interrupted. The job may still be running; reconnecting…"});void this.reconcile();};
    for(const type of ["progress","geometry","assessment","terminal"] as const) source.addEventListener(type,(raw:Event)=>{
      if(this.stream!==source||token!==this.sequence||this.terminal)return;
      let event; try {event=parseEvent(JSON.parse((raw as MessageEvent).data),id);} catch {return;}
      if(!event || event.type!==type)return;
      this.state=applyEvent(this.state,event);this.emit(this.state);
      if(event.payload.kind==="terminal") this.finish(event.payload.state,event.payload.termination,event.payload.result_available,event.elapsed_seconds);
      else if((event.payload.kind==="progress"&&event.payload.state==="running")||this.clockStarted) this.syncClock(event.elapsed_seconds);
    });
  }
  async reconcile() {
    const id=this.state.jobId,token=this.sequence; if(!id||this.reconciling||this.terminal)return;
    this.reconciling=true;
    try {const job=await getJob(id,this.abort.signal);if(this.disposed||token!==this.sequence||this.terminal)return;
      if(isTerminal(job.state)) this.finishJob(job); else {this.state=applyStatus(this.state,job);this.emit(this.state);if(job.state==="running")this.syncClock(job.started_at===null?0:Math.max(0,Date.now()/1000-job.started_at));if(!this.stream)this.connect(id,token);}
    } catch(error) {if(this.disposed||token!==this.sequence)return;if(error instanceof ApiError&&error.status===404)this.expired();else this.set({connection:"disconnected",error:"Unable to check the job. Live updates will reconnect when available."});}
    finally {this.reconciling=false;}
  }
  private expired() {this.terminal=true;this.closeStream();this.stopClock();this.clearStored();this.set({phase:"unavailable",connection:"disconnected",error:"This job no longer exists or has expired, possibly because the server restarted. It cannot be recovered."});}
  private finishJob(job:Job) {this.finish(job.state,job.termination,true,job.started_at!==null&&job.finished_at!==null?Math.max(0,job.finished_at-job.started_at):undefined);}
  private finish(state:Job["state"],termination:Termination|null,available=true,duration?:number) {
    if(this.terminal)return;this.terminal=true;this.closeStream();
    this.stopClock(duration);
    const phase=terminalPhase(state),candidate=termination==="target_reached"?{score:this.state.candidate?.score??null,run:this.state.candidate?.run??this.state.run,kind:"target" as const}:this.state.candidate;this.set({phase,termination,candidate,connection:"idle",cancelPending:false,error:null});
    if(state==="succeeded") {if(available) void this.fetchResult(); else this.set({phase:"result_error",error:"The server reported success without an available result. Retry retrieval."});}
    else this.clearStored();
  }
  async fetchResult() {
    const id=this.state.jobId,token=this.sequence;if(!id||this.fetching)return;
    this.fetching=true;this.set({phase:"retrieving",error:null});
    try {const result=await getResult(id,this.abort.signal);if(this.disposed||token!==this.sequence)return;this.set({phase:"completed",result,termination:result.termination,elapsed:result.duration_seconds,displayElapsed:result.duration_seconds,error:null});this.clearStored();}
    catch(error) {if(this.disposed||token!==this.sequence)return;this.set({phase:"result_error",error:`The job succeeded, but its result could not be retrieved: ${message(error)}`});}
    finally {this.fetching=false;}
  }
  async cancel() {
    const id=this.state.jobId,token=this.sequence;if(!id||this.cancelBusy||this.terminal||this.state.cancelPending)return;
    const previousPhase=this.state.phase==="queued"?"queued":"running";
    this.cancelBusy=true;this.set({phase:"cancelling",cancelPending:true,error:null});
    try {const job=await cancelJob(id,this.abort.signal);if(this.disposed||token!==this.sequence||this.terminal)return;if(isTerminal(job.state))this.finishJob(job);}
    catch(error) {if(this.disposed||token!==this.sequence||this.terminal)return;if(error instanceof ApiError&&error.status===409) await this.reconcile(); else if(error instanceof ApiError&&error.status===404)this.expired();else {this.set({cancelPending:false,phase:previousPhase,error:"Cancellation could not be confirmed. Check the connection and try again."}); void this.reconcile();}}
    finally {this.cancelBusy=false;}
  }
  reset() {if(["submitting","queued","running","cancelling","retrieving"].includes(this.state.phase))return;this.sequence++;this.abort.abort();this.abort=new AbortController();this.closeStream();this.stopClock();this.clearStored();this.terminal=false;this.set(initialGeneration);}
  dispose() {this.stopClock();this.disposed=true;this.sequence++;this.closeStream();this.abort.abort();}
}
export function useGeneration(onRestore:(snapshot:SubmittedSnapshot)=>void) {
  const [state,setState]=useState<GenerationState>(initialGeneration), controller=useRef<GenerationController|null>(null), restoreRef=useRef(onRestore);
  useEffect(()=>{restoreRef.current=onRestore;},[onRestore]);
  useEffect(()=>{const instance=new GenerationController(setState,snapshot=>restoreRef.current(snapshot));controller.current=instance;void instance.restore();return ()=>{instance.dispose();if(controller.current===instance)controller.current=null;};},[]);
  return {state,start:(snapshot:SubmittedSnapshot)=>void controller.current?.start(snapshot),cancel:()=>void controller.current?.cancel(),reconcile:()=>void controller.current?.reconcile(),retryResult:()=>void controller.current?.fetchResult(),reset:()=>controller.current?.reset()};
}
