import { formatProjectArea, PROJECT_UNITS_PER_METER } from "../../../measurement";
import type { Point } from "../../../types";
import { polygonArea } from "../engine/geometry/polygon";
import type { EditorState } from "../engine/model/editor-state";

interface EditorInspectorProps {
  state: EditorState;
  readOnly?: boolean;
  onMoveVertex?: (index: number, point: Point) => void;
}

export const EditorInspector = ({ state, readOnly = false, onMoveVertex }: EditorInspectorProps) => {
  const area = polygonArea(state.document.boundary.points);
  const selected = state.selection?.index;
  const point = selected === undefined ? undefined : state.document.boundary.points[selected];

  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Area</dt>
          <dd className="mt-1 font-semibold text-slate-900">{formatProjectArea(area, "square-meter", { maximumFractionDigits: 2 })}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Selected</dt>
          <dd className="mt-1 font-semibold text-slate-900">{selected === undefined ? "None" : `Vertex ${selected + 1}`}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Road</dt>
          <dd className="mt-1 font-semibold text-slate-900">{state.document.road ? `Edge ${state.document.road.edgeIndex + 1}` : "Not placed"}</dd>
        </div>
      </dl>

      {point && selected !== undefined && onMoveVertex && !readOnly && state.mode === "edit-boundary" && (
        <form key={`${selected}:${point.x}:${point.y}`} className="space-y-2" onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const x = Number(values.get("x"));
          const y = Number(values.get("y"));
          if (Number.isFinite(x) && Number.isFinite(y)) onMoveVertex(selected, {
            x: Math.round(x * PROJECT_UNITS_PER_METER), y: Math.round(y * PROJECT_UNITS_PER_METER),
          });
        }}>
          <p className="text-xs font-semibold text-slate-700">Vertex V{selected + 1} position</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-slate-600">X (m)<input required type="number" name="x" step="0.1" defaultValue={point.x / PROJECT_UNITS_PER_METER} className="mt-1 w-full min-w-0 rounded-md border border-slate-300 p-2 text-sm" /></label>
            <label className="text-xs text-slate-600">Y (m)<input required type="number" name="y" step="0.1" defaultValue={point.y / PROJECT_UNITS_PER_METER} className="mt-1 w-full min-w-0 rounded-md border border-slate-300 p-2 text-sm" /></label>
          </div>
          <button type="submit" className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold">Apply position</button>
          {state.document.road && <p className="text-xs text-slate-500">Editing the boundary clears the road selection.</p>}
        </form>
      )}

      {state.feedback && (
        <div className={`rounded-lg px-3 py-2 text-sm ${state.feedback.kind === "error" ? "bg-rose-50 text-rose-700" : "bg-indigo-50 text-indigo-700"}`}>
          {state.feedback.message}
        </div>
      )}

      {!state.validation.isValid && (
        <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          {state.validation.issues.map((issue) => <p key={issue.code}>{issue.message}</p>)}
        </div>
      )}
    </div>
  );
};
