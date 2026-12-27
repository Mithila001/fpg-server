import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { SavedPlansDialog } from "../saved-plans/SavedPlansDialog";
import { getSavedPlan, type SavedPlan } from "../saved-plans/storage";

export default function Layout() {
  const location = useLocation(), navigate = useNavigate();
  const workspace = location.pathname === "/workspace";
  const [savedOpen, setSavedOpen] = useState(false), [generationActive, setGenerationActive] = useState(false);
  useEffect(() => {
    const update = (event: Event) => setGenerationActive((event as CustomEvent<boolean>).detail);
    window.addEventListener("fpg:generation-active", update);
    return () => window.removeEventListener("fpg:generation-active", update);
  }, []);
  const loadSaved = async (plan: SavedPlan) => {
    if (generationActive) return false;
    const stored = await getSavedPlan(plan.id);
    if (!stored) throw new Error("Saved floor plan is no longer available.");
    navigate("/workspace", { state: { savedPlanId: stored.id } });
    return true;
  };
  return <div className={`app-shell${workspace ? " app-shell-workspace" : ""}`}>
    <header className="site-header"><nav className="navigation" aria-label="Main navigation">
      <Link className="brand" to="/"><img src="/logo-main.png" alt="" /><span>Floor Plan Gen<small>Spatial planning</small></span></Link>
      <div className="nav-links"><NavLink to="/" end>Overview</NavLink><NavLink to="/workspace">Workspace</NavLink><button className="nav-icon-button" type="button" title="Saved floor plans" aria-label="Saved floor plans" onClick={() => setSavedOpen(true)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h7l2 2h9v10H3zM3 7V5h7l2 2"/></svg></button></div>
    </nav></header>
    <main className="app-main"><Outlet /></main>
    {savedOpen && <SavedPlansDialog onClose={() => setSavedOpen(false)} onLoad={loadSaved} />}
  </div>;
}
