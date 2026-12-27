import { apiBase, request } from "../land/api";
import { parseJob, parseResult, type GenerationResult, type Job } from "./job-types";
import type { GenerationRequest } from "./requirements";
const path=(id:string)=>`/generation/jobs/${encodeURIComponent(id)}`;
export const eventsUrl=(id:string)=>`${apiBase}${path(id)}/events`;
export async function submitJob(body:GenerationRequest,signal:AbortSignal):Promise<Job> { return parseJob(await request("/generation/jobs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal})); }
export async function getJob(id:string,signal:AbortSignal):Promise<Job> { const job=parseJob(await request(path(id),{signal})); if(job.id!==id) throw new Error("The server returned a different job."); return job; }
export async function cancelJob(id:string,signal:AbortSignal):Promise<Job> { const job=parseJob(await request(`${path(id)}/cancel`,{method:"POST",signal})); if(job.id!==id) throw new Error("The server returned a different job."); return job; }
export async function getResult(id:string,signal:AbortSignal):Promise<GenerationResult> { return parseResult(await request(`${path(id)}/result`,{signal}),id); }
