import { useEffect, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { sampleFloorPlan } from "../visualization/sample-floor-plan";
import { PlanViewport, type ViewSettings } from "../visualization/plan-viewport";
import { getConfiguration, prepareSpatial, type Configuration } from "../land/api";
import { area, validateBoundary } from "../land/geometry";
import { initialState, landReducer } from "../land/state";
import type { SpatialResult } from "../land/api";
import type { LandDocument } from "../land/geometry";
import { JobPanel } from "../generation/JobPanel";
import { useGeneration } from "../generation/use-generation";
import { previewPlan } from "../generation/job-types";
import { GenerationPanel, type Dimensions } from "../generation/GenerationPanel";
import { buildGenerationRequest, fromMeters, isPreparedCurrent, type GenerationRequest, type RoomSelection } from "../generation/requirements";
import { SavedResultPanel } from "../generation/SavedResultPanel";
import { loadFixture } from "../saved-plans/fixtures";
import { getSavedPlan, savePlan, validSavedResult } from "../saved-plans/storage";
import type { GenerationResult } from "../generation/job-types";
import { trafficEvaluation } from "../generation/traffic-evaluation";
import { ventilationEvaluation, type VentilationMetric } from "../generation/ventilation-evaluation";
import type { AnalyticsChange, VentilationControls } from "../generation/EvaluationPanel";

const initialSettings: ViewSettings = { mode:"2d", projection:"orthographic", labels:true, dimensions:true, grid:true, wallHeight:28, appearance:"light" };
const ventilationMetricNames: Record<VentilationMetric, string> = { quality:"Ventilation quality", age_based_ach:"Effective ventilation (age-based ACH)", total_ach:"Total ACH", direct_outdoor_ach:"Direct outdoor ACH", reliability:"Reliability" };
function VentilationLegend({result,metric,direction,showHeatmap,showAirflow}:{result:GenerationResult;metric:VentilationMetric;direction:string|null;showHeatmap:boolean;showAirflow:boolean}) {
  const {availableMetrics}=ventilationEvaluation(result,direction);
  const heatmapMetrics: VentilationMetric[] = ["age_based_ach", "direct_outdoor_ach"];
  const selected = showHeatmap ? heatmapMetrics.find(candidate => candidate === metric && availableMetrics.includes(candidate)) ?? heatmapMetrics.find(candidate => availableMetrics.includes(candidate)) : undefined;
  if(!selected && !showAirflow) return null;
  return <div className="ventilation-legend" role="img" aria-label={`${selected ? `${ventilationMetricNames[selected]} scale: 0 to 10 ACH. Stagnation maps to zero; unbounded values cap at 10 ACH; gray marks unavailable data. ` : ""}${showAirflow ? "Blue is outdoor inflow, violet is internal transfer, and orange is outdoor outflow." : ""}`}>
    {selected && <><strong>{ventilationMetricNames[selected]}</strong><span><span>0</span><span className="ventilation-gradient"/><span>10 ACH</span></span><span className="ventilation-reference">2 ACH reference · stagnant at 0</span><span className="ventilation-reference">Unbounded values cap at 10 ACH</span><span className="ventilation-unavailable"><i aria-hidden="true"/>Unavailable</span></>}
    {showAirflow && <div className="ventilation-airflow-keys"><span><i className="airflow-inflow-key"/>Outdoor inflow</span><span><i className="airflow-internal-key"/>Internal transfer</span><span><i className="airflow-outflow-key"/>Outdoor outflow</span></div>}
  </div>;
}
const setupKey="fpg:generation-setup:v1";
const readCanvasAppearance = (): ViewSettings["appearance"] => {
  try {
    const value=JSON.parse(sessionStorage.getItem(setupKey) ?? "null") as {appearance?:unknown}|null;
    return value?.appearance==="dark"?"dark":"light";
  } catch { return "light"; }
};
const label = (value: string) => value.replaceAll("_", " ").replace(/^./, s => s.toUpperCase());
const defaultRooms=(config:Configuration):RoomSelection[]=>config.room_types.map(type=>{
  const requestedDefault=["dining_room","veranda","garage"].includes(type.room_type);
  const count=requestedDefault&&type.minimum<=1&&type.maximum>=1?1:type.minimum;
  const size=type.sizes.find(item=>item.size.toLowerCase()==="medium")?.size ?? type.sizes.find(item=>item.size.toLowerCase()===config.default_room_size.toLowerCase())?.size ?? type.sizes[0]?.size ?? null;
  return {room_type:type.room_type,count,size};
});

export default function FloorPlanWorkspacePage() {
  const location=useLocation(), navigate=useNavigate();
  const container=useRef<HTMLDivElement>(null), viewport=useRef<PlanViewport|null>(null), request=useRef<AbortController|null>(null);
  const [settings,setSettings]=useState<ViewSettings>(()=>({...initialSettings,appearance:readCanvasAppearance()})), [mode,setMode]=useState<"land"|"floor">("land");
  const settingsRef=useRef(settings);
  const [land,dispatch]=useReducer(landReducer,initialState);
  const [config,setConfig]=useState<Configuration|null>(null), [configError,setConfigError]=useState<string|null>(null), [configAttempt,setConfigAttempt]=useState(0);
  const [busy,setBusy]=useState(false), [viewError,setViewError]=useState(false);
  const [savedResult,setSavedResult]=useState<GenerationResult|null>(null), [savePending,setSavePending]=useState(false), [saveFeedback,setSaveFeedback]=useState<string|null>(null);
  const [walkingRoutes,setWalkingRoutes]=useState(false), [trafficHeatmap,setTrafficHeatmap]=useState(false), [ventilationHeatmap,setVentilationHeatmap]=useState(false), [ventilationMetric,setVentilationMetric]=useState<VentilationMetric>("age_based_ach"), [ventilationOpacity,setVentilationOpacity]=useState(.56);
  const [ventilationControls,setVentilationControls]=useState<VentilationControls>({direction:null,airflow:true,wind:true,room:null});
  const [fixtureLoaded,setFixtureLoaded]=useState(false);
  const savePendingRef=useRef(false), loadedPlanId=useRef<string|null>(null);
  const [roadType,setRoadType]=useState("");
  const [approach,setApproach]=useState<"direct"|"prepared">("direct");
  const [directDimensions,setDirectDimensions]=useState<Dimensions>({width:"12",length:"10"});
  const [preparedDimensions,setPreparedDimensions]=useState<Dimensions>({width:"",length:""});
  const [prepared,setPrepared]=useState<{doc:LandDocument;result:SpatialResult}|null>(null);
  const [rooms,setRooms]=useState<RoomSelection[]|null>(null), [ratio,setRatio]=useState(""), [numericRatio,setNumericRatio]=useState(""), [budget,setBudget]=useState("");
  const restored=useRef(false);
  const [setupReady,setSetupReady]=useState(false);
  const generation=useGeneration(snapshot=>{
    const req=snapshot.request;
    const grouped=new Map<string,RoomSelection>();
    req.rooms.forEach(room=>{const old=grouped.get(room.room_type);grouped.set(room.room_type,{room_type:room.room_type,count:(old?.count ?? 0)+1,size:room.requested_size ?? null});});
    setRooms([...grouped.values()]);setBudget(String(req.budget_seconds));
    if(typeof req.aspect_ratio==="number") {setRatio("__numeric__");setNumericRatio(String(req.aspect_ratio));} else setRatio(req.aspect_ratio);
    const value={width:String(req.floor_limits.max_width/10),length:String(req.floor_limits.max_length/10)};
    if(snapshot.context) {dispatch({type:"restore",doc:snapshot.context.doc,result:snapshot.context.result});setPrepared(snapshot.context);setPreparedDimensions(value);setApproach("prepared");}
    else {setDirectDimensions(value);setApproach("direct");}
    setSettings(current=>({...current,mode:"2d"}));setMode("floor");
  });
  const job=generation.state;
  const displayedResult=savedResult ?? job.result;
  const heatmapAvailable=displayedResult ? trafficEvaluation(displayedResult).hasHeatmap : false;
  useEffect(()=>{setVentilationControls({direction:null,airflow:true,wind:true,room:null});},[displayedResult]);
  const generationActive=["submitting","queued","running","cancelling","retrieving"].includes(job.phase);
  const generationActiveRef=useRef(generationActive);generationActiveRef.current=generationActive;
  useEffect(()=>{window.dispatchEvent(new CustomEvent("fpg:generation-active",{detail:generationActive}));},[generationActive]);
  const submitted=job.phase!=="idle"?job.snapshot:null;
  const previousReview=useRef(false);
  const framedFloor=useRef<{approach:"direct"|"prepared";result:SpatialResult|null}|null>(null);
  useEffect(()=>{
    if(!container.current) return;
    try { viewport.current=new PlanViewport(container.current,sampleFloorPlan,settingsRef.current); } catch { setViewError(true); return; }
    return ()=>{ viewport.current?.dispose(); viewport.current=null; request.current?.abort(); };
  },[]);
  useEffect(()=>{
    const controller=new AbortController(); setConfigError(null);
    getConfiguration(controller.signal).then(c=>{setConfig(c);setRoadType(c.road_types[0]);}).catch((error:unknown)=>{if(!controller.signal.aborted) setConfigError(error instanceof Error?error.message:"Configuration unavailable.");});
    return ()=>controller.abort();
  },[configAttempt]);
  useEffect(()=>{
    if(!config) return;
    if(!restored.current) {
      restored.current=true;
      try {
        const value=JSON.parse(sessionStorage.getItem(setupKey) ?? "null") as Partial<{approach:"direct"|"prepared";directDimensions:Dimensions;preparedDimensions:Dimensions;rooms:RoomSelection[];ratio:string;numericRatio:string;budget:string;grid:boolean;projection:"orthographic"|"perspective";appearance:"light"|"dark"}>|null;
        if(value) {
          if(value.approach==="direct"||value.approach==="prepared") setApproach(value.approach);
          const dimensions=(candidate:unknown,fallback:Dimensions):Dimensions=>candidate&&typeof candidate==="object"&&typeof (candidate as Dimensions).width==="string"&&typeof (candidate as Dimensions).length==="string"&&(fromMeters((candidate as Dimensions).width)!==null||!(candidate as Dimensions).width.trim())&&(fromMeters((candidate as Dimensions).length)!==null||!(candidate as Dimensions).length.trim())?candidate as Dimensions:fallback;
          if(value.directDimensions)setDirectDimensions(dimensions(value.directDimensions,{width:"12",length:"10"}));
          if(value.preparedDimensions)setPreparedDimensions(dimensions(value.preparedDimensions,{width:"",length:""}));
          const validRooms=Array.isArray(value.rooms)&&value.rooms.every(room=>{const type=config.room_types.find(item=>item.room_type===room.room_type);return !!type&&Number.isInteger(room.count)&&room.count>=type.minimum&&room.count<=type.maximum&&(!room.size||type.sizes.some(size=>size.size===room.size));});
          if(validRooms)setRooms(value.rooms!);
          if(typeof value.ratio==="string"&&config.aspect_ratios.includes(value.ratio))setRatio(value.ratio);
          if(typeof value.numericRatio==="string"&&Number.isFinite(Number(value.numericRatio))&&config.aspect_ratio_values.some(item=>Math.abs(item-Number(value.numericRatio))<=1e-6))setNumericRatio(value.numericRatio);
          if(typeof value.budget==="string"&&Number.isFinite(Number(value.budget))&&Number(value.budget)>0&&Number(value.budget)<=Math.min(600,config.maximum_budget_seconds))setBudget(value.budget);
          if(typeof value.grid==="boolean"||value.projection==="orthographic"||value.projection==="perspective"||value.appearance==="light"||value.appearance==="dark")setSettings(current=>({...current,...(typeof value.grid==="boolean"?{grid:value.grid}:{}),...(value.projection==="orthographic"||value.projection==="perspective"?{projection:value.projection}:{}),...(value.appearance==="light"||value.appearance==="dark"?{appearance:value.appearance}:{})}));
        }
      } catch { try {sessionStorage.removeItem(setupKey);} catch { /* Session storage may be unavailable. */ } }
    }
    setRooms(current=>current ?? defaultRooms(config));
    setRatio(current=>current || config.aspect_ratios[0]);
    setBudget(current=>current || String(config.default_budget_seconds));
    setSetupReady(true);
  },[config]);
  useEffect(()=>{try{const stored=JSON.parse(sessionStorage.getItem(setupKey) ?? "null");const value=stored&&typeof stored==="object"&&!Array.isArray(stored)?stored:{};sessionStorage.setItem(setupKey,JSON.stringify({...value,appearance:settings.appearance}));}catch{/* Session storage is optional. */}},[settings.appearance]);
  useEffect(()=>{if(!setupReady)return;try{sessionStorage.setItem(setupKey,JSON.stringify({approach,directDimensions,preparedDimensions,rooms,ratio,numericRatio,budget,grid:settings.grid,projection:settings.projection,appearance:settings.appearance}));}catch{/* Session storage is optional. */}},[setupReady,approach,directDimensions,preparedDimensions,rooms,ratio,numericRatio,budget,settings.grid,settings.projection,settings.appearance]);
  const preparedValid=isPreparedCurrent(prepared,land.doc,land.result);
  const dimensions=approach==="direct"?directDimensions:preparedDimensions;
  const width=fromMeters(dimensions.width), length=fromMeters(dimensions.length);
  const maximum=preparedValid && prepared?{width:prepared.result.floor_width,length:prepared.result.floor_length}:undefined;
  const envelopeValid=width!==null && length!==null && (approach==="direct" || (!!maximum && width<=maximum.width && length<=maximum.length));
  let generationRequest: GenerationRequest|null=null, generationError:string|null=null;
  if(config) {
    try { generationRequest=buildGenerationRequest({approach,width:width ?? NaN,length:length ?? NaN,aspectRatio:ratio==="__numeric__"?(numericRatio.trim()?Number(numericRatio):NaN):ratio,rooms:rooms ?? [],budget:budget.trim()?Number(budget):NaN,...(approach==="prepared"?{spatialValid:preparedValid,maximum,placement:preparedValid?prepared?.result.placement:undefined}:{})},config); }
    catch(error) { generationError=error instanceof Error?error.message:"Configuration is invalid."; }
  }
  useEffect(()=>{
    const view=savedResult ? {width:savedResult.floor_plan.width,length:savedResult.floor_plan.length} : submitted ? {width:submitted.request.floor_limits.max_width,length:submitted.request.floor_limits.max_length} : envelopeValid && width!==null && length!==null ? {width,length}:null;
    viewport.current?.setEnvelope(view);
  },[approach,envelopeValid,width,length,prepared,preparedValid,submitted,savedResult]);
  useEffect(()=>{
    const final=(savedResult ?? job.result)?.floor_plan;
    const generation=job.jobId?{jobId:job.jobId,run:job.previewRun??job.run,stage:job.stage,selected:!!job.result||!!job.preview?.selected,final:!!job.result}:undefined;
    if(final) { viewport.current?.setPlan(final,final.placement,false,generation); if(savedResult) viewport.current?.frameContent(); }
    else if(job.preview) viewport.current?.setPlan(previewPlan(job.preview),job.preview.placement,true,generation);
    else viewport.current?.setPlan(null,undefined,false,generation);
  },[job.preview,job.previewRun,job.run,job.stage,job.jobId,job.result,savedResult]);
  useEffect(()=>{
    const result=savedResult ?? job.result;
    if(!result){viewport.current?.setAnalyticalPresentation(null);return;}
    const traffic=trafficEvaluation(result);
    const ventilation=ventilationEvaluation(result,ventilationControls.direction);
    viewport.current?.setAnalyticalPresentation({
      traffic:traffic.visualization,
      walkingRoutes:traffic.hasRoutes && walkingRoutes,
      heatmap:traffic.hasHeatmap && trafficHeatmap && !ventilationHeatmap,
      ventilation:ventilation.visualization ? {regions:ventilation.regions,transitions:ventilation.transitions,metric:ventilation.availableMetrics.includes(ventilationMetric)?ventilationMetric:ventilation.availableMetrics[0]??"quality",opacity:ventilationOpacity,visible:ventilationHeatmap&&ventilation.regions.length>0,visualization:ventilation.visualization,direction:ventilationControls.direction,airflow:ventilationControls.airflow,wind:ventilationControls.wind,selectedRoom:ventilationControls.room} : null,
    });
  },[job.result,savedResult,walkingRoutes,trafficHeatmap,ventilationHeatmap,ventilationMetric,ventilationOpacity,ventilationControls]);
  useEffect(()=>{
    const active=["submitting","queued","running","cancelling","retrieving"].includes(job.phase);
    const executionStarted=job.phase==="running"||job.phase==="cancelling"||job.phase==="retrieving";
    viewport.current?.setGenerationPresentation({active,animated:active&&job.phase==="running"&&job.connection==="connected",disconnected:active&&job.connection==="disconnected",hasPreview:!!job.preview,selected:!!job.result||!!job.preview?.selected,preparingFinal:job.phase==="retrieving",queued:job.phase==="queued",cancelling:job.phase==="cancelling",submitting:job.phase==="submitting",run:job.preview?.selected?job.previewRun:job.run,stage:job.stage,elapsed:executionStarted?job.displayElapsed:null,budget:job.snapshot?.request.budget_seconds??120,candidate:job.candidate});
  },[job]);
  const fixtureName=import.meta.env.DEV?new URLSearchParams(location.search).get("fixture"):null;
  useEffect(()=>{
    if(fixtureName===null)return;
    const controller=new AbortController();
    setMode("floor");
    if(generationActiveRef.current){setSaveFeedback("Finish the active generation before loading a fixture.");return;}
    void loadFixture(fixtureName,controller.signal).then(result=>{
      if(controller.signal.aborted)return;
      if(generationActiveRef.current)throw new Error("Finish the active generation before loading a fixture.");
      setSavedResult(result);setFixtureLoaded(true);setWalkingRoutes(false);setTrafficHeatmap(false);setVentilationHeatmap(false);setSettings(current=>({...current,mode:"2d"}));setMode("floor");setSaveFeedback(null);
    }).catch(error=>{if(!controller.signal.aborted)setSaveFeedback(error instanceof Error?error.message:"Fixture could not be loaded.");});
    return ()=>controller.abort();
  },[fixtureName]);
  useEffect(()=>{
    const id=(location.state as {savedPlanId?:unknown}|null)?.savedPlanId;
    if(typeof id!=="string"){loadedPlanId.current=null;return;}
    if(loadedPlanId.current===id)return;
    loadedPlanId.current=id;
    navigate(location.pathname,{replace:true,state:null});
    if(generationActiveRef.current){setSaveFeedback("Finish the active generation before loading a saved floor plan.");return;}
    void getSavedPlan(id).then(record=>{
      const result=record&&validSavedResult(record);
      if(!result)throw new Error("This saved floor plan is incompatible or unavailable.");
      setSavedResult(result);setFixtureLoaded(false);setWalkingRoutes(false);setTrafficHeatmap(false);setVentilationHeatmap(false);setSettings(current=>({...current,mode:"2d"}));setMode("floor");setSaveFeedback(null);
    }).catch(error=>setSaveFeedback(error instanceof Error?error.message:"Saved floor plan could not be loaded."));
  },[location.key,location.pathname,location.state,navigate,generationActive]);
  useEffect(()=>{
    viewport.current?.setLand({doc:land.doc,selectedVertex:land.selectedVertex,selectedEdge:land.selectedEdge,previewEdge:land.pickingRoad?(land.previewEdge ?? land.selectedEdge):land.previewEdge,result:land.review?land.result:null,editing:!land.review},land.pickingRoad,busy || !config || generationActive,{
      selectVertex:index=>dispatch({type:"select",index}),
      moveVertex:(index,point)=>{if(config)dispatch({type:"move",index,point,limits:config});},
      edge:(index,commit)=>{if(commit && index!==null) dispatch({type:"road",road:{boundary_edge_index:index,role:"main_entry",road_type:roadType}}); else dispatch({type:"preview",index});},
    },settings.appearance);
  },[land,config,busy,roadType,generationActive,settings.appearance]);
  useEffect(()=>{
    if(!land.pickingRoad)return;
    const cancel=(event:KeyboardEvent)=>{if(event.key==="Escape"){event.preventDefault();dispatch({type:"pick",active:false});}};
    window.addEventListener("keydown",cancel);
    return ()=>window.removeEventListener("keydown",cancel);
  },[land.pickingRoad]);
  useEffect(()=>{settingsRef.current=settings;},[settings]);
  useEffect(()=>{viewport.current?.setWorkspace(mode,settingsRef.current);},[mode]);
  useEffect(()=>{viewport.current?.setSettings(mode==="land"?{...settings,mode:"2d",projection:"orthographic"}:settings);},[settings,mode]);
  useEffect(()=>{ if(mode==="land" && land.review && !previousReview.current) viewport.current?.frameContent(); if(mode==="land") previousReview.current=land.review; },[land.review,mode]);
  useEffect(()=>{
    if(mode!=="floor") return;
    const result=approach==="prepared" && preparedValid ? prepared?.result ?? null : null;
    const previous=framedFloor.current;
    if(envelopeValid && (!previous || previous.approach!==approach || previous.result!==result)) { viewport.current?.frameContent(); framedFloor.current={approach,result}; }
  },[mode,approach,prepared,preparedValid,envelopeValid]);
  const update=(change:Partial<ViewSettings>)=>setSettings(current=>({...current,...change}));
  const updateAnalytics=(value:AnalyticsChange)=>{
    if(value.walkingRoutes!==undefined)setWalkingRoutes(value.walkingRoutes);
    if(value.heatmap!==undefined){setTrafficHeatmap(value.heatmap);if(value.heatmap)setVentilationHeatmap(false);}
    if(value.ventilationHeatmap!==undefined){setVentilationHeatmap(value.ventilationHeatmap);if(value.ventilationHeatmap)setTrafficHeatmap(false);}
    if(value.ventilationMetric!==undefined)setVentilationMetric(value.ventilationMetric);
    if(value.ventilationOpacity!==undefined)setVentilationOpacity(value.ventilationOpacity);
    if("direction" in value || "airflow" in value || "wind" in value || "room" in value) setVentilationControls(current=>({...current,...("direction" in value?{direction:value.direction ?? null}:{}),...(value.airflow!==undefined?{airflow:value.airflow}:{}),...(value.wind!==undefined?{wind:value.wind}:{}),...("room" in value?{room:value.room ?? null}:{})}));
  };
  const invalid=config?validateBoundary(land.doc.boundary,config):"Load spatial configuration to edit the land.";
  const road=land.doc.roads[0];
  const prepare=async()=>{
    if(request.current || !config || invalid || land.doc.roads.length!==1 || road?.role!=="main_entry" || !config.road_types.includes(road.road_type)) {
      if(!road || road.role!=="main_entry")dispatch({type:"feedback",message:"Place an entry road to determine the building front."});
      return;
    }
    const controller=new AbortController(), input=JSON.stringify(land.doc); request.current=controller; setBusy(true); dispatch({type:"feedback",message:null});
    try { const result=await prepareSpatial(land.doc,controller.signal); if(!controller.signal.aborted) dispatch({type:"result",result,input}); }
    catch(error) { if(!controller.signal.aborted) dispatch({type:"feedback",message:error instanceof Error?error.message:"Spatial preparation failed."}); }
    finally { if(request.current===controller) { request.current=null; if(!controller.signal.aborted) setBusy(false); } }
  };
  const startGeneration=()=>{
    if(!generationRequest || generationActive)return;
    setSavedResult(null);setFixtureLoaded(false);setWalkingRoutes(false);setTrafficHeatmap(false);setVentilationHeatmap(false);
    generation.start({request:generationRequest,...(approach==="prepared" && preparedValid && prepared?{context:prepared}:{})});
  };
  const usePreparedSpace=()=>{
    if(generationActive)return;
    if(!land.review || !land.result || land.doc.roads.length!==1 || land.doc.roads[0].role!=="main_entry" || !config?.road_types.includes(land.doc.roads[0].road_type)) {
      dispatch({type:"feedback",message:"Place an entry road to determine the building front."});
      return;
    }
    const next={doc:land.doc,result:land.result};
    generation.reset();
    setPrepared(next);
    setPreparedDimensions({width:String(next.result.floor_width/10),length:String(next.result.floor_length/10)});
    setApproach("prepared");
    setSavedResult(null);setFixtureLoaded(false);setWalkingRoutes(false);setTrafficHeatmap(false);setVentilationHeatmap(false);
    setSaveFeedback(null);
    setVentilationControls({direction:null,airflow:true,wind:true,room:null});
    setSettings(current=>({...current,mode:"2d"}));
    setMode("floor");
  };
  const saveCurrentPlan=async()=>{
    if(!job.result||savePendingRef.current)return;
    savePendingRef.current=true;setSavePending(true);setSaveFeedback(null);
    try { await savePlan(job.result);setSaveFeedback("Floor plan saved."); }
    catch { setSaveFeedback("Floor plan could not be saved. Check browser storage and try again."); }
    finally { savePendingRef.current=false;setSavePending(false); }
  };
  const changeRoad=(type:string)=>setRoadType(type);
  return <div className="workspace">
    <section className="workspace-viewport" data-canvas-appearance={settings.appearance} aria-label={mode==="land"?"Land viewport":"Floor plan viewport"}>
      <div ref={container} className="viewport-surface" />
      {viewError && <p className="viewport-error" role="alert">The visualization could not start. Check that WebGL is available in your browser.</p>}
      <div className="workspace-controls" role="group" aria-label="Workspace mode"><button type="button" aria-pressed={mode==="land"} onClick={()=>setMode("land")}>Land</button><button type="button" aria-pressed={mode==="floor"} onClick={()=>setMode("floor")}>Floor Plan</button></div>
      <div className="viewport-controls" role="group" aria-label="Canvas controls">
        <button type="button" title={`Switch canvas to ${settings.appearance==="light"?"dark":"light"} appearance`} aria-label={`Switch canvas to ${settings.appearance==="light"?"dark":"light"} appearance`} onClick={()=>update({appearance:settings.appearance==="light"?"dark":"light"})}>
          {settings.appearance==="light"?<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20.2 15.3A8.5 8.5 0 0 1 8.7 3.8 8.5 8.5 0 1 0 20.2 15.3Z" /></svg>:<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>}
        </button>
        {mode==="floor" && <button type="button" title={`Switch to ${settings.mode==="2d"?"3D":"2D"} view`} aria-label={`Switch to ${settings.mode==="2d"?"3D":"2D"} view`} onClick={()=>update({mode:settings.mode==="2d"?"3d":"2d"})}>
          {settings.mode==="2d"?<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.5 7.5 7.5 4.2 7.5-4.2M12 11.7V21"/></svg>:<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5.5 12 3l8 2.5v12L12 21l-8-3.5v-12Z"/><path d="M4 5.5 12 9l8-3.5M12 9v12"/></svg>}
        </button>}
        <span className="toolbar-separator" aria-hidden="true" />
        <button type="button" title="Fit view" aria-label="Fit view" onClick={()=>viewport.current?.frameContent()}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 8l6-5m12 5-6-5M3 16l6 5m12-5-6 5"/></svg></button>
        <span className="toolbar-separator" aria-hidden="true" />
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={()=>viewport.current?.zoom(1.25)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={()=>viewport.current?.zoom(.8)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
      </div>
      {mode==="land"&&<div className="north-indicator" aria-hidden="true"><span>N</span><svg viewBox="0 0 24 32"><path d="M12 2 3 21l9-4 9 4L12 2Z"/><path d="M12 30V9"/></svg></div>}
      {mode==="floor"&&trafficHeatmap&&!ventilationHeatmap&&heatmapAvailable&&<div className="heatmap-legend" role="img" aria-label="Traffic heatmap scale: low traffic to high traffic"><span>Low traffic</span><span className="heatmap-gradient"/><span>High traffic</span></div>}
      {mode==="floor"&&displayedResult&&((settings.mode==="2d"&&ventilationHeatmap)||(!!ventilationControls.direction&&ventilationControls.airflow))&&<VentilationLegend result={displayedResult} metric={ventilationMetric} direction={ventilationControls.direction} showHeatmap={settings.mode==="2d"&&ventilationHeatmap} showAirflow={!!ventilationControls.direction&&ventilationControls.airflow}/>}
      <p className="viewport-caption">{mode==="land"?(land.review?"Spatial review - scroll to zoom":land.pickingRoad?"Click a boundary edge to place the road - Esc to cancel":"Drag a vertex to edit - drag empty space to pan"):job.result||savedResult?"Selected floor plan":job.preview?"Provisional floor plan - may change":settings.mode==="2d"?"Floor envelope - drag to pan":"Floor envelope - drag to orbit"}</p>
    </section>
    <aside className={mode==="land"||job.phase==="idle"?"workspace-panel workspace-panel-fixed":"workspace-panel"} aria-labelledby="properties-title">
      {mode==="floor" ? job.phase!=="idle" && !savedResult ? <JobPanel state={job} settings={settings} update={update} cancel={generation.cancel} reconcile={generation.reconcile} retryResult={generation.retryResult} reset={()=>{setWalkingRoutes(false);setTrafficHeatmap(false);setVentilationHeatmap(false);generation.reset();}} onSave={()=>void saveCurrentPlan()} savePending={savePending} saveFeedback={saveFeedback} walkingRoutes={walkingRoutes} trafficHeatmap={trafficHeatmap} ventilationHeatmap={ventilationHeatmap} ventilationMetric={ventilationMetric} ventilationOpacity={ventilationOpacity} ventilationControls={ventilationControls} updateAnalytics={updateAnalytics}/> : savedResult ? <SavedResultPanel result={savedResult} settings={settings} update={update} feedback={saveFeedback} fixture={fixtureLoaded} walkingRoutes={walkingRoutes} trafficHeatmap={trafficHeatmap} ventilationHeatmap={ventilationHeatmap} ventilationMetric={ventilationMetric} ventilationOpacity={ventilationOpacity} ventilationControls={ventilationControls} updateAnalytics={updateAnalytics} onReturn={()=>{setSavedResult(null);setFixtureLoaded(false);setWalkingRoutes(false);setTrafficHeatmap(false);setVentilationHeatmap(false);generation.reset();if(fixtureName!==null)navigate(location.pathname,{replace:true});}}/> : <GenerationPanel start={startGeneration} submissionError={saveFeedback ?? job.error} config={config} configError={configError} retry={()=>setConfigAttempt(n=>n+1)} approach={approach} setApproach={setApproach} dimensions={dimensions} setDimensions={approach==="direct"?setDirectDimensions:setPreparedDimensions} preparedAvailable={!!prepared} preparedValid={preparedValid} maximum={maximum} openLand={()=>setMode("land")} rooms={rooms ?? []} setRooms={setRooms} ratio={ratio} setRatio={setRatio} numericRatio={numericRatio} setNumericRatio={setNumericRatio} budget={budget} setBudget={setBudget} error={generationError} result={generationRequest} grid={settings.grid} setGrid={grid=>update({grid})} projection={settings.projection} setProjection={projection=>update({projection})} is3d={settings.mode==="3d"}/>
      : <div className="land-panel">
        <div className="panel-heading"><h2 id="properties-title">{land.review?"Spatial review":"Land properties"}</h2></div>
        <div className="land-scroll">
          {!config && <div className={`land-message${configError?"":" land-message-info"}`} role={configError?"alert":"status"}>{configError ?? "Loading spatial configuration\u2026"}{configError && <button type="button" className="secondary-button" onClick={()=>setConfigAttempt(n=>n+1)}>Retry</button>}</div>}
          {land.review && land.result ? <>
            <dl className="summary-list review-summary">
              <div><dt>Land area</dt><dd>{(area(land.doc.boundary)/100).toFixed(1)} m²</dd></div>
              <div><dt>Buildable area</dt><dd>{(area(land.result.buildable_boundary)/100).toFixed(1)} m²</dd></div>
              <div className="summary-usable"><dt>Usable area</dt><dd>{(area(land.result.usable_boundary)/100).toFixed(1)} m²</dd></div>
              <div><dt>Available width</dt><dd>{(land.result.floor_width/10).toFixed(1)} m</dd></div>
              <div><dt>Available length</dt><dd>{(land.result.floor_length/10).toFixed(1)} m</dd></div>
              <div><dt>Width alignment</dt><dd>{label(land.result.floor_width_alignment)}</dd></div>
            </dl>
            <p className="land-hint review-note">Setbacks are not included in this result.</p>
          </>
          : <fieldset className="land-form" disabled={!config || busy || generationActive}>
            <section className="settings-group"><h3 className="group-title">Boundary</h3><p className="land-stat"><span>Land area</span><strong>{(area(land.doc.boundary)/100).toFixed(1)} <small>m²</small></strong></p>
              <form className="area-form" onSubmit={e=>{e.preventDefault(); const value=Number(new FormData(e.currentTarget).get("area")); if(config)dispatch({type:"area",target:value*100,limits:config});}}><label className="setting-field">Target area (m²)<input name="area" type="number" min="0.01" step="any" placeholder={(area(land.doc.boundary)/100).toFixed(1)} required /></label><button type="submit" className="secondary-button">Apply</button></form>
              <div className="vertex-picker"><label className="visually-hidden" htmlFor="land-vertex">Selected vertex</label><select id="land-vertex" value={land.selectedVertex ?? ""} onChange={e=>{if(e.target.value!=="")dispatch({type:"select",index:Number(e.target.value)});}}><option value="">Select a vertex</option>{land.doc.boundary.map((_,i)=><option key={i} value={i}>Vertex {i+1}</option>)}</select><button type="button" className="icon-button" title="Add vertex" aria-label="Add vertex" onClick={()=>config&&dispatch({type:"add",limits:config})}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" className="icon-button destructive-button" title="Remove selected vertex" aria-label="Remove selected vertex" disabled={land.selectedVertex===null || land.doc.boundary.length<=3} onClick={()=>config&&dispatch({type:"remove",limits:config})}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 7h14M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button></div>
              {land.selectedVertex!==null && <form className="vertex-form" key={`${land.selectedVertex}-${land.doc.boundary[land.selectedVertex].x}-${land.doc.boundary[land.selectedVertex].y}`} onSubmit={e=>{e.preventDefault(); const values=new FormData(e.currentTarget); if(config)dispatch({type:"move",index:land.selectedVertex!,point:{x:Number(values.get("x"))*10,y:Number(values.get("y"))*10},limits:config});}}><div className="coordinate-row"><label>X (m)<input name="x" type="number" step="any" defaultValue={land.doc.boundary[land.selectedVertex].x/10} required /></label><label>Y (m)<input name="y" type="number" step="any" defaultValue={land.doc.boundary[land.selectedVertex].y/10} required /></label><button type="submit" className="icon-button" title="Apply coordinates" aria-label="Apply coordinates"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></button></div></form>}
            </section>
            <section className="settings-group"><h3 className="group-title">Entry road</h3><div className="road-tabs" role="radiogroup" aria-label="Road type">{config?.road_types.map(type=><label key={type}><input type="radio" name="road-type" value={type} checked={roadType===type} onChange={()=>changeRoad(type)}/><span>{label(type)}</span></label>)}</div>
              <button type="button" className={`secondary-button place-road${land.pickingRoad?" is-active":""}`} aria-pressed={land.pickingRoad} onClick={()=>dispatch({type:"pick",active:!land.pickingRoad})}>{land.pickingRoad?"Cancel placement":road?"Place road again":"Place road"}</button>
            </section>
            <label className="setting-row land-grid">Grid<input type="checkbox" checked={settings.grid} onChange={e=>update({grid:e.target.checked})}/></label>
            {invalid && <p className="land-message" role="alert">{invalid}</p>}
          </fieldset>}
          {busy && <p className="land-message land-message-info" role="status">Finding buildable space\u2026</p>}{land.feedback && <p className="land-message" role="alert">{land.feedback}</p>}
        </div>
        <footer className="land-footer">
          {land.review && land.result ? <div className="review-actions">
            <button type="button" className="primary-button" disabled={generationActive} onClick={usePreparedSpace}>Use prepared space</button>
            <button type="button" className="secondary-button review-back" disabled={generationActive} onClick={()=>dispatch({type:"edit"})}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m14 5-7 7 7 7M7 12h12"/></svg>Return to land editing</button>
          </div> : <>{(!road || road.role!=="main_entry")&&<p className="land-message land-message-info">Place an entry road to determine the building front.</p>}<button type="button" className="primary-button" disabled={!!invalid || land.doc.roads.length!==1 || road?.role!=="main_entry" || busy || generationActive} onClick={()=>void prepare()}>{busy?"Finding buildable space…":"Find buildable space"}</button></>}
        </footer>
      </div>}
    </aside>
  </div>;
}
