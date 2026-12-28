import { area } from "../land/geometry";
import type { ViewSettings } from "../visualization/plan-viewport";
import type { GenerationResult } from "./job-types";
import { EvaluationPanel, ScoreSummary, type AnalyticsChange, type VentilationControls } from "./EvaluationPanel";
import type { VentilationMetric } from "./ventilation-evaluation";
import { calculatePlanDimensions } from "../visualization/plan-dimensions";

export function FinalResultPanel({ result, settings, update, feedback, save, savePending, onReturn, walkingRoutes, trafficHeatmap, ventilationHeatmap, ventilationMetric, ventilationOpacity, ventilationControls, updateAnalytics }: {
  result: GenerationResult; settings: ViewSettings; update: (value: Partial<ViewSettings>) => void; feedback?: string | null; save?: () => void; savePending?: boolean; onReturn: () => void;
  walkingRoutes: boolean; trafficHeatmap: boolean; ventilationHeatmap: boolean; ventilationMetric: VentilationMetric; ventilationOpacity: number; ventilationControls: VentilationControls; updateAnalytics: (value: AnalyticsChange) => void;
}) {
  const dimensions = calculatePlanDimensions(result.floor_plan);
  const properties = [
    ["Dimensions", `${((dimensions[0]?.length ?? 0) / 10).toFixed(1)} × ${((dimensions[1]?.length ?? 0) / 10).toFixed(1)} m`],
    ["Floor area", `${(area(result.floor_plan.boundary) / 100).toFixed(1)} m²`],
    ["Rooms", String(result.floor_plan.rooms.length)],
    ...(Number.isFinite(result.duration_seconds) && result.duration_seconds > 0 ? [["Duration", `${result.duration_seconds.toFixed(1)} s`]] : []),
  ];
  return <div className="final-result-panel">
    <header className="final-result-header"><h2 id="properties-title">Floor plan</h2>{save && <button className="icon-button final-save" type="button" title="Save floor plan" aria-label="Save floor plan" disabled={savePending} onClick={save}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3h12l4 4v14H3V3zM7 3v6h10V3M7 21v-7h10v7"/></svg></button>}</header>
    <div className="final-result-scroll">
      <ScoreSummary result={result}/>
      <div className="result-properties">{properties.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      {result.warnings.length > 0 && <div className="result-warning" role="status"><strong>Warnings</strong><ul>{result.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></div>}
      {feedback && <p className="final-feedback" role="status">{feedback}</p>}
      <EvaluationPanel result={result} walkingRoutes={walkingRoutes} heatmap={trafficHeatmap} ventilationHeatmap={ventilationHeatmap} ventilationMetric={ventilationMetric} ventilationOpacity={ventilationOpacity} ventilationControls={ventilationControls} onChange={updateAnalytics}/>
      <section className="result-section display-section"><h3>Display</h3><div className="display-buttons">
        <button type="button" aria-pressed={settings.labels} onClick={() => update({ labels: !settings.labels })}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16M4 10h10M4 15h13M4 20h8"/></svg><span>Labels</span></button>
        <button type="button" aria-pressed={settings.dimensions} onClick={() => update({ dimensions: !settings.dimensions })}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20 20 4M5 15l4 4m0-8 4 4m0-8 4 4"/></svg><span>Dimensions</span></button>
        <button type="button" aria-pressed={settings.grid} onClick={() => update({ grid: !settings.grid })}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/></svg><span>Grid</span></button>
      </div>
        {settings.mode === "3d" && <label className="result-setting">Projection<div className="segmented-control">{(["orthographic", "perspective"] as const).map(value => <button type="button" key={value} aria-pressed={settings.projection === value} onClick={() => update({ projection: value })}>{value === "orthographic" ? "Orthographic" : "Perspective"}</button>)}</div></label>}
        {settings.mode === "3d" && <label className="result-slider"><span>Wall height</span><strong>{(settings.wallHeight / 10).toFixed(1)} m</strong><input type="range" min="5" max="40" value={settings.wallHeight} onChange={event => update({ wallHeight: Number(event.target.value) })}/></label>}
      </section>
    </div>
    <footer className="final-result-footer"><button type="button" className="primary-button" onClick={onReturn}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m14 5-7 7 7 7M7 12h14"/></svg><span>Edit configuration</span></button></footer>
  </div>;
}
