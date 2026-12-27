import type { Point } from "../visualization/floor-plan";
import type { LandDocument, LandLimits } from "./geometry";

export interface Configuration extends LandLimits { road_types: string[]; road_roles: string[] }
export interface SpatialResult { project_units_per_meter: 10; buildable_boundary: Point[]; usable_boundary: Point[]; floor_width: number; floor_length: number; floor_width_alignment: string; placement: { origin: Point; x_axis: [number, number]; y_axis: [number, number] }; duration_seconds: number }
const base = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: unknown): v is Point => object(v) && finite(v.x) && finite(v.y);
const polygon = (v: unknown): v is Point[] => Array.isArray(v) && v.length >= 3 && v.every(point);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === "string" && x.length > 0);
async function request(path: string, options: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try { response = await fetch(`${base}${path}`, options); }
  catch (error) { if (error instanceof DOMException && error.name === "AbortError") throw error; throw new Error("Cannot reach the server. Check the connection and try again."); }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(object(data) && typeof data.message === "string" ? data.message : `Server request failed (${response.status}).`);
  return data;
}
export async function getConfiguration(signal: AbortSignal): Promise<Configuration> {
  const v=await request("/configuration", {signal});
  if(!object(v) || v.project_units_per_meter !== 10 || !strings(v.road_types) || !strings(v.road_roles) || !Number.isInteger(v.minimum_land_vertices) || !Number.isInteger(v.maximum_land_vertices) || !finite(v.maximum_absolute_coordinate) || (v.minimum_land_vertices as number)<3 || (v.maximum_land_vertices as number)<Math.max(4,v.minimum_land_vertices as number) || v.maximum_absolute_coordinate<1) throw new Error("The server returned an invalid spatial configuration.");
  return v as unknown as Configuration;
}
export async function prepareSpatial(doc: LandDocument, signal: AbortSignal): Promise<SpatialResult> {
  const v=await request("/spatial/prepare",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({land_boundary:doc.boundary,roads:doc.roads}),signal});
  if(!object(v) || v.project_units_per_meter!==10 || !polygon(v.buildable_boundary) || !polygon(v.usable_boundary) || !finite(v.floor_width) || v.floor_width<=0 || !finite(v.floor_length) || v.floor_length<=0 || typeof v.floor_width_alignment!=="string" || !object(v.placement) || !point(v.placement.origin) || !Array.isArray(v.placement.x_axis) || v.placement.x_axis.length!==2 || !v.placement.x_axis.every(finite) || !Array.isArray(v.placement.y_axis) || v.placement.y_axis.length!==2 || !v.placement.y_axis.every(finite) || !finite(v.duration_seconds)) throw new Error("The server returned an invalid spatial result.");
  return v as unknown as SpatialResult;
}
