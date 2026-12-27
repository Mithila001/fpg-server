import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

export default function Layout() {
  const workspace = useLocation().pathname === "/workspace";
  return <div className={`app-shell${workspace ? " app-shell-workspace" : ""}`}>
    <header className="site-header"><nav className="navigation" aria-label="Main navigation">
      <Link className="brand" to="/"><img src="/logo-main.png" alt="" /><span>Floor Plan Gen<small>Spatial planning</small></span></Link>
      <div className="nav-links"><NavLink to="/" end>Overview</NavLink><NavLink to="/workspace">Workspace</NavLink></div>
    </nav></header>
    <main className="app-main"><Outlet /></main>
  </div>;
}
