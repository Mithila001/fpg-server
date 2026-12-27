import { useEffect, useReducer, useRef, useState } from "react";
import { sampleFloorPlan } from "../visualization/sample-floor-plan";
import { PlanViewport, type ViewSettings } from "../visualization/plan-viewport";
import { getConfiguration, prepareSpatial, type Configuration } from "../land/api";
import { area, validateBoundary } from "../land/geometry";
import { initialState, landReducer } from "../land/state";

const initialSettings: ViewSettings = { mode:"2d", projection:"orthographic", labels:true, dimensions:true, grid:true, wallHeight:28 };
const label = (value: string) => value.replaceAll("_", " ").replace(/^./, s => s.toUpperCase());

export default function FloorPlanWorkspacePage() {
  const container=useRef<HTMLDivElement>(null), viewport=useRef<PlanViewport|null>(null), request=useRef<AbortController|null>(null);
  const [settings,setSettings]=useState(initialSettings), [mode,setMode]=useState<"land"|"floor">("land");
  const [land,dispatch]=useReducer(landReducer,initialState);
  const [config,setConfig]=useState<Configuration|null>(null), [configError,setConfigError]=useState<string|null>(null), [configAttempt,setConfigAttempt]=useState(0);
  const [busy,setBusy]=useState(false), [viewError,setViewError]=useState(false);
  const [roadType,setRoadType]=useState(""), [roadRole,setRoadRole]=useState("");
  const previousReview=useRef(false), settingsRef=useRef(settings);
  useEffect(()=>{
    if(!container.current) return;
    try { viewport.current=new PlanViewport(container.current,sampleFloorPlan,initialSettings); } catch { setViewError(true); return; }
    return ()=>{ viewport.current?.dispose(); viewport.current=null; request.current?.abort(); };
  },[]);
  useEffect(()=>{
    const controller=new AbortController(); setConfigError(null);
    getConfiguration(controller.signal).then(c=>{setConfig(c);setRoadType(c.road_types[0]);setRoadRole(c.road_roles[0]);}).catch((error:unknown)=>{if(!controller.signal.aborted) setConfigError(error instanceof Error?error.message:"Configuration unavailable.");});
    return ()=>controller.abort();
  },[configAttempt]);
  useEffect(()=>{
    viewport.current?.setLand({doc:land.doc,selectedVertex:land.selectedVertex,selectedEdge:land.selectedEdge,previewEdge:land.pickingRoad?(land.previewEdge ?? land.selectedEdge):land.previewEdge,result:land.review?land.result:null,editing:!land.review},land.pickingRoad,busy || !config,{
      selectVertex:index=>dispatch({type:"select",index}),
      moveVertex:(index,point)=>{if(config)dispatch({type:"move",index,point,limits:config});},
      edge:(index,commit)=>{if(commit && index!==null) dispatch({type:"selectEdge",index}); else dispatch({type:"preview",index});},
    });
  },[land,config,busy,roadType,roadRole]);
  useEffect(()=>{settingsRef.current=settings;},[settings]);
  useEffect(()=>{viewport.current?.setWorkspace(mode,settingsRef.current);},[mode]);
  useEffect(()=>{viewport.current?.setSettings(mode==="land"?{...settings,mode:"2d",projection:"orthographic"}:settings);},[settings,mode]);
  useEffect(()=>{ if(mode==="land" && land.review && !previousReview.current) viewport.current?.frameContent(); if(mode==="land") previousReview.current=land.review; },[land.review,mode]);
  const update=(change:Partial<ViewSettings>)=>setSettings(current=>({...current,...change}));
  const invalid=config?validateBoundary(land.doc.boundary,config):"Load spatial configuration to edit the land.";
  const road=land.doc.roads[0];
  const prepare=async()=>{
    if(request.current || !config || invalid || land.doc.roads.length!==1) return;
    const controller=new AbortController(), input=JSON.stringify(land.doc); request.current=controller; setBusy(true); dispatch({type:"feedback",message:null});
    try { const result=await prepareSpatial(land.doc,controller.signal); if(!controller.signal.aborted) dispatch({type:"result",result,input}); }
    catch(error) { if(!controller.signal.aborted) dispatch({type:"feedback",message:error instanceof Error?error.message:"Spatial preparation failed."}); }
    finally { if(request.current===controller) { request.current=null; if(!controller.signal.aborted) setBusy(false); } }
  };
  const changeRoad=(type:string,role:string)=>{setRoadType(type);setRoadRole(role);if(road)dispatch({type:"road",road:{...road,road_type:type,role}});};
  return <div className="workspace">
    <section className="workspace-viewport" aria-label={mode==="land"?"Land viewport":"Floor plan viewport"}>
      <div ref={container} className="viewport-surface" />
      {viewError && <p className="viewport-error" role="alert">The visualization could not start. Check that WebGL is available in your browser.</p>}
      <div className="viewport-controls" aria-label="View controls">
        <div className="mode-controls" role="group" aria-label="Workspace mode"><button type="button" aria-pressed={mode==="land"} onClick={()=>setMode("land")}>Land</button><button type="button" aria-pressed={mode==="floor"} onClick={()=>setMode("floor")}>Floor Plan</button></div>
        {mode==="floor" && <div className="mode-controls" role="group" aria-label="View mode"><button type="button" aria-pressed={settings.mode==="2d"} onClick={()=>update({mode:"2d"})}>2D</button><button type="button" aria-pressed={settings.mode==="3d"} onClick={()=>update({mode:"3d"})}>3D</button></div>}
        <button type="button" onClick={()=>viewport.current?.frameContent()}>Fit view</button><button type="button" aria-label="Zoom in" onClick={()=>viewport.current?.zoom(1.25)}>+</button><button type="button" aria-label="Zoom out" onClick={()=>viewport.current?.zoom(.8)}>−</button>
      </div>
      <p className="viewport-caption">{mode==="land"?(land.review?"Spatial review · scroll to zoom":land.pickingRoad?"Select an edge, then attach the road in the panel":"Drag a vertex to edit · drag empty space to pan"):settings.mode==="2d"?"Sample floor plan · drag to pan · scroll to zoom":"Sample floor plan · drag to orbit · right-drag to pan"}</p>
    </section>
    <aside className="workspace-panel" aria-labelledby="properties-title">
      {mode==="floor" ? <><div className="panel-heading"><p className="eyebrow">Floor plan</p><h2 id="properties-title">Visualization</h2><p>Adjust how the sample plan is displayed.</p></div>
        <fieldset className="settings-group"><legend>Display</legend><label className="setting-row">Room labels<input type="checkbox" checked={settings.labels} onChange={e=>update({labels:e.target.checked})}/></label>{settings.mode==="2d" && <label className="setting-row">Dimensions<input type="checkbox" checked={settings.dimensions} onChange={e=>update({dimensions:e.target.checked})}/></label>}<label className="setting-row">Grid<input type="checkbox" checked={settings.grid} onChange={e=>update({grid:e.target.checked})}/></label></fieldset>
        {settings.mode==="3d" && <fieldset className="settings-group"><legend>3D view</legend><label className="setting-field">Projection<select value={settings.projection} onChange={e=>update({projection:e.target.value as ViewSettings["projection"]})}><option value="orthographic">Orthographic</option><option value="perspective">Perspective</option></select></label><label className="setting-field">Wall height <span>{(settings.wallHeight/10).toFixed(1)} m</span><input type="range" min="22" max="40" value={settings.wallHeight} onChange={e=>update({wallHeight:Number(e.target.value)})}/></label></fieldset>}</>
      : <><div className="panel-heading"><p className="eyebrow">Land</p><h2 id="properties-title">{land.review?"Spatial review":"Land properties"}</h2><p>{land.review?"Prepared spaces from the server.":"Shape the parcel and attach its entry road."}</p></div>
        {!config && <div className="land-message" role={configError?"alert":"status"}>{configError ?? "Loading spatial configuration…"}{configError && <button type="button" className="secondary-button" onClick={()=>setConfigAttempt(n=>n+1)}>Retry</button>}</div>}
        {land.review && land.result ? <><dl className="summary-list"><div><dt>Land area</dt><dd>{(area(land.doc.boundary)/100).toFixed(1)} m²</dd></div><div><dt>Buildable area</dt><dd>{(area(land.result.buildable_boundary)/100).toFixed(1)} m²</dd></div><div><dt>Usable area</dt><dd>{(area(land.result.usable_boundary)/100).toFixed(1)} m²</dd></div><div><dt>Available width</dt><dd>{(land.result.floor_width/10).toFixed(1)} m</dd></div><div><dt>Available length</dt><dd>{(land.result.floor_length/10).toFixed(1)} m</dd></div><div><dt>Width alignment</dt><dd>{label(land.result.floor_width_alignment)}</dd></div></dl><p className="land-hint">Setback distances are not included in the server response. The buildable boundary is shown on the plan.</p><button type="button" className="secondary-button" onClick={()=>dispatch({type:"edit"})}>Return to land editing</button></>
        : <fieldset className="land-form" disabled={!config || busy}>
          <div className="settings-group"><p className="group-title">Boundary</p><p className="land-stat">{(area(land.doc.boundary)/100).toFixed(1)} <small>m² land area</small></p>
            <form onSubmit={e=>{e.preventDefault(); const value=Number(new FormData(e.currentTarget).get("area")); if(config)dispatch({type:"area",target:value*100,limits:config});}}><label className="setting-field">Target area (m²)<input name="area" type="number" min="0.01" step="any" placeholder={(area(land.doc.boundary)/100).toFixed(1)} required /></label><button type="submit" className="secondary-button">Apply area</button></form>
            <p className="land-hint">Coordinates snap to 0.1 m. The resulting area may differ after rounding.</p>
            <label className="setting-field">Selected vertex<select value={land.selectedVertex ?? ""} onChange={e=>{if(e.target.value!=="")dispatch({type:"select",index:Number(e.target.value)});}}><option value="">Select a vertex</option>{land.doc.boundary.map((_,i)=><option key={i} value={i}>Vertex {i+1}</option>)}</select></label><div className="button-row"><button type="button" className="secondary-button" onClick={()=>config&&dispatch({type:"add",limits:config})}>Add vertex</button><button type="button" className="secondary-button" disabled={land.selectedVertex===null} onClick={()=>config&&dispatch({type:"remove",limits:config})}>Remove selected</button></div>
            {land.selectedVertex!==null && <form key={`${land.selectedVertex}-${land.doc.boundary[land.selectedVertex].x}-${land.doc.boundary[land.selectedVertex].y}`} onSubmit={e=>{e.preventDefault(); const values=new FormData(e.currentTarget); if(config)dispatch({type:"move",index:land.selectedVertex!,point:{x:Number(values.get("x"))*10,y:Number(values.get("y"))*10},limits:config});}}><p className="land-hint">Vertex {land.selectedVertex+1} coordinates (m)</p><div className="coordinate-row"><label>X<input name="x" type="number" step="any" defaultValue={land.doc.boundary[land.selectedVertex].x/10} required /></label><label>Y<input name="y" type="number" step="any" defaultValue={land.doc.boundary[land.selectedVertex].y/10} required /></label></div><button type="submit" className="secondary-button">Apply coordinates</button></form>}
          </div>
          <div className="settings-group"><p className="group-title">Entry road</p><label className="setting-field">Road type<select value={roadType} onChange={e=>changeRoad(e.target.value,roadRole)}>{config?.road_types.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label><label className="setting-field">Road role<select value={roadRole} onChange={e=>changeRoad(roadType,e.target.value)}>{config?.road_roles.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
            <p className="land-hint">{road?`Attached to edge ${road.boundary_edge_index+1}.`:"One main-entry road is required by the spatial service."}</p><div className="button-row"><button type="button" className="secondary-button" onClick={()=>dispatch({type:"pick",active:!land.pickingRoad})}>{land.pickingRoad?"Cancel placement":road?"Replace road":"Place road"}</button>{road && <button type="button" className="secondary-button" onClick={()=>dispatch({type:"removeRoad"})}>Remove</button>}</div>{land.pickingRoad && <><label className="setting-field">Preview boundary edge<select value={land.selectedEdge ?? ""} onChange={e=>{if(e.target.value!=="")dispatch({type:"selectEdge",index:Number(e.target.value)});}}><option value="">Select an edge</option>{land.doc.boundary.map((_,i)=><option key={i} value={i}>Edge {i+1}</option>)}</select></label><button type="button" className="secondary-button" disabled={land.selectedEdge===null} onClick={()=>{if(land.selectedEdge!==null)dispatch({type:"road",road:{boundary_edge_index:land.selectedEdge,role:roadRole,road_type:roadType}});}}>Attach selected edge</button></>}</div>
          <label className="setting-row">Show grid<input type="checkbox" checked={settings.grid} onChange={e=>update({grid:e.target.checked})}/></label>
          {invalid && <p className="land-message" role="alert">{invalid}</p>}<button type="button" className="primary-button" disabled={!!invalid || land.doc.roads.length!==1 || road?.role!=="main_entry"} onClick={()=>void prepare()}>Find buildable space</button>
        </fieldset>}
        {busy && <p className="land-message" role="status">Finding buildable space…</p>}{land.feedback && <p className="land-message" role="status">{land.feedback}</p>}
      </>}
    </aside>
  </div>;
}
