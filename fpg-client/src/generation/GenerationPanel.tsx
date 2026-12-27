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
  rooms: RoomSelection[]; setRooms:(value:RoomSelection[])=>void;
  ratio: string; setRatio:(value:string)=>void; numericRatio:string; setNumericRatio:(value:string)=>void;
  budget:string; setBudget:(value:string)=>void; error:string|null; result:GenerationRequest|null; start:()=>void; submissionError:string|null;
  grid:boolean; setGrid:(value:boolean)=>void; projection:"orthographic"|"perspective"; setProjection:(value:"orthographic"|"perspective")=>void; is3d:boolean;
}
export function GenerationPanel(props:GenerationPanelProps) {
  const [dialogOpen,setDialogOpen]=useState(false);
  const estimate=props.config ? roomAreaEstimate(props.rooms,props.config) : null;
  const summary=props.rooms.filter(r=>r.count>0).map(r=>`${roomName(r.room_type)} × ${r.count}`).join(" · ");
  const w=fromMeters(props.dimensions.width), l=fromMeters(props.dimensions.length);
  const available=w!==null && l!==null ? w*l : null;
  return <>
    <div className="panel-heading"><p className="eyebrow">Floor plan</p><h2 id="properties-title">Generation setup</h2><p>Configure a floor envelope and room requirements.</p></div>
    {!props.config && <div className="land-message" role={props.configError?"alert":"status"}>{props.configError ?? "Loading server configuration…"}{props.configError && <button type="button" className="secondary-button" onClick={props.retry}>Retry</button>}</div>}
    <fieldset className="settings-group"><legend>Input approach</legend>
      <label className="setting-row">Direct dimensions<input type="radio" name="approach" checked={props.approach==="direct"} onChange={()=>props.setApproach("direct")} /></label>
      <label className="setting-row">Prepared spatial context<input type="radio" name="approach" checked={props.approach==="prepared"} onChange={()=>props.setApproach("prepared")} /></label>
      {props.approach==="prepared" && !props.preparedValid && <p className="land-message">{props.preparedAvailable?"The selected spatial context is out of date. Prepare the land and select it again.":"Prepare land and select ‘Use prepared space’ from spatial review."}</p>}
    </fieldset>
    <fieldset className="settings-group"><legend>Floor envelope</legend>
      <div className="coordinate-row"><label>Width (m)<input type="number" min="0.1" step="0.1" value={props.dimensions.width} onChange={e=>props.setDimensions({...props.dimensions,width:e.target.value})} /></label><label>Length (m)<input type="number" min="0.1" step="0.1" value={props.dimensions.length} onChange={e=>props.setDimensions({...props.dimensions,length:e.target.value})} /></label></div>
      <p className="land-hint">Dimensions snap to 0.1 m. {props.maximum && props.approach==="prepared" && props.preparedValid ? `Available: ${(props.maximum.width/10).toFixed(1)} × ${(props.maximum.length/10).toFixed(1)} m.` : "These are maximum floor limits."}</p>
      {props.result && <p className="land-hint">Envelope area: {(props.result.floor_limits.max_width*props.result.floor_limits.max_length/100).toFixed(1)} m².</p>}
    </fieldset>
    <fieldset className="settings-group" disabled={!props.config}><legend>Plan proportions</legend>
      <label className="setting-field">Aspect ratio<select value={props.ratio} onChange={e=>props.setRatio(e.target.value)}>{props.config?.aspect_ratios.map((item,i)=><option key={item} value={item}>{item} ({String(props.config!.aspect_ratio_values[i])})</option>)}<option value="__numeric__">Numeric value</option></select></label>
      {props.ratio==="__numeric__" && <label className="setting-field">Numeric ratio<input type="number" step="any" value={props.numericRatio} onChange={e=>props.setNumericRatio(e.target.value)} /></label>}
      <p className="land-hint">The ratio guides the plan within the limits; it need not occupy the entire envelope. {props.config && `Numeric values must match a supported ratio within ${props.config.minimum_aspect_ratio}–${props.config.maximum_aspect_ratio}.`}</p>
    </fieldset>
    <fieldset className="settings-group" disabled={!props.config}><legend>Rooms</legend><p className="land-hint">{summary || "No rooms configured."}</p><button type="button" className="secondary-button" onClick={()=>setDialogOpen(true)}>Configure rooms</button>
      {estimate!==null && available!==null && <p className="land-hint">Minimum-size estimate: {(estimate/100).toFixed(1)} m². {estimate>available?"This exceeds the envelope and may be unsuitable.":estimate>available*.75?"This may be tight.":"The estimate fits within the envelope."} This is a guide, not a feasibility test.</p>}
    </fieldset>
    <fieldset className="settings-group" disabled={!props.config}><legend>Time budget</legend><label className="setting-field">Seconds<input type="number" min="0.1" step="any" max={props.config?.maximum_budget_seconds} value={props.budget} onChange={e=>props.setBudget(e.target.value)} /></label><p className="land-hint">The server allows up to {props.config?.maximum_budget_seconds ?? "—"} seconds. A longer budget does not guarantee a result.</p></fieldset>
    <fieldset className="settings-group"><legend>Display</legend><label className="setting-row">Grid<input type="checkbox" checked={props.grid} onChange={e=>props.setGrid(e.target.checked)}/></label>{props.is3d && <label className="setting-field">Projection<select value={props.projection} onChange={e=>props.setProjection(e.target.value as "orthographic"|"perspective")}><option value="orthographic">Orthographic</option><option value="perspective">Perspective</option></select></label>}</fieldset>
    {props.config && <p className={props.error?"land-message":"ready-message"} role="status">{props.error ?? "Basic request checks passed. A feasible result is not guaranteed."}</p>}
    {props.submissionError && <p className="land-message" role="alert">{props.submissionError}</p>}
    <button type="button" className="primary-button" disabled={!props.result || !!props.error} onClick={props.start}>Generate floor plan</button>
    {dialogOpen && props.config && <RoomDialog config={props.config} value={props.rooms} onClose={()=>setDialogOpen(false)} onSave={rooms=>{props.setRooms(rooms);setDialogOpen(false);}} />}
  </>;
}
