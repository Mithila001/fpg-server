import type { GenerationState } from "./job-state";
import { area } from "../land/geometry";
import type { ViewSettings } from "../visualization/plan-viewport";
import { EvaluationPanel, type AnalyticsChange, type VentilationControls } from "./EvaluationPanel";
import type { VentilationMetric } from "./ventilation-evaluation";

const stages:Record<string,string>={run_started:"Starting a solution",requirements_preprocessing:"Preparing requirements",solver_attempt:"Exploring layouts",initial_geometry:"Exploring layouts",refinement:"Refining geometry",refined_geometry:"Refining geometry",post_processed_geometry:"Completing the floor plan",openings_geometry:"Adding openings",architectural_evaluation:"Evaluating quality",run_outcome:"Reviewing a solution",quality_assessment:"Evaluating quality",additional_run:"Attempting another solution",finished:"Finalizing the selected result",selected_floor_plan:"Finalizing the selected result"};
const outcomes:Record<string,string>={target_reached:"Target quality reached",acceptable_fallback:"Acceptable fallback selected",budget_exhausted:"Time budget exhausted",cancelled:"Cancelled",shutdown:"Server shut down",error:"Generation failed"};
const statuses = {
  idle: ["Generation", "info"],
  submitting: ["Starting generation", "info"],
  queued: ["Waiting in queue", "warning"],
  running: ["Generating floor plan", "info"],
  cancelling: ["Cancellation requested", "warning"],
  retrieving: ["Preparing final model", "info"],
  completed: ["Floor plan ready", "success"],
  unsuccessful: ["No plan selected", "warning"],
  failed: ["Generation failed", "error"],
  cancelled: ["Generation cancelled", "warning"],
  result_error: ["Result unavailable", "error"],
  unavailable: ["Job unavailable", "error"],
} as const satisfies Record<GenerationState["phase"], readonly [string, string]>;

export function JobPanel({state,settings,update,cancel,reconcile,retryResult,reset,onSave,savePending,saveFeedback,walkingRoutes,trafficHeatmap,ventilationHeatmap,ventilationMetric,ventilationOpacity,ventilationControls,updateAnalytics}:{state:GenerationState;settings:ViewSettings;update:(value:Partial<ViewSettings>)=>void;cancel:()=>void;reconcile:()=>void;retryResult:()=>void;reset:()=>void;onSave?:()=>void;savePending?:boolean;saveFeedback?:string|null;walkingRoutes:boolean;trafficHeatmap:boolean;ventilationHeatmap:boolean;ventilationMetric:VentilationMetric;ventilationOpacity:number;ventilationControls:VentilationControls;updateAnalytics:(value:AnalyticsChange)=>void}) {
  const { phase, result, run, assessment } = state;
  const active = ["submitting", "queued", "running", "cancelling", "retrieving"].includes(phase);
  const disconnected = active && state.connection === "disconnected";
  const budget = state.snapshot?.request.budget_seconds;
  const elapsed = phase === "queued" || phase === "submitting" ? null : state.elapsed;
  const [heading, tone] = statuses[phase];
  const termination = result?.termination ?? state.termination;
  const outcome = termination && outcomes[termination];
  const detail = phase === "queued" ? "Execution time starts when the job leaves the queue."
    : phase === "cancelling" ? "Waiting for confirmation from the server."
    : phase === "running" && state.stage ? stages[state.stage]
    : !active && outcome && outcome !== heading && termination !== "cancelled" ? outcome : null;

  return <div className="job-panel">
    <div className="job-status" data-tone={tone}>
      <div className="panel-heading-row">
        <div role="status">
          <h2 id="properties-title">{heading}</h2>
          {detail && !(tone === "error" && state.error) && <p className={termination === "acceptable_fallback" ? "job-fallback" : undefined}>{detail}</p>}
        </div>
        {result && <button className="icon-button" type="button" title="Save floor plan" aria-label="Save floor plan" disabled={savePending} onClick={onSave}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3h12l4 4v14H3V3zM7 3v6h10V3M7 21v-7h10v7"/></svg></button>}
      </div>
      {tone === "error" && state.error && <p role="alert">{state.error}</p>}
      {saveFeedback && <p role="status">{saveFeedback}</p>}
    </div>

    {disconnected && <div className="land-message land-message-stale job-notice">
      <p role="status">{state.error ?? "Live updates are disconnected. The job may still be running."}</p>
      <button type="button" className="secondary-button" onClick={reconcile}>Check status</button>
    </div>}
    {state.error && !disconnected && tone !== "error" && <p className="land-message" role="alert">{state.error}</p>}

    {active && (budget !== undefined || elapsed !== null || run !== null || assessment) && <dl className="summary-list job-metrics">
      {(budget !== undefined || elapsed !== null) && <div className="job-time">
        <dt>{elapsed === null ? "Time budget" : "Execution time"}</dt>
        <dd>{elapsed !== null && `${elapsed.toFixed(1)} s`}{budget !== undefined && (elapsed === null ? `${budget} s` : <span> / {budget} s</span>)}</dd>
        {budget !== undefined && elapsed !== null && <dd className="job-budget-track"><progress aria-label="Execution time used" max={budget} value={elapsed} /></dd>}
      </div>}
      {run !== null && <div><dt>Current run</dt><dd>{run}</dd></div>}
      {assessment && <div><dt>Latest assessment{assessment.run !== null ? ` · run ${assessment.run}` : ""}</dt><dd>{assessment.score.toFixed(1)}</dd></div>}
    </dl>}
    {state.preview && !result && <p className="job-preview-note">Provisional geometry may be from an earlier attempt.</p>}

    {result && <>
      <dl className="summary-list job-metrics">
        <div><dt>Overall score</dt><dd>{result.score.toFixed(1)}</dd></div>
        <div><dt>Duration</dt><dd>{result.duration_seconds.toFixed(1)} s</dd></div>
        <div><dt>Floor dimensions</dt><dd>{(result.floor_plan.width/10).toFixed(1)} × {(result.floor_plan.length/10).toFixed(1)} m</dd></div>
        <div><dt>Floor area</dt><dd>{(area(result.floor_plan.boundary)/100).toFixed(1)} m²</dd></div>
      </dl>
      {result.warnings.length > 0 && <div className="land-message land-message-stale job-notice">
        <h3>Warnings</h3>
        <ul>{result.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
      </div>}
      <EvaluationPanel result={result} walkingRoutes={walkingRoutes} heatmap={trafficHeatmap} ventilationHeatmap={ventilationHeatmap} ventilationMetric={ventilationMetric} ventilationOpacity={ventilationOpacity} ventilationControls={ventilationControls} onChange={updateAnalytics}/>
    </>}

    {(phase === "queued" || phase === "running") && <button className="secondary-button job-cancel" type="button" onClick={cancel}>Cancel generation</button>}
    {!active && <div className="job-actions">
      {phase === "result_error" && <button className="secondary-button" type="button" onClick={retryResult}>Retry result retrieval</button>}
      <button className="secondary-button" type="button" onClick={reset}>Return to configuration</button>
    </div>}

    <details className="job-display">
      <summary>Display settings</summary>
      <div className="settings-group">
        <label className="setting-row">Room labels<input type="checkbox" checked={settings.labels} onChange={e=>update({labels:e.target.checked})}/></label>
        <label className="setting-row">Dimensions<input type="checkbox" checked={settings.dimensions} onChange={e=>update({dimensions:e.target.checked})}/></label>
        <label className="setting-row">Grid<input type="checkbox" checked={settings.grid} onChange={e=>update({grid:e.target.checked})}/></label>
        {settings.mode === "3d" && <>
          <label className="setting-field">Projection<select value={settings.projection} onChange={e=>update({projection:e.target.value as ViewSettings["projection"]})}><option value="orthographic">Orthographic</option><option value="perspective">Perspective</option></select></label>
          <label className="setting-field">Wall height <span>{(settings.wallHeight/10).toFixed(1)} m</span><input type="range" min="5" max="40" value={settings.wallHeight} onChange={e=>update({wallHeight:Number(e.target.value)})}/></label>
        </>}
      </div>
    </details>
  </div>;
}
