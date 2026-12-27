import type { Point } from "../visualization/floor-plan";
import type { LandDocument, LandLimits } from "./geometry";

export interface RoomSizeOption { size: string; min_width: number; max_width: number; min_area: number; max_area: number }
export interface RoomTypeOption { room_type: string; minimum: number; maximum: number; sizes: RoomSizeOption[] }
export interface Configuration extends LandLimits {
  road_types: string[]; road_roles: string[]; room_types: RoomTypeOption[];
  aspect_ratios: string[]; aspect_ratio_values: number[]; minimum_aspect_ratio: number; maximum_aspect_ratio: number;
  default_budget_seconds: number; maximum_budget_seconds: number; default_room_size: string;
}
export interface SpatialResult { project_units_per_meter: 10; buildable_boundary: Point[]; usable_boundary: Point[]; floor_width: number; floor_length: number; floor_width_alignment: string; placement: { origin: Point; x_axis: [number, number]; y_axis: [number, number] }; duration_seconds: number }
export const apiBase = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: unknown): v is Point => object(v) && finite(v.x) && finite(v.y);
const polygon = (v: unknown): v is Point[] => Array.isArray(v) && v.length >= 3 && v.every(point);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === "string" && x.length > 0);
export class ApiError extends Error {
  constructor(message: string, publicStatus: number, publicCode?: string) { super(message); this.status=publicStatus; this.code=publicCode; }
  status: number; code?: string;
}
export async function request(path: string, options: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try { response = await fetch(`${apiBase}${path}`, options); }
  catch (error) { if (error instanceof DOMException && error.name === "AbortError") throw error; throw new Error("Cannot reach the server. Check the connection and try again."); }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(object(data) && typeof data.message === "string" ? data.message : `Server request failed (${response.status}).`, response.status, object(data) && typeof data.code === "string" ? data.code : undefined);
  return data;
}
export async function getConfiguration(signal: AbortSignal): Promise<Configuration> {
  const v=await request("/configuration", {signal});
  if(!object(v) || v.project_units_per_meter !== 10 || !strings(v.road_types) || !strings(v.road_roles) || !Number.isInteger(v.minimum_land_vertices) || !Number.isInteger(v.maximum_land_vertices) || !finite(v.maximum_absolute_coordinate) || (v.minimum_land_vertices as number)<3 || (v.maximum_land_vertices as number)<Math.max(4,v.minimum_land_vertices as number) || v.maximum_absolute_coordinate<1) throw new Error("The server returned an invalid spatial configuration.");
  const room = (entry: unknown) => object(entry) && typeof entry.room_type === "string" && entry.room_type.length > 0 && Number.isInteger(entry.minimum) && Number.isInteger(entry.maximum) && (entry.minimum as number) >= 0 && (entry.maximum as number) >= (entry.minimum as number) && Array.isArray(entry.sizes) && entry.sizes.every((size: unknown) => object(size) && typeof size.size === "string" && size.size.length > 0 && finite(size.min_width) && finite(size.max_width) && finite(size.min_area) && finite(size.max_area) && size.min_width > 0 && size.max_width >= size.min_width && size.min_area > 0 && size.max_area >= size.min_area);
  if (!Array.isArray(v.room_types) || v.room_types.length === 0 || !v.room_types.every(room) || new Set(v.room_types.map((entry: {room_type: string}) => entry.room_type)).size !== v.room_types.length || !strings(v.aspect_ratios) || !Array.isArray(v.aspect_ratio_values) || v.aspect_ratio_values.length !== v.aspect_ratios.length || !v.aspect_ratio_values.every(finite) || !finite(v.minimum_aspect_ratio) || !finite(v.maximum_aspect_ratio) || v.minimum_aspect_ratio <= 0 || v.maximum_aspect_ratio < v.minimum_aspect_ratio || !v.aspect_ratio_values.every((value: number) => value >= (v.minimum_aspect_ratio as number) && value <= (v.maximum_aspect_ratio as number)) || !finite(v.default_budget_seconds) || !finite(v.maximum_budget_seconds) || v.default_budget_seconds <= 0 || v.maximum_budget_seconds < v.default_budget_seconds || v.maximum_budget_seconds > 600 || typeof v.default_room_size !== "string") throw new Error("The server returned an invalid generation configuration.");
  return v as unknown as Configuration;
}
export async function prepareSpatial(doc: LandDocument, signal: AbortSignal): Promise<SpatialResult> {
  const v=await request("/spatial/prepare",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({land_boundary:doc.boundary,roads:doc.roads}),signal});
  if(!object(v) || v.project_units_per_meter!==10 || !polygon(v.buildable_boundary) || !polygon(v.usable_boundary) || !finite(v.floor_width) || v.floor_width<=0 || !finite(v.floor_length) || v.floor_length<=0 || typeof v.floor_width_alignment!=="string" || !object(v.placement) || !point(v.placement.origin) || !Array.isArray(v.placement.x_axis) || v.placement.x_axis.length!==2 || !v.placement.x_axis.every(finite) || !Array.isArray(v.placement.y_axis) || v.placement.y_axis.length!==2 || !v.placement.y_axis.every(finite) || !finite(v.duration_seconds)) throw new Error("The server returned an invalid spatial result.");
  return v as unknown as SpatialResult;
}
