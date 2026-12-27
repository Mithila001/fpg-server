import type { GenerationResult } from "./job-types";
import { trafficEvaluation } from "./traffic-evaluation";

export function EvaluationPanel({ result, walkingRoutes, heatmap, onChange }: {
  result: GenerationResult;
  walkingRoutes: boolean;
  heatmap: boolean;
  onChange: (value: { walkingRoutes?: boolean; heatmap?: boolean }) => void;
}) {
  const evaluation = trafficEvaluation(result);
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
  </fieldset>;
}
