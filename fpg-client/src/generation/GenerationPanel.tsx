import { useState } from "react";
import type { Configuration } from "../land/api";
import { RoomDialog } from "./RoomDialog";
import { fromMeters, roomAreaEstimate, roomName, type GenerationRequest, type RoomSelection } from "./requirements";

export interface Dimensions { width: string; length: string }
export interface GenerationPanelProps {
  config: Configuration | null; configError: string | null; retry: () => void;
  approach: "direct" | "prepared"; setApproach: (value:"direct"|"prepared")=>void;
  dimensions: Dimensions; setDimensions: (dimensions: Dimensions)=>void;
  preparedAvailable: boolean; preparedValid: boolean; maximum?: {width:number;length:number};
  openLand:()=>void;
  rooms: RoomSelection[]; setRooms:(value:RoomSelection[])=>void;
  ratio: string; setRatio:(value:string)=>void; numericRatio:string; setNumericRatio:(value:string)=>void;
  budget:string; setBudget:(value:string)=>void; error:string|null; result:GenerationRequest|null; start:()=>void; submissionError:string|null;
  grid:boolean; setGrid:(value:boolean)=>void; projection:"orthographic"|"perspective"; setProjection:(value:"orthographic"|"perspective")=>void; is3d:boolean;
}
export function GenerationPanel(props:GenerationPanelProps) {
  const [dialogOpen,setDialogOpen]=useState(false);
  const estimate=props.config ? roomAreaEstimate(props.rooms,props.config) : null;
  const summary=props.rooms.filter(r=>r.count>0);
  const w=fromMeters(props.dimensions.width), l=fromMeters(props.dimensions.length);
  const available=w!==null && l!==null ? w*l : null;
  return <div className="generation-panel">
    <div className="panel-heading"><h2 id="properties-title">Generation setup</h2></div>
    <div className="generation-scroll">
    {!props.config && <div className="land-message" role={props.configError?"alert":"status"}>{props.configError ?? "Loading server configuration…"}{props.configError && <button type="button" className="secondary-button" onClick={props.retry}>Retry</button>}</div>}
    <div className="approach-tabs" role="group" aria-label="Input approach"><button type="button" aria-pressed={props.approach==="direct"} onClick={()=>props.setApproach("direct")}>Custom size</button><button type="button" aria-pressed={props.approach==="prepared"} onClick={()=>props.setApproach("prepared")}>From land</button></div>
    {props.approach==="prepared" && !props.preparedValid && <p className="land-message" role="status">{props.preparedAvailable?"The prepared land result is out of date. Return to Land to prepare it again.":<>No prepared land result. <button type="button" className="inline-button" onClick={props.openLand}>Go to Land</button> and prepare usable space.</>}</p>}
    <fieldset className="settings-group"><legend>Floor size</legend>
      <div className="coordinate-row"><label>Width (m)<input type="number" min="0.1" step="0.1" max={props.approach==="prepared"&&props.preparedValid&&props.maximum?props.maximum.width/10:undefined} value={props.dimensions.width} onChange={e=>props.setDimensions({...props.dimensions,width:e.target.value})} /></label><label>Length (m)<input type="number" min="0.1" step="0.1" max={props.approach==="prepared"&&props.preparedValid&&props.maximum?props.maximum.length/10:undefined} value={props.dimensions.length} onChange={e=>props.setDimensions({...props.dimensions,length:e.target.value})} /></label></div>
      {props.approach==="prepared" && props.preparedValid && props.maximum && <p className="land-hint">Available: width {(props.maximum.width/10).toFixed(1)} m · length {(props.maximum.length/10).toFixed(1)} m</p>}
    </fieldset>
    <fieldset className="settings-group" disabled={!props.config}><legend>Aspect ratio</legend>
      <label className="setting-field visually-hidden" htmlFor="generation-ratio">Aspect ratio</label><select id="generation-ratio" className="compact-select" value={props.ratio} onChange={e=>props.setRatio(e.target.value)}>{props.config?.aspect_ratios.map(item=><option key={item} value={item}>{item}</option>)}</select>
    </fieldset>
    <fieldset className="settings-group" disabled={!props.config}><legend>Room requirements</legend><div className="room-summary">{summary.length?summary.map(room=><div key={room.room_type}><span>{roomName(room.room_type)}</span><strong>{room.count}</strong></div>):<p>No rooms configured.</p>}</div><button type="button" className="secondary-button" onClick={()=>setDialogOpen(true)}>Configure rooms</button>
      {estimate!==null && available!==null && <p className={estimate>available?"land-message":"land-hint"}>Minimum area: {(estimate/100).toFixed(1)} m²{estimate>available?" — exceeds this floor envelope.":""}</p>}
    </fieldset>
    <fieldset className="settings-group" disabled={!props.config}><legend>Time limit</legend><label className="setting-field">Seconds<input type="number" min="0.1" step="any" max={props.config?.maximum_budget_seconds} value={props.budget} onChange={e=>props.setBudget(e.target.value)} /></label>{props.error?.toLowerCase().includes("budget") && <p className="land-message" role="alert">{props.error}</p>}</fieldset>
    <fieldset className="settings-group display-settings"><legend>Display</legend><label className="setting-row">Grid<input type="checkbox" checked={props.grid} onChange={e=>props.setGrid(e.target.checked)}/></label>{props.is3d && <label className="setting-field">Projection<select value={props.projection} onChange={e=>props.setProjection(e.target.value as "orthographic"|"perspective")}><option value="orthographic">Orthographic</option><option value="perspective">Perspective</option></select></label>}</fieldset>
    {props.error && !props.error.toLowerCase().includes("budget") && <p className="land-message" role="alert">{props.error}</p>}
    {props.submissionError && <p className="land-message" role="alert">{props.submissionError}</p>}
    </div><footer className="generation-footer"><button type="button" className="primary-button" disabled={!props.result || !!props.error} onClick={props.start}>Generate floor plan</button></footer>
    {dialogOpen && props.config && <RoomDialog config={props.config} value={props.rooms} onClose={()=>setDialogOpen(false)} onSave={rooms=>{props.setRooms(rooms);setDialogOpen(false);}} />}
  </div>;
}
