import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Home from "./pages/Home";
const Workspace = lazy(() => import("./pages/FloorPlanWorkspacePage"));

export default function App() {
  return <BrowserRouter><Routes><Route element={<Layout />}>
    <Route index element={<Home />} />
    <Route path="workspace" element={<Suspense fallback={<p>Loading workspace...</p>}><Workspace /></Suspense>} />
  </Route></Routes></BrowserRouter>;
}
