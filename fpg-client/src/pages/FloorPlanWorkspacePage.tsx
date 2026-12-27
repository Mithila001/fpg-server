import { useEffect, useRef, useState } from "react";
import { sampleFloorPlan } from "../visualization/sample-floor-plan";
import { PlanViewport, type ViewSettings } from "../visualization/plan-viewport";

const initialSettings: ViewSettings = { mode: "2d", projection: "orthographic", labels: true, dimensions: true, grid: true, wallHeight: 28 };

export default function FloorPlanWorkspacePage() {
  const container = useRef<HTMLDivElement>(null);
  const viewport = useRef<PlanViewport | null>(null);
  const [settings, setSettings] = useState(initialSettings);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!container.current) return;
    try { viewport.current = new PlanViewport(container.current, sampleFloorPlan, initialSettings); }
    catch { setError(true); return; }
    return () => { viewport.current?.dispose(); viewport.current = null; };
  }, []);
  useEffect(() => { viewport.current?.setSettings(settings); }, [settings]);
  const update = (change: Partial<ViewSettings>) => setSettings(current => ({ ...current, ...change }));
  return <div className="workspace">
    <section className="workspace-viewport" aria-label="Floor plan viewport">
      <div ref={container} className="viewport-surface" />
      {error && <p className="viewport-error" role="alert">The visualization could not start. Check that WebGL is available in your browser.</p>}
      <div className="viewport-controls" aria-label="View controls">
        <div className="mode-controls" role="group" aria-label="View mode">
          <button type="button" aria-pressed={settings.mode === "2d"} onClick={() => update({ mode: "2d" })}>2D</button>
          <button type="button" aria-pressed={settings.mode === "3d"} onClick={() => update({ mode: "3d" })}>3D</button>
        </div>
        <button type="button" onClick={() => viewport.current?.fit()}>Fit view</button>
        <button type="button" aria-label="Zoom in" onClick={() => viewport.current?.zoom(1.25)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => viewport.current?.zoom(.8)}>−</button>
      </div>
      <p className="viewport-caption">Sample floor plan <span>·</span> {settings.mode === "2d" ? "Drag to pan · scroll to zoom" : "Drag to orbit · right-drag to pan · scroll to zoom"}</p>
    </section>
    <aside className="workspace-panel" aria-labelledby="properties-title">
      <div className="panel-heading"><p className="eyebrow">Workspace</p><h2 id="properties-title">Visualization</h2><p>Adjust how the sample plan is displayed.</p></div>
      <fieldset className="settings-group"><legend>Display</legend>
        <label className="setting-row">Room labels<input type="checkbox" checked={settings.labels} onChange={e => update({ labels: e.target.checked })} /></label>
        {settings.mode === "2d" && <label className="setting-row">Dimensions<input type="checkbox" checked={settings.dimensions} onChange={e => update({ dimensions: e.target.checked })} /></label>}
        <label className="setting-row">Grid<input type="checkbox" checked={settings.grid} onChange={e => update({ grid: e.target.checked })} /></label>
      </fieldset>
      {settings.mode === "3d" && <fieldset className="settings-group"><legend>3D view</legend>
        <label className="setting-field">Projection<select value={settings.projection} onChange={e => update({ projection: e.target.value as ViewSettings["projection"] })}><option value="orthographic">Orthographic</option><option value="perspective">Perspective</option></select></label>
        <label className="setting-field">Wall height <span>{(settings.wallHeight / 10).toFixed(1)} m</span><input type="range" min="22" max="40" step="1" value={settings.wallHeight} onChange={e => update({ wallHeight: Number(e.target.value) })} /></label>
      </fieldset>}
    </aside>
  </div>;
}
