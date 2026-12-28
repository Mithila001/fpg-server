import { useState } from "react";
import type { GenerationResult } from "./job-types";
import { trafficEvaluation } from "./traffic-evaluation";
import { ventilationEvaluation, ventilationRoomInspection, windDirectionLabel, type VentilationMetric } from "./ventilation-evaluation";
import { roomDisplayName } from "../visualization/colors";

export type VentilationControls = { direction: string | null; airflow: boolean; wind: boolean; room: string | null };
export type AnalyticsChange = { walkingRoutes?: boolean; heatmap?: boolean; ventilationHeatmap?: boolean; ventilationMetric?: VentilationMetric; ventilationOpacity?: number; direction?: string | null; airflow?: boolean; wind?: boolean; room?: string | null };

export function ScoreSummary({ result }: { result: GenerationResult }) {
  const evaluation = trafficEvaluation(result);
  const ventilation = ventilationEvaluation(result);
  return <div className="final-scores">
    <div className="overall-ring" role="img" aria-label={`Overall score ${result.score.toFixed(1)} out of 100`}><svg viewBox="0 0 100 100" aria-hidden="true"><circle className="score-track" cx="50" cy="50" r="43"/><circle className="score-progress" cx="50" cy="50" r="43" pathLength="100" style={{ strokeDasharray: `${Math.max(0, Math.min(100, result.score))} 100` }}/></svg><span><strong>{result.score.toFixed(1)}</strong><small>Overall</small></span></div>
    <div className="analytical-scores">{[{ label: "Movement", full: "Movement efficiency", value: evaluation.score }, { label: "Ventilation", full: "Natural ventilation", value: ventilation.score }].map(item => <div className="analytical-score" key={item.label}><div><span>{item.label}</span><strong>{item.value === null ? "—" : item.value.toFixed(1)}</strong></div><div className="score-track" role="progressbar" aria-label={item.full} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.value ?? undefined}><span style={{ width: `${Math.max(0, Math.min(100, item.value ?? 0))}%` }}/></div></div>)}</div>
  </div>;
}

const directions = ["back_left", "back", "back_right", "left", null, "right", "front_left", "front", "front_right"] as const;
const directionsShort: Record<string, string> = { back_left: "NW", back: "N", back_right: "NE", left: "W", right: "E", front_left: "SW", front: "S", front_right: "SE" };
const arrows: Record<string, number> = { back_left: 45, back: 90, back_right: 135, left: 0, right: 180, front_left: 315, front: 270, front_right: 225 };
const icon = (type: string) => {
  const paths: Record<string, string> = { routes: "M5 19c4 0 2-14 7-14s3 14 7 14M5 19h3m8 0h3", traffic: "M7 20l-2-7 2-2 2 2-1 4m5 3-1-9 2-2 2 2v9m4 0-1-6 2-1 2 2v5", wind: "M3 8h12a3 3 0 1 0-3-3M2 12h17a3 3 0 1 1-3 3M4 16h7", labels: "M4 5h16M4 10h10M4 15h13M4 20h8", dimensions: "M4 20 20 4M5 15l4 4m0-8 4 4m0-8 4 4", grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", room: "M4 20V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v15M2 20h20M8 9h8M8 13h8", sofa: "M4 12V9a2 2 0 0 1 4 0v2h8V9a2 2 0 0 1 4 0v3a2 2 0 0 1 2 2v4h-2v-2H4v2H2v-4a2 2 0 0 1 2-2", bed: "M3 19V6m0 9h18v4M3 10h5a3 3 0 0 1 3 3v2M21 19V9a2 2 0 0 0-2-2h-6a2 2 0 0 0-2 2v4", bath: "M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM5 12V7a3 3 0 0 1 6 0v1M7 20v2m10-2v2", kitchen: "M4 10h16l-1 9H5zM7 10V5m5 5V3m5 7V5", dining: "M4 3v7m-2-7v5a2 2 0 0 0 4 0V3m-2 7v11m12-18v18m0-18c3 2 4 5 4 8h-4" };
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d={paths[type] ?? paths.room}/></svg>;
};

export function EvaluationPanel({ result, walkingRoutes, heatmap, ventilationHeatmap, ventilationMetric, ventilationOpacity, ventilationControls, onChange }: {
  result: GenerationResult; walkingRoutes: boolean; heatmap: boolean; ventilationHeatmap: boolean; ventilationMetric: VentilationMetric; ventilationOpacity: number; ventilationControls: VentilationControls; onChange: (value: AnalyticsChange) => void;
}) {
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const evaluation = trafficEvaluation(result);
  const ventilation = ventilationEvaluation(result, ventilationControls.direction);
  const nodes = ventilation.visualization?.analysis?.nodes ?? [];
  const eligibleIds = new Set(ventilation.regions.map(region => nodes.find(node => node.id === region.id)?.room_id).filter(Boolean));
  const rooms = result.floor_plan.rooms.filter(room => eligibleIds.has(room.id));
  const selectedRoom = rooms.find(room => room.id === ventilationControls.room);
  const inspection = selectedRoom ? ventilationRoomInspection(result, selectedRoom.id, ventilationControls.direction) : null;
  const format = (value: number | null, suffix = "") => value === null ? "—" : `${value.toFixed(1)}${suffix}`;
  const heatmapMetrics: VentilationMetric[] = ["age_based_ach", "direct_outdoor_ach"];
  const availableHeatmapMetrics = heatmapMetrics.filter(metric => ventilation.availableMetrics.includes(metric));
  const selectedMetric = availableHeatmapMetrics.includes(ventilationMetric) ? ventilationMetric : availableHeatmapMetrics[0] ?? "age_based_ach";
  const scenarios = directions.map(id => ({ id, data: id ? ventilation.directions.find(item => item.id === id) ?? null : null }));
  const expanded = inspectionOpen;
  const compass = <WindCompass scenarios={scenarios} direction={ventilationControls.direction} onSelect={direction => onChange({ direction })}/>;
  return <section className="final-evaluation" aria-label="Visualization controls">
    <section className="result-section visualization-section"><h3>Visualization</h3><div className="visualization-buttons">
      <button type="button" aria-pressed={walkingRoutes} disabled={!evaluation.hasRoutes} onClick={() => onChange({ walkingRoutes: !walkingRoutes })}>{icon("routes")}<span>Routes</span></button>
      <button type="button" aria-pressed={heatmap} disabled={!evaluation.hasHeatmap} onClick={() => onChange({ heatmap: !heatmap, ...(heatmap ? {} : { ventilationHeatmap: false }) })}>{icon("traffic")}<span>Traffic</span></button>
      <button type="button" aria-pressed={ventilationHeatmap} disabled={!availableHeatmapMetrics.length && !ventilationHeatmap} onClick={() => onChange({ ventilationHeatmap: !ventilationHeatmap, ...(ventilationHeatmap ? {} : { heatmap: false }) })}>{icon("wind")}<span>Ventilation</span></button>
    </div></section>
    {ventilationHeatmap && <section className="result-section contextual-ventilation"><div className="compass-and-controls">
      {compass}
      <div className="compass-details"><span>Wind direction</span><strong>{ventilationControls.direction ? windDirectionLabel(ventilationControls.direction) : "All directions"}</strong>
        {ventilationControls.direction && <><button type="button" aria-pressed={ventilationControls.airflow} onClick={() => onChange({ airflow: !ventilationControls.airflow })}>Airflow</button><button type="button" aria-pressed={ventilationControls.wind} onClick={() => onChange({ wind: !ventilationControls.wind })}>Wind</button></>}
      </div>
    </div>
      {availableHeatmapMetrics.length > 0 && <label className="result-setting">Metric<div className="segmented-control">{availableHeatmapMetrics.map(metric => <button type="button" key={metric} aria-pressed={selectedMetric === metric} onClick={() => onChange({ ventilationMetric: metric })}>{metric === "age_based_ach" ? "Age-based ACH" : "Direct outdoor ACH"}</button>)}</div></label>}
      <label className="result-slider"><span>Opacity</span><strong>{Math.round(ventilationOpacity * 100)}%</strong><input type="range" min="25" max="90" step="5" value={Math.round(ventilationOpacity * 100)} onChange={event => onChange({ ventilationOpacity: Number(event.target.value) / 100 })}/></label>
      {ventilationControls.direction && ventilation.score !== null && <p className="directional-score">Directional ventilation score: {ventilation.score.toFixed(1)}</p>}
    </section>}
    {rooms.length > 0 && <section className="result-section room-inspection"><button className="inspect-toggle" type="button" aria-expanded={expanded} onClick={() => setInspectionOpen(!expanded)}>{icon("room")}<span>Inspect room</span><span className="inspect-chevron" aria-hidden="true"/></button>
      {expanded && <div className="inspection-content">
        {!ventilationHeatmap && <div className="compass-and-controls inspection-compass">{compass}<div className="compass-details"><span>Wind direction</span><strong>{ventilationControls.direction ? windDirectionLabel(ventilationControls.direction) : "All directions"}</strong>
          {ventilationControls.direction && <><button type="button" aria-pressed={ventilationControls.airflow} onClick={() => onChange({ airflow: !ventilationControls.airflow })}>Airflow</button><button type="button" aria-pressed={ventilationControls.wind} onClick={() => onChange({ wind: !ventilationControls.wind })}>Wind</button></>}
        </div></div>}
        <div className="room-grid">{rooms.map(room => { const type = room.room_type.toLowerCase(); const roomIcon = type.includes("living") ? "sofa" : type.includes("bed") ? "bed" : type.includes("bath") ? "bath" : type.includes("kitchen") ? "kitchen" : type.includes("dining") ? "dining" : "room"; const name = roomDisplayName(room.name, room.room_type); return <button key={room.id} type="button" aria-pressed={selectedRoom?.id === room.id} onClick={() => onChange({ room: selectedRoom?.id === room.id ? null : room.id })}>{icon(roomIcon)}<span>{name}</span></button>; })}</div>
        {selectedRoom && inspection && <div className="room-metrics"><div className="room-metric-heading"><h4>{roomDisplayName(selectedRoom.name, selectedRoom.room_type)}</h4><button type="button" onClick={() => onChange({ room: null })}>Clear</button></div><div className="room-metric-grid"><div><span>Ventilation quality</span><strong>{format(inspection.values.quality, " / 100")}</strong></div><div><span>Age-based ACH</span><strong>{format(inspection.values.age_based_ach, " ACH")}</strong></div><div><span>Total ACH</span><strong>{format(inspection.values.total_ach, " ACH")}</strong></div><div><span>Direct outdoor ACH</span><strong>{format(inspection.values.direct_outdoor_ach, " ACH")}</strong></div>{!ventilationControls.direction && <><div><span>Reliability</span><strong>{format(inspection.values.reliability, " / 100")}</strong></div><div><span>Weakest direction</span><strong>{inspection.weakest ? windDirectionLabel(inspection.weakest) : "—"}</strong></div></>}</div>{inspection.status && <p>{inspection.status.replaceAll("_", " ")}</p>}</div>}
      </div>}
    </section>}
  </section>;
}

function WindCompass({ scenarios, direction, onSelect }: { scenarios: { id: string | null; data: { weight: number | null } | null }[]; direction: string | null; onSelect: (direction: string | null) => void }) {
  return <div className="wind-compass" role="group" aria-label="Wind direction"><div className="compass-circle"/><svg className="compass-connectors" viewBox="0 0 138 138" aria-hidden="true"><path d="M21 21 69 21 117 21 117 69 117 117 69 117 21 117 21 69Z"/></svg><div className="compass-grid">{scenarios.map(({ id, data }) => <button key={id ?? "all"} type="button" disabled={!!id && !data} aria-label={id ? `Wind from ${windDirectionLabel(id)} (${directionsShort[id] ?? id})` : "All wind directions"} aria-pressed={direction === id} title={data?.weight !== null && data?.weight !== undefined ? `${windDirectionLabel(id!)} · ${(data.weight * 100).toFixed(1)}%` : undefined} onClick={() => onSelect(id)}>{id ? <><svg className="compass-arrow-svg" viewBox="0 0 24 24" style={{ transform: `rotate(${arrows[id] ?? 90}deg)` }} aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg><span>{directionsShort[id] ?? windDirectionLabel(id)}</span></> : <>{icon("wind")}<span>All</span></>}</button>)}</div></div>;
}
