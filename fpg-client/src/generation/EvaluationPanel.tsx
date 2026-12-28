import type { GenerationResult } from "./job-types";
import { trafficEvaluation } from "./traffic-evaluation";
import { ventilationEvaluation, ventilationRoomInspection, windDirectionLabel, type VentilationMetric } from "./ventilation-evaluation";

export type VentilationControls = { direction: string | null; airflow: boolean; wind: boolean; room: string | null };
export type AnalyticsChange = { walkingRoutes?: boolean; heatmap?: boolean; ventilationHeatmap?: boolean; ventilationMetric?: VentilationMetric; ventilationOpacity?: number; direction?: string | null; airflow?: boolean; wind?: boolean; room?: string | null };

export function EvaluationPanel({ result, walkingRoutes, heatmap, ventilationHeatmap, ventilationMetric, ventilationOpacity, ventilationControls, onChange }: {
  result: GenerationResult;
  walkingRoutes: boolean;
  heatmap: boolean;
  ventilationHeatmap: boolean;
  ventilationMetric: VentilationMetric;
  ventilationOpacity: number;
  ventilationControls: VentilationControls;
  onChange: (value: AnalyticsChange) => void;
}) {
  const evaluation = trafficEvaluation(result);
  const ventilation = ventilationEvaluation(result, ventilationControls.direction);
  const nodes = ventilation.visualization?.analysis?.nodes ?? [];
  const eligibleIds = new Set(ventilation.regions.map(region => nodes.find(node => node.id === region.id)?.room_id).filter(Boolean));
  const rooms = result.floor_plan.rooms.filter(room => eligibleIds.has(room.id));
  const selectedRoom = rooms.find(room => room.id === ventilationControls.room);
  const inspection = selectedRoom ? ventilationRoomInspection(result, selectedRoom.id, ventilationControls.direction) : null;
  const format = (value: number | null, suffix = "") => value === null ? "Unavailable" : `${value.toFixed(1)}${suffix}`;
  const heatmapMetrics: VentilationMetric[] = ["age_based_ach", "direct_outdoor_ach"];
  const availableHeatmapMetrics = heatmapMetrics.filter(metric => ventilation.availableMetrics.includes(metric));
  const selectedVentilationMetric = availableHeatmapMetrics.includes(ventilationMetric) ? ventilationMetric : availableHeatmapMetrics[0] ?? "age_based_ach";
  const metricNames: Record<VentilationMetric, string> = { quality: "Ventilation quality score", age_based_ach: "Effective ventilation (age-based ACH)", total_ach: "Total ACH", direct_outdoor_ach: "Direct outdoor ACH", reliability: "Reliability" };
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
    <div className="evaluation-score ventilation-score"><div><span>Natural ventilation (aggregate)</span><strong>{ventilation.score === null ? "Unavailable" : `${ventilation.score.toFixed(1)} / 100`}</strong></div>{ventilation.score !== null && <div className="evaluation-track" role="progressbar" aria-label="Natural ventilation" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ventilation.score}><span style={{ width: `${Math.max(0, Math.min(100, ventilation.score))}%` }}/></div>}</div>
    {ventilation.directions.length > 0 && <label className="setting-field">Wind direction<select value={ventilationControls.direction ?? ""} onChange={event => onChange({ direction: event.target.value || null })}><option value="">Aggregate - All directions</option>{ventilation.directions.map(item => <option key={item.id} value={item.id}>{windDirectionLabel(item.id)}{item.weight !== null ? ` - ${(item.weight * 100).toFixed(1)}%` : ""}{/unavailable|failed|incomplete/i.test(item.status) ? " - unavailable" : ""}</option>)}</select></label>}
    {ventilationControls.direction && <><label className="setting-row">Animated airflow<input type="checkbox" checked={ventilationControls.airflow} onChange={event => onChange({ airflow: event.target.checked })}/></label><label className="setting-row">Wind indicator<input type="checkbox" checked={ventilationControls.wind} onChange={event => onChange({ wind: event.target.checked })}/></label><p className="land-hint evaluation-hint">Wind comes from the selected direction. Stream speed is illustrative.</p></>}
    <label className="setting-row">Ventilation heatmap<input type="checkbox" checked={ventilationHeatmap} disabled={!availableHeatmapMetrics.length && !ventilationHeatmap} onChange={event => onChange({ ventilationHeatmap: event.target.checked })}/></label>
    {!availableHeatmapMetrics.length && <p className="land-hint evaluation-hint">Ventilation field data is unavailable for this selection.</p>}
    {availableHeatmapMetrics.length > 0 && <>
      <label className="setting-field">Display metric<select value={selectedVentilationMetric} onChange={event => onChange({ ventilationMetric: event.target.value as VentilationMetric })}>{availableHeatmapMetrics.map(metric => <option key={metric} value={metric}>{metricNames[metric]}</option>)}</select></label>
      <label className="setting-field">Heatmap opacity <span>{Math.round(ventilationOpacity * 100)}%</span><input type="range" min="25" max="90" step="5" value={Math.round(ventilationOpacity * 100)} onChange={event => onChange({ ventilationOpacity: Number(event.target.value) / 100 })}/></label>
    </>}
    {rooms.length > 0 && <label className="setting-field">Inspect room<select value={selectedRoom?.id ?? ""} onChange={event => onChange({ room: event.target.value || null })}><option value="">Select a room</option>{rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>}
    {selectedRoom && inspection && <div className="ventilation-inspection"><h3 className="group-title">{selectedRoom.name}</h3><dl className="summary-list"><div><dt>Ventilation quality</dt><dd>{format(inspection.values.quality, " / 100")}</dd></div><div><dt>Age-based ACH</dt><dd>{format(inspection.values.age_based_ach, " ACH")}</dd></div><div><dt>Total ACH</dt><dd>{format(inspection.values.total_ach, " ACH")}</dd></div><div><dt>Direct outdoor ACH</dt><dd>{format(inspection.values.direct_outdoor_ach, " ACH")}</dd></div>{!ventilationControls.direction && <><div><dt>Reliability</dt><dd>{format(inspection.values.reliability, " / 100")}</dd></div><div><dt>Weakest direction</dt><dd>{inspection.weakest ? windDirectionLabel(inspection.weakest) : "Unavailable"}</dd></div></>}</dl>{inspection.status && <p className="land-hint">Result status: {inspection.status.replaceAll("_", " ")}</p>}</div>}
  </fieldset>;
}
