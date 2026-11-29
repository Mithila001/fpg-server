import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

const Layout = () => {
  const { pathname } = useLocation();
  const workspace = pathname === "/workspace";
  const home = pathname === "/";
  return (
    <div className={`flex flex-col bg-slate-50 text-slate-900 ${home ? "h-dvh min-h-0 overflow-hidden" : workspace ? "min-h-dvh lg:h-dvh lg:min-h-0 lg:overflow-hidden" : "min-h-dvh"}`}>
      <header className="relative z-50 shrink-0 border-b border-white/10 bg-slate-950 text-white">
        <nav className="mx-auto flex h-16 w-full max-w-[1600px] items-center justify-between px-4 sm:px-6">
          <Link to="/" className="group flex items-center gap-3">
            <img src="/logo-main.png" alt="" className="h-10 w-10 object-contain" />
            <span className="min-w-0">
              <span className="block text-sm font-black tracking-tight">Floor Plan Gen</span>
              <span className="hidden text-[9px] font-bold uppercase tracking-[0.22em] text-slate-400 sm:block">Spatial design studio</span>
            </span>
          </Link>
          <div className="flex items-center gap-0.5 rounded-xl bg-white/5 p-1 text-xs font-semibold sm:gap-1 sm:text-sm">
            <NavLink to="/" end className={({ isActive }) => `rounded-lg px-3 py-2 transition ${isActive ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}>Overview</NavLink>
            <NavLink to="/workspace" className={({ isActive }) => `rounded-lg px-3 py-2 transition ${isActive ? "bg-indigo-500 text-white" : "text-slate-400 hover:text-white"}`}>Workspace</NavLink>
          </div>
        </nav>
      </header>
      <main className="flex min-h-0 flex-1 flex-col"><Outlet /></main>
      {!workspace && !home && <footer className="border-t border-slate-200 bg-white px-6 py-8 text-center text-xs text-slate-500">Floor Plan Gen · Project coordinates are rendered at 10 units per meter.</footer>}
    </div>
  );
};
export default Layout;
