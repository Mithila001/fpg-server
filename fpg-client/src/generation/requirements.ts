import type { Configuration } from "../land/api";
import type { SpatialResult } from "../land/api";
import type { LandDocument } from "../land/geometry";

export interface RoomSelection { room_type: string; count: number; size: string | null }
export interface GenerationRoom { room_type: string; id: string; name: string; requested_size?: string }
export interface GenerationRequest { floor_limits: {max_width: number; max_length: number}; aspect_ratio: string | number; rooms: GenerationRoom[]; placement?: SpatialResult["placement"]; budget_seconds: number }
export interface GenerationInput { approach: "direct" | "prepared"; width: number; length: number; aspectRatio: string | number; rooms: RoomSelection[]; budget: number; placement?: SpatialResult["placement"]; maximum?: {width:number;length:number}; spatialValid?: boolean }
export const roomName = (type: string) => type.replaceAll("_", " ").replace(/^./, c => c.toUpperCase());
export const fromMeters = (text: string): number | null => {
  if (!text.trim()) return null;
  const value=Number(text); if(!Number.isFinite(value) || value<=0) return null;
  const units=Math.round(value*10); return Number.isSafeInteger(units) && units>0 ? units : null;
};
export function validateRooms(rooms: RoomSelection[], config: Configuration): string | null {
  if (new Set(rooms.map(r=>r.room_type)).size!==rooms.length) return "Each room type can be configured only once.";
  if (rooms.some(r=>!config.room_types.some(c=>c.room_type===r.room_type))) return "A selected room type is no longer supported.";
  let total=0;
  for(const type of config.room_types) {
    const selection=rooms.find(r=>r.room_type===type.room_type), count=selection?.count ?? 0;
    if (!Number.isInteger(count) || count<type.minimum || count>type.maximum) return `${roomName(type.room_type)} requires ${type.minimum}–${type.maximum} rooms.`;
    if (selection?.size && (selection.size.length>40 || !type.sizes.some(s=>s.size===selection.size))) return `${roomName(type.room_type)} has an unsupported size.`;
    total+=count;
  }
  // The API does not expose the configurable excess-bathroom policy; use the server default conservatively.
  const bedrooms=rooms.find(r=>r.room_type==="bedroom")?.count ?? 0;
  const attached=rooms.find(r=>r.room_type==="attached_bathroom")?.count ?? 0;
  if(attached>bedrooms) return "Attached bathrooms cannot outnumber bedrooms under the default server policy.";
  if(total<1 || total>30) return "Choose between 1 and 30 rooms.";
  return null;
}
export function roomAreaEstimate(rooms: RoomSelection[], config: Configuration): number | null {
  let total=0;
  for(const room of rooms) {
    if (!room.count) continue;
    const type=config.room_types.find(c=>c.room_type===room.room_type);
    const sizes=type?.sizes.filter(s=>!room.size || s.size===room.size) ?? [];
    if(!sizes.length || !Number.isInteger(room.count) || room.count<0) return null;
    total+=Math.min(...sizes.map(s=>s.min_area))*room.count;
  }
  return total;
}
export function buildGenerationRequest(input: GenerationInput, config: Configuration): GenerationRequest {
  const {width,length,aspectRatio,budget}=input;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(length)||width<=0||length<=0) throw new Error("Enter positive floor dimensions at 0.1 m precision.");
  if(input.approach==="direct" && (input.placement || input.maximum)) throw new Error("Direct dimensions cannot include spatial placement.");
  if(input.approach==="prepared" && (!input.placement || !input.maximum || input.spatialValid!==true)) throw new Error("Prepared spatial context is no longer valid. Prepare and select it again.");
  if(input.spatialValid===false) throw new Error("Prepared spatial context is no longer valid. Prepare and select it again.");
  if(input.maximum && (width>input.maximum.width||length>input.maximum.length)) throw new Error("Floor limits cannot exceed the prepared usable space.");
  const ratioOK=typeof aspectRatio==="string"?config.aspect_ratios.includes(aspectRatio):Number.isFinite(aspectRatio) && aspectRatio>=config.minimum_aspect_ratio && aspectRatio<=config.maximum_aspect_ratio && config.aspect_ratio_values.some(v=>Math.abs(v-aspectRatio)<=1e-6);
  if(!ratioOK) throw new Error("Choose a supported aspect ratio or its listed numeric value.");
  if(!Number.isFinite(budget)||budget<=0||budget>Math.min(600,config.maximum_budget_seconds)) throw new Error(`Budget must be greater than zero and at most ${Math.min(600,config.maximum_budget_seconds)} seconds.`);
  if (input.placement) {
    const {origin,x_axis:x,y_axis:y}=input.placement;
    if (![origin.x,origin.y,...x,...y].every(Number.isFinite) || Math.abs(Math.hypot(...x)-1)>1e-7 || Math.abs(Math.hypot(...y)-1)>1e-7 || Math.abs(x[0]*y[0]+x[1]*y[1])>1e-7 || x[0]*y[1]-x[1]*y[0]<=0) throw new Error("Prepared placement is invalid.");
  }
  const invalid=validateRooms(input.rooms,config); if(invalid) throw new Error(invalid);
  const rooms=input.rooms.flatMap(r=>Array.from({length:r.count},(_,i)=>({room_type:r.room_type,id:`${r.room_type}-${i+1}`,name:`${roomName(r.room_type)} ${i+1}`,...(r.size?{requested_size:r.size}:{})})));
  if(rooms.some(r=>r.id.length>100||r.name.length>200||!r.id.length)||new Set(rooms.map(r=>r.id)).size!==rooms.length) throw new Error("Room identifiers or names are invalid.");
  return {floor_limits:{max_width:width,max_length:length},aspect_ratio:aspectRatio,rooms,...(input.placement?{placement:input.placement}:{}),budget_seconds:budget};
}
export function envelopePoints(width: number,length: number,placement?: SpatialResult["placement"]) {
  const transform=(x:number,y:number)=>placement?{x:placement.origin.x+x*placement.x_axis[0]+y*placement.y_axis[0],y:placement.origin.y+x*placement.x_axis[1]+y*placement.y_axis[1]}:{x,y};
  return [transform(0,0),transform(width,0),transform(width,length),transform(0,length)];
}

export function isPreparedCurrent(prepared: {doc:LandDocument;result:SpatialResult}|null, doc:LandDocument, result:SpatialResult|null): boolean {
  return !!prepared && prepared.doc===doc && prepared.result===result;
}
