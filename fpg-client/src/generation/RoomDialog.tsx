import { useEffect, useRef, useState } from "react";
import type { Configuration } from "../land/api";
import { roomName, validateRooms, type RoomSelection } from "./requirements";

export function RoomDialog({config, value, onSave, onClose}:{config:Configuration; value:RoomSelection[]; onSave:(rooms:RoomSelection[])=>void; onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState(()=>config.room_types.map(type=>value.find(room=>room.room_type===type.room_type) ?? {room_type:type.room_type,count:type.minimum,size:null}));
  useEffect(()=>{const node=dialog.current; node?.showModal(); return ()=>{if(node?.open)node.close();};},[]);
  const error=validateRooms(draft,config);
  const update=(room_type:string, patch:Partial<RoomSelection>)=>setDraft(current=>current.map(room=>room.room_type===room_type?{...room,...patch}:room));
  return <dialog ref={dialog} className="room-dialog" aria-labelledby="room-dialog-title" onCancel={event=>{event.preventDefault();onClose();}}>
    <form onSubmit={event=>{event.preventDefault();if(!error)onSave(draft.map(room=>({...room})));}}>
      <div className="dialog-header"><div><p className="eyebrow">Floor plan</p><h2 id="room-dialog-title">Room requirements</h2><p>Choose quantities and optional size preferences.</p></div><button className="dialog-close" type="button" aria-label="Close room requirements" onClick={onClose}>×</button></div>
      <div className="room-list">{config.room_types.map(type=>{const selection=draft.find(room=>room.room_type===type.room_type)!;return <div className="room-row" key={type.room_type}>
        <div><strong>{roomName(type.room_type)}</strong><small>{type.minimum>0?`Required · minimum ${type.minimum}`:"Optional"}</small></div>
        <label>Quantity<input aria-label={`${roomName(type.room_type)} quantity`} type="number" min={type.minimum} max={type.maximum} step="1" value={Number.isNaN(selection.count)?"":selection.count} onChange={e=>update(type.room_type,{count:e.target.value===""?NaN:Number(e.target.value)})} /></label>
        <label>Size<select aria-label={`${roomName(type.room_type)} size`} value={selection.size ?? ""} disabled={selection.count===0} onChange={e=>update(type.room_type,{size:e.target.value||null})}><option value="">Automatic</option>{type.sizes.map(size=><option key={size.size} value={size.size}>{roomName(size.size)}</option>)}</select></label>
      </div>;})}</div>
      <p className="dialog-hint">Size requests are preferences; the server may resolve a shared size for each room type. Basic checks do not guarantee a feasible plan.</p>
      {error && <p className="land-message" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={!!error}>Save requirements</button></div>
    </form>
  </dialog>;
}
