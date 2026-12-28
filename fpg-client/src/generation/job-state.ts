import { isTerminal, type GenerationResult, type GeometryPayload, type Job, type JobState, type StreamEvent, type SubmittedSnapshot, type Termination } from "./job-types.ts";
export type Phase="idle"|"submitting"|"queued"|"running"|"cancelling"|"retrieving"|"completed"|"unsuccessful"|"failed"|"cancelled"|"result_error"|"unavailable";
export interface GenerationState { phase:Phase; jobId:string|null; snapshot:SubmittedSnapshot|null; connection:"idle"|"connecting"|"connected"|"disconnected"; stage:string|null; run:number|null; previewRun:number|null; elapsed:number|null; displayElapsed:number|null; assessment:{score:number;run:number|null}|null; candidate:{score:number|null;run:number|null;kind:"first"|"better"|"target"}|null; preview:GeometryPayload|null; result:GenerationResult|null; termination:Termination|null; message:string|null; error:string|null; cancelPending:boolean }
export const initialGeneration:GenerationState={phase:"idle",jobId:null,snapshot:null,connection:"idle",stage:null,run:null,previewRun:null,elapsed:null,displayElapsed:null,assessment:null,candidate:null,preview:null,result:null,termination:null,message:null,error:null,cancelPending:false};
export function applyEvent(state:GenerationState,event:StreamEvent):GenerationState {
  if(event.job_id!==state.jobId || ["retrieving","completed","result_error","unsuccessful","failed","cancelled","unavailable"].includes(state.phase)) return state;
  const newRun=event.run!==null&&event.run>(state.run??0)&&(event.stage==="additional_run"||event.stage==="run_started");
  let next={...state,stage:event.stage,run:event.run!==null&&state.run!==null?Math.max(state.run,event.run):event.run ?? state.run,previewRun:newRun?null:state.previewRun,elapsed:state.elapsed===null?event.elapsed_seconds:Math.max(state.elapsed,event.elapsed_seconds),message:event.message ?? state.message,preview:newRun?null:state.preview};
  if(event.payload.kind==="progress" && !isTerminal(event.payload.state)) next={...next,phase:state.cancelPending?"cancelling":event.payload.state};
  else if(event.payload.kind==="geometry"&&(event.payload.selected||event.run===null||state.run===null||event.run>=state.run)) next={...next,preview:event.payload,previewRun:event.run??state.run};
  else if(event.payload.kind==="assessment") {
    if(event.payload.score!==null)next={...next,assessment:{score:event.payload.score,run:event.run}};
    if(event.outcome==="target_reached" || (event.outcome==="acceptable" && event.payload.score!==null && state.candidate?.kind!=="target" && (state.candidate===null || state.candidate.score===null || event.payload.score>state.candidate.score))) {
      next={...next,candidate:{score:event.payload.score,run:event.run,kind:event.outcome==="target_reached"?"target":state.candidate?"better":"first"}};
    }
  }
  if(event.payload.kind==="terminal"&&event.payload.termination==="target_reached")next={...next,candidate:{score:state.candidate?.score??null,run:event.run??state.candidate?.run??state.run,kind:"target"}};
  return next;
}
export function applyStatus(state:GenerationState,job:Job):GenerationState {
  if(job.id!==state.jobId || isTerminal(job.state)) return state;
  return {...state,phase:state.cancelPending?"cancelling":job.state as "queued"|"running"};
}
export function terminalPhase(state:JobState):Phase { return state==="succeeded"?"retrieving":state==="cancelled"?"cancelled":state==="unsuccessful"?"unsuccessful":"failed"; }
