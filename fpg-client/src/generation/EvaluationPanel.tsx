import type { GenerationResult } from "./job-types";
import { trafficEvaluation } from "./traffic-evaluation";
import { ventilationEvaluation, type VentilationMetric } from "./ventilation-evaluation";

export function EvaluationPanel({ result, walkingRoutes, heatmap, ventilationHeatmap, ventilationMetric, ventilationOpacity, onChange }: {
  result: GenerationResult;
  walkingRoutes: boolean;
  heatmap: boolean;
  ventilationHeatmap: boolean;
  ventilationMetric: VentilationMetric;
  ventilationOpacity: number;
  onChange: (value: { walkingRoutes?: boolean; heatmap?: boolean; ventilationHeatmap?: boolean; ventilationMetric?: VentilationMetric; ventilationOpacity?: number }) => void;
}) {
  const evaluation = trafficEvaluation(result);
  const ventilation = ventilationEvaluation(result);
  const selectedVentilationMetric = ventilation.availableMetrics.includes(ventilationMetric) ? ventilationMetric : ventilation.availableMetrics[0] ?? ventilationMetric;
  const metricNames: Record<VentilationMetric, string> = { quality: "Ventilation quality score", age_based_ach: "Age-based ACH", total_ach: "Total ACH", direct_outdoor_ach: "Direct outdoor ACH", reliability: "Reliability" };
  return <fieldset className="settings-group evaluation-group">
    <legend>Evaluation</legend>
    <div className="evaluation-score">
      <div><span>Movement efficiency</span><strong>{evaluation.score === null ? "Unavailable" : `${evaluation.score.toFixed(1)} / 100`}</strong></div>
      {evaluation.score !== null && <div className="evaluation-track" role="progressbar" aria-label="Movement efficiency" aria-valuemin={0} aria-valuemax={100} aria-valuenow={evaluation.score}><span style={{ width: `${Math.max(0, Math.min(100, evaluation.score))}%` }}/></div>}
    </div>
    <label className="setting-row">Walking routes<input type="checkbox" checked={walkingRoutes} disabled={!evaluation.hasRoutes} onChange={event => onChange({ walkingRoutes: event.target.checked })}/></label>
    {!evaluation.hasRoutes && <p className="land-hint evaluation-hint">Route data is unavailable for this plan.</p>}
    <label className="setting-row">Traffic heatmap<input type="checkbox" checked={heatmap} disabled={!evaluation.hasHeatmap} onChange={event => onChange({ heatmap: event.target.checked })}/></label>
    {!evaluation.hasHeatmap && <p className="land-hint evaluation-hint">Heatmap data is unavailable for this plan.</p>}
    <div className="evaluation-score ventilation-score"><div><span>Natural ventilation</span><strong>{ventilation.score === null ? "Unavailable" : `${ventilation.score.toFixed(1)} / 100`}</strong></div>{ventilation.score !== null && <div className="evaluation-track" role="progressbar" aria-label="Natural ventilation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ventilation.score}><span style={{ width: `${Math.max(0, Math.min(100, ventilation.score))}%` }}/></div>}</div>
    <label className="setting-row">Ventilation heatmap<input type="checkbox" checked={ventilationHeatmap} disabled={!ventilation.availableMetrics.length} onChange={event => onChange({ ventilationHeatmap: event.target.checked })}/></label>
    {!ventilation.availableMetrics.length && <p className="land-hint evaluation-hint">Ventilation field data is unavailable for this plan.</p>}
    {ventilation.availableMetrics.length > 0 && <>
      <label className="setting-field">Display metric<select value={selectedVentilationMetric} onChange={event => onChange({ ventilationMetric: event.target.value as VentilationMetric })}>{ventilation.availableMetrics.map(metric => <option key={metric} value={metric}>{metricNames[metric]}</option>)}</select></label>
      <label className="setting-field">Heatmap opacity <span>{Math.round(ventilationOpacity * 100)}%</span><input type="range" min="25" max="90" step="5" value={Math.round(ventilationOpacity * 100)} onChange={event => onChange({ ventilationOpacity: Number(event.target.value) / 100 })}/></label>
    </>}
  </fieldset>;
}
