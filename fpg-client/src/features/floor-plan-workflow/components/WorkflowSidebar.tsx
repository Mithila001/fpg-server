import type { ChangeEvent, ReactNode } from "react";
import { formatProjectArea } from "../../../measurement";
import type { BuildableSpaceResult, RoadType, WorkspaceMetadata } from "../../../types";
import type { FloorPlanRequirements, WorkflowErrorInfo, WorkflowTab } from "../workflow.types";
import type { GenerationRunState } from "../generation-state";
import { BuildableSpaceSummary } from "./BuildableSpaceSummary";
import { GenerationProgressPanel } from "./GenerationProgressPanel";

interface WorkflowSidebarProps {
  activeTab: WorkflowTab; metadata: WorkspaceMetadata; buildableResult: BuildableSpaceResult | null;
  requirements: FloorPlanRequirements | null; roomDraftAvailable: boolean; roadType: RoadType; targetAreaInput: string;
  landArea: number; aspectRatio: string; generation: GenerationRunState; error: WorkflowErrorInfo | null;
  landModificationControls: ReactNode; roadPlacementControls: ReactNode; editorInspector: ReactNode;
  viewerControls: ReactNode; landValid: boolean; findingBuildable: boolean;
  startingGeneration: boolean;
  onTabChange: (tab: WorkflowTab) => void; onStartFresh: () => void;
  onTargetAreaInputChange: (value: string) => void; onApplyTargetArea: () => void;
  onRoadTypeChange: (value: RoadType) => void; onFindBuildableSpace: () => void;
  onEditLand: () => void; onAspectRatioChange: (value: string) => void;
  onOpenRequirements: () => void; onGenerate: () => void; onCancel: () => void;
}

const running = new Set(["queued", "running", "cancellation_requested"]);

const SectionTitle = ({ index, children }: { index: number; children: ReactNode }) => (
  <div className="mb-3 flex items-center gap-2">
    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-50 text-[10px] font-black text-indigo-700">{index}</span>
    <h2 className="text-sm font-black text-slate-950">{children}</h2>
  </div>
);

export const WorkflowSidebar = (props: WorkflowSidebarProps) => {
  const busy = props.findingBuildable || props.startingGeneration || running.has(props.generation.view);
  const activeGeneration = props.startingGeneration || props.generation.view !== "idle";

  return (
    <aside className="min-h-0 border-t border-slate-200 bg-white lg:h-full lg:overflow-y-auto min-w-0 lg:border-l lg:border-t-0">
      <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 p-4 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-600">Design workspace</p>
          <button type="button" onClick={props.onStartFresh} disabled={busy}
            className="disabled:opacity-40 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-black text-indigo-700 transition hover:bg-indigo-100">
            Start fresh
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
          {(["land", "generate"] as const).map((tab) => (
            <button key={tab} type="button" onClick={() => props.onTabChange(tab)}
              className={`rounded-lg px-3 py-2 text-sm font-bold transition ${props.activeTab === tab ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"}`}>
              {tab === "land" ? "1 · Land" : "2 · Plan"}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-5 p-4">
        {props.activeTab === "land" ? (
          props.buildableResult ? (
            <>
              <BuildableSpaceSummary result={props.buildableResult} />
              <div className="flex gap-2">
                <button type="button" onClick={() => props.onTabChange("generate")} className="flex-1 rounded-lg bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white">Continue to requirements</button>
                <button type="button" onClick={props.onEditLand} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-medium disabled:opacity-40">Edit land</button>
              </div>
              {props.viewerControls}
            </>
          ) : (
            <>
              <section className="border-b border-slate-200 pb-4">
                <div className="flex items-center justify-between gap-3">
                  <SectionTitle index={1}>Land modification</SectionTitle>
                  <span className="mb-3 rounded-full bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700">{formatProjectArea(props.landArea, "square-meter")}</span>
                </div>
                <label className="mb-3 block text-xs font-semibold text-slate-600">Target area (m²)
                  <div className="mt-1.5 flex gap-2">
                    <input type="number" min="1" step="1" value={props.targetAreaInput}
                      onChange={(event) => props.onTargetAreaInputChange(event.target.value)} disabled={busy}
                      className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
                    <button type="button" onClick={props.onApplyTargetArea} disabled={busy}
                      className="rounded-xl border border-slate-300 px-3 text-xs font-bold disabled:opacity-40">Apply</button>
                  </div>
                </label>
                {props.landModificationControls}
              </section>

              <section className="border-b border-slate-200 pb-4">
                <SectionTitle index={2}>Road placement</SectionTitle>
                <label className="block text-xs font-semibold text-slate-600">Entry road type
                  <select value={props.roadType} disabled={busy}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) => props.onRoadTypeChange(event.target.value as RoadType)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
                    {props.metadata.roadTypes.map((road) => <option key={road.value} value={road.value}>{road.displayName}</option>)}
                  </select>
                </label>
                {props.roadPlacementControls}
              </section>

              <section className="border-b border-slate-200 pb-4">
                <SectionTitle index={3}>Finalize land</SectionTitle>
                {props.editorInspector}
                <button type="button" onClick={props.onFindBuildableSpace} disabled={!props.landValid || busy}
                  className="mt-3 w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">
                  {props.findingBuildable ? "Calculating setbacks…" : "Find buildable area"}
                </button>
              </section>
            </>
          )
        ) : (
          <>
            <section className="border-b border-slate-200 pb-4">
              <h2 className="font-bold text-slate-950">Plan requirements</h2>
              {!props.buildableResult ? <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Complete the land step first.</p> : (
                <>
                  <label className="mt-4 block text-xs font-semibold text-slate-600">Aspect ratio
                    <select value={props.aspectRatio} disabled={busy} onChange={(event) => props.onAspectRatioChange(event.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
                      {props.metadata.compatibleAspectRatios.map((ratio) => <option key={ratio.label}>{ratio.label}</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={props.onOpenRequirements} disabled={busy}
                    className="mt-3 w-full rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm font-bold text-indigo-700">
                    {props.requirements ? "Edit room requirements" : props.roomDraftAvailable ? "Review saved rooms" : "Configure rooms"}
                  </button>
                  {!props.requirements && props.roomDraftAvailable && <p className="mt-2 text-xs text-slate-600">Your room choices are saved. Review the floor dimensions for the revised usable area.</p>}
                  {props.requirements && (
                    <div className="mt-3 space-y-2 text-xs">
                      <p className="font-medium text-slate-700">Maximum floor: {props.requirements.floorWidth / 10} × {props.requirements.floorLength / 10} m</p>
                      <dl className="divide-y divide-slate-100">
                        {props.requirements.selections.map((room) => (
                          <div key={room.roomType} className="flex items-center justify-between gap-2 py-1.5">
                            <dt className="capitalize text-slate-600">{room.roomType.replaceAll("_", " ")}</dt>
                            <dd className="font-medium tabular-nums">{room.count}{room.size ? ` · ${room.size}` : ""}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </>
              )}
            </section>

            {activeGeneration && <GenerationProgressPanel state={props.generation} starting={props.startingGeneration} />}
            {props.viewerControls}

          </>
        )}
        {props.error && <section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"><strong className="block text-sm">Request failed</strong><span className="mt-1 block">{props.error.message}</span>{props.error.code && <code className="mt-2 block">{props.error.code}</code>}</section>}
      </div>
      {(props.activeTab === "generate" || running.has(props.generation.view)) && (
        <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-white p-4">
            {running.has(props.generation.view) ? (
              <button type="button" onClick={props.onCancel} disabled={props.generation.view === "cancellation_requested"}
                className="w-full rounded-lg bg-rose-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
                {props.generation.view === "cancellation_requested" ? "Cancellation requested…" : "Stop generation"}
              </button>
            ) : (
              <button type="button" onClick={props.onGenerate} disabled={busy || !props.requirements || !props.buildableResult}
                className="w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">
                {props.generation.view === "idle" ? "Generate floor plan" : "Generate again"}
              </button>
            )}
        </div>
      )}
    </aside>
  );
};
