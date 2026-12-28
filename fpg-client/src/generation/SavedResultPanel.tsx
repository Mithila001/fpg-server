import type { ViewSettings } from "../visualization/plan-viewport";
import type { GenerationResult } from "./job-types";
import { FinalResultPanel } from "./FinalResultPanel";
import type { AnalyticsChange, VentilationControls } from "./EvaluationPanel";
import type { VentilationMetric } from "./ventilation-evaluation";

export function SavedResultPanel({ result, settings, update, feedback, walkingRoutes, trafficHeatmap, ventilationHeatmap, ventilationMetric, ventilationOpacity, ventilationControls, updateAnalytics, onReturn }: { result: GenerationResult; settings: ViewSettings; update: (value: Partial<ViewSettings>) => void; feedback?: string | null; fixture?: boolean; walkingRoutes: boolean; trafficHeatmap: boolean; ventilationHeatmap: boolean; ventilationMetric: VentilationMetric; ventilationOpacity: number; ventilationControls: VentilationControls; updateAnalytics: (value: AnalyticsChange) => void; onReturn: () => void }) {
  return <FinalResultPanel result={result} settings={settings} update={update} feedback={feedback} onReturn={onReturn} walkingRoutes={walkingRoutes} trafficHeatmap={trafficHeatmap} ventilationHeatmap={ventilationHeatmap} ventilationMetric={ventilationMetric} ventilationOpacity={ventilationOpacity} ventilationControls={ventilationControls} updateAnalytics={updateAnalytics}/>;
}
