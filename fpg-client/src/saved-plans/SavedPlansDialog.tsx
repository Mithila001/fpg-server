import { exportSavedPlan } from "./fixtures";
import { useEffect, useRef, useState } from "react";
import { deleteSavedPlan, listSavedPlans, type SavedPlan, validSavedResult } from "./storage";

export function SavedPlansDialog({ onClose, onLoad }: { onClose: () => void; onLoad: (plan: SavedPlan) => Promise<boolean> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState<string | null>(null);
  const refresh = () => { setLoading(true); void listSavedPlans().then(records => { setPlans(records); setError(null); }).catch(() => setError("Saved floor plans could not be loaded.")).finally(() => setLoading(false)); };
  useEffect(() => { const node = dialog.current; node?.showModal(); refresh(); return () => { if (node?.open) node.close(); }; }, []);
  const remove = async (event: React.MouseEvent, plan: SavedPlan) => {
    event.stopPropagation();
    if (!window.confirm(`Delete “${plan.name}”?`)) return;
    try { await deleteSavedPlan(plan.id); setPlans(current => current.filter(item => item.id !== plan.id)); setError(null); }
    catch { setError("This floor plan could not be deleted. Try again."); }
  };
  const load = async (plan: SavedPlan) => {
    if (!validSavedResult(plan) || opening) return;
    setOpening(plan.id); setError(null);
    try { if (await onLoad(plan)) onClose(); else setError("Finish the active generation before loading a saved floor plan."); }
    catch { setError("This floor plan could not be loaded."); }
    finally { setOpening(null); }
  };
  return <dialog ref={dialog} className="room-dialog saved-plans-dialog" aria-labelledby="saved-plans-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="dialog-header"><h2 id="saved-plans-title">Saved floor plans</h2><button className="dialog-close" type="button" aria-label="Close saved floor plans" onClick={onClose}><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m5 5 10 10M15 5 5 15"/></svg></button></header>
    <div className="dialog-body saved-plan-list">
      {loading ? <p className="land-hint" role="status">Loading saved floor plans…</p> : plans.length === 0 ? <p className="saved-plans-empty">No saved floor plans</p> : plans.map(plan => {
        const result = validSavedResult(plan);
        const date = new Date(plan.savedAt);
        return <div className="saved-plan-row" key={plan.id}>
          <button className="saved-plan-open" type="button" disabled={!result || !!opening} title={result ? `Load ${plan.name}` : "This saved floor plan is incompatible and cannot be loaded"} onClick={() => void load(plan)}>
            <strong>{plan.name}</strong><span>{result ? `${(result.floor_plan.width / 10).toFixed(1)} × ${(result.floor_plan.length / 10).toFixed(1)} m · ${result.floor_plan.rooms.length} rooms` : "Incompatible saved data"}</span><time dateTime={plan.savedAt}>{Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString()}</time>
          </button>
          <button className="icon-button" type="button" title={`Export ${plan.name} as JSON`} aria-label={`Export ${plan.name} as JSON`} disabled={!result || !!opening} onClick={() => { try { exportSavedPlan(plan); setError(null); } catch { setError("This floor plan could not be exported."); } }}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg></button>
          <button className="icon-button destructive-button" type="button" title={`Delete ${plan.name}`} aria-label={`Delete ${plan.name}`} disabled={!!opening} onClick={event => void remove(event, plan)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 7h14M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
        </div>;
      })}
      {error && <p className="land-message dialog-error" role="alert">{error}</p>}
    </div>
  </dialog>;
}
