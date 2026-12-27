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
      <header className="dialog-header"><h2 id="room-dialog-title">Room requirements</h2><button className="dialog-close" type="button" aria-label="Close room requirements" onClick={onClose}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button></header>
      <div className="dialog-body">
        <table className="room-table"><colgroup><col className="room-name-column"/><col className="room-quantity-column"/><col className="room-size-column"/></colgroup>
          <thead><tr><th scope="col">Room</th><th scope="col">Quantity</th><th scope="col">Size</th></tr></thead>
          <tbody>{config.room_types.map(type=>{const selection=draft.find(room=>room.room_type===type.room_type)!;const name=roomName(type.room_type);return <tr key={type.room_type}>
            <th scope="row"><span className="room-name">{type.minimum>0&&<><span className="required-dot" aria-hidden="true"/><span className="visually-hidden">Required, minimum {type.minimum}. </span></>}{name}</span>{type.minimum>0&&<small aria-hidden="true">min {type.minimum}×</small>}</th>
            <td><input aria-label={`${name} quantity${type.minimum>0?`, required minimum ${type.minimum}`:""}`} type="number" min={type.minimum} max={type.maximum} step="1" value={Number.isNaN(selection.count)?"":selection.count} onChange={e=>update(type.room_type,{count:e.target.value===""?NaN:Number(e.target.value)})} /></td>
            <td><select aria-label={`${name} size`} value={selection.size ?? ""} disabled={selection.count===0} onChange={e=>update(type.room_type,{size:e.target.value||null})}><option value="">Automatic</option>{type.sizes.map(size=><option key={size.size} value={size.size}>{roomName(size.size)}</option>)}</select></td>
          </tr>;})}</tbody>
        </table>
        {error && <p className="land-message dialog-error" role="alert">{error}</p>}
      </div>
      <footer className="dialog-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={!!error}>Save rooms</button></footer>
    </form>
  </dialog>;
}
