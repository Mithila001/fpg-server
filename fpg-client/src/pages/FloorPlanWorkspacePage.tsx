export default function FloorPlanWorkspacePage() {
  return <div className="workspace">
    <section className="workspace-viewport" aria-label="Design viewport"><div className="viewport-placeholder"><span className="placeholder-mark" aria-hidden="true" /><h1>Design viewport</h1><p>Your workspace will appear here.</p></div></section>
    <aside className="workspace-panel" aria-labelledby="properties-title"><div className="panel-heading"><p className="eyebrow">Workspace</p><h2 id="properties-title">Properties</h2></div><p className="panel-placeholder">Properties will appear here.</p></aside>
  </div>;
}
