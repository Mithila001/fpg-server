import { useEffect, useMemo, useState } from "react";
import {
  createWorkspaceSnapshot, FloorPlanWorkspace, snapWorkspaceRequestToGrid,
  type FloorPlanEditorSnapshot, type FloorPlanWorkspacePhase,
} from "../features/floor-plan-editor";
import {
  resolveWorkspacePhase, RoomRequirementsDialog, WorkflowSidebar, type FloorPlanRequirements,
  type WorkflowErrorInfo, type WorkflowTab,
} from "../features/floor-plan-workflow";
import { PROJECT_AREA_UNITS_PER_SQUARE_METER } from "../measurement";
import { BoundaryServiceError, calculateBuildableSpace } from "../service/boundary";
import { FloorPlanServiceError } from "../service/floor-plan";
import { useGeneration } from "../features/floor-plan-workflow/use-generation";
import { loadRoomDraft, persistRoomDraft, requirementsFit, restoreRoomRequirements, toRoomDraft, type RoomDraft } from "../features/floor-plan-workflow/room-draft";
import { MetadataServiceError, getMetadata } from "../service/metadata";
import type {
  BuildableSpaceRequest, BuildableSpaceResult, Point, RoadType, WorkspaceMetadata,
} from "../types";

const INITIAL_LAND: BuildableSpaceRequest = {
  landBoundary: { points: [{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 240 }, { x: 0, y: 240 }] },
  roads: [],
};
const WORKSPACE_KEY = "fpg.workspace.v3";
interface SavedWorkspace {
  request: BuildableSpaceRequest; buildableResult: BuildableSpaceResult | null;
  requirements: FloorPlanRequirements | null; aspectRatio: string; roadType: RoadType;
}
const loadWorkspace = (): SavedWorkspace | null => {
  try { const value = localStorage.getItem(WORKSPACE_KEY); return value ? JSON.parse(value) as SavedWorkspace : null; }
  catch { return null; }
};
const area = (points: Point[]): number => Math.abs(points.reduce((sum, point, index) => {
  const next = points[(index + 1) % points.length]; return sum + point.x * next.y - next.x * point.y;
}, 0) / 2);
const centroid = (points: Point[]): Point => ({
  x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
  y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});
const scaleToArea = (points: Point[], target: number): Point[] => {
  const current = area(points); if (current <= 0) return points; const center = centroid(points);
  const factor = Math.sqrt(target / current);
  return points.map((point) => ({ x: center.x + (point.x - center.x) * factor, y: center.y + (point.y - center.y) * factor }));
};
const errorInfo = (error: unknown): WorkflowErrorInfo => {
  if (error instanceof BoundaryServiceError || error instanceof FloorPlanServiceError || error instanceof MetadataServiceError) {
    return { message: error.message, code: error.code, stage: error.stage, details: error.details };
  }
  return { message: error instanceof Error ? error.message : "An unexpected error occurred." };
};
const activeViews = new Set(["queued", "running", "cancellation_requested"]);

const FloorPlanWorkspacePage = () => {
  const saved = useMemo(loadWorkspace, []);
  const [snapshot, setSnapshot] = useState<FloorPlanEditorSnapshot>(() => createWorkspaceSnapshot(saved?.request ?? INITIAL_LAND));
  const [buildableResult, setBuildableResult] = useState<BuildableSpaceResult | null>(saved?.buildableResult ?? null);
  const [requirements, setRequirements] = useState<FloorPlanRequirements | null>(() => saved?.buildableResult && requirementsFit(saved.requirements, saved.buildableResult.usableLand) ? saved.requirements : null);
  const [roomDraft, setRoomDraft] = useState<RoomDraft | null>(() => saved?.requirements ? toRoomDraft(saved.requirements) : loadRoomDraft());
  const [roadType, setRoadType] = useState<RoadType>(saved?.roadType ?? "main_road");
  const [aspectRatio, setAspectRatio] = useState(saved?.aspectRatio ?? "1:1");
  const [metadata, setMetadata] = useState<WorkspaceMetadata | null>(null);
  const [activeTab, setActiveTab] = useState<WorkflowTab>(saved?.buildableResult ? "generate" : "land");
  const [targetAreaInput, setTargetAreaInput] = useState(() => (area((saved?.request ?? INITIAL_LAND).landBoundary.points) / 100).toFixed(0));
  const [requirementsOpen, setRequirementsOpen] = useState(false);
  const [findingBuildable, setFindingBuildable] = useState(false);
  const [loadingMetadata, setLoadingMetadata] = useState(true);
  const [error, setError] = useState<WorkflowErrorInfo | null>(null);
  const { generation, displayPreview, starting: startingGeneration, start, cancel, reset, discard } = useGeneration((requestError) => setError(errorInfo(requestError)));
  useEffect(() => { persistRoomDraft(roomDraft); }, [roomDraft]);
  useEffect(() => {
    try { localStorage.setItem(WORKSPACE_KEY, JSON.stringify({
      request: snapshot.value, buildableResult, requirements, aspectRatio, roadType,
    } satisfies SavedWorkspace)); } catch { /* Storage may be unavailable. */ }
  }, [aspectRatio, buildableResult, requirements, roadType, snapshot.value]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingMetadata(true);
    getMetadata({ signal: controller.signal }).then((result) => {
      setMetadata(result);
      if (!saved?.roadType) setRoadType(result.roadTypes.find((road) => road.value === "main_road")?.value ?? result.roadTypes[0]?.value ?? "main_road");
      if (!saved?.aspectRatio) setAspectRatio(result.compatibleAspectRatios.find((ratio) => ratio.label === "1:1")?.label ?? result.compatibleAspectRatios[0]?.label ?? "1:1");
    }).catch((requestError) => { if (!controller.signal.aborted) setError(errorInfo(requestError)); })
      .finally(() => { if (!controller.signal.aborted) setLoadingMetadata(false); });
    return () => controller.abort();
  }, [saved?.aspectRatio, saved?.roadType]);

  const invalidateLand = () => {
    if (activeViews.has(generation.view) || startingGeneration || findingBuildable) return;
    // Retain the session draft, but invalidate the confirmed land-dependent request.
    setBuildableResult(null); setRequirements(null); reset(); setError(null);
  };
  const handleEditorChange = (next: FloorPlanEditorSnapshot) => {
    const normalized = createWorkspaceSnapshot({ ...next.value, roads: next.value.roads.map((road) => ({ ...road, roadType })) });
    const changed = JSON.stringify(normalized.value) !== JSON.stringify(snapshot.value);
    setSnapshot(normalized); if (changed && buildableResult) invalidateLand();
  };
  const applyTargetArea = () => {
    const squareMeters = Number(targetAreaInput);
    if (!Number.isFinite(squareMeters) || squareMeters <= 0) { setError({ message: "Enter a positive land area." }); return; }
    const next = createWorkspaceSnapshot(snapWorkspaceRequestToGrid({ ...snapshot.value,
      landBoundary: { points: scaleToArea(snapshot.value.landBoundary.points, squareMeters * PROJECT_AREA_UNITS_PER_SQUARE_METER) } }));
    setSnapshot(next); setTargetAreaInput((area(next.value.landBoundary.points) / 100).toFixed(1)); invalidateLand();
  };
  const findBuildable = async () => {
    const exact = createWorkspaceSnapshot(snapWorkspaceRequestToGrid(snapshot.value)); setSnapshot(exact);
    if (!exact.isValid || exact.value.roads.length !== 1) {
      setError({ message: exact.issues[0]?.message ?? "Attach exactly one entry road to a boundary edge." }); return;
    }
    setFindingBuildable(true); setError(null);
    try {
      const result = await calculateBuildableSpace(exact.value);
      setBuildableResult(result);
      // Land-dependent limits always come from the new calculation, never the draft.
      setRequirements(metadata ? restoreRoomRequirements(roomDraft, result.usableLand, metadata) : null);
      setActiveTab("land");
    }
    catch (requestError) { setError(errorInfo(requestError)); }
    finally { setFindingBuildable(false); }
  };
  const generate = async () => {
    if (!buildableResult || !requirementsFit(requirements, buildableResult.usableLand)) return;
    setError(null);
    if (activeViews.has(generation.view) || startingGeneration || findingBuildable) return;
    await start({ floorLimits: { maxWidth: requirements.floorWidth, maxLength: requirements.floorLength },
      aspectRatio, rooms: requirements.rooms.filter((room) => room.roomType !== "hallway") });
  };
  const startFresh = async () => {
    if (findingBuildable || startingGeneration) return;
    if (activeViews.has(generation.view)) return;
    if (!(await discard())) return;
    const fresh = createWorkspaceSnapshot(INITIAL_LAND);
    setSnapshot(fresh); setBuildableResult(null); setRequirements(null); setRoomDraft(null); setActiveTab("land");
    if (metadata) {
      setRoadType(metadata.roadTypes.find((road) => road.value === "main_road")?.value ?? metadata.roadTypes[0]?.value ?? "main_road");
      setAspectRatio(metadata.compatibleAspectRatios.find((ratio) => ratio.label === "1:1")?.label ?? metadata.compatibleAspectRatios[0]?.label ?? "1:1");
    }
    setTargetAreaInput((area(INITIAL_LAND.landBoundary.points) / PROJECT_AREA_UNITS_PER_SQUARE_METER).toFixed(0));
    setRequirementsOpen(false); setFindingBuildable(false); setError(null);
  };

  if (!metadata) return (
    <div className="flex flex-1 items-center justify-center bg-slate-950 p-6 text-white">
      <div className="max-w-md text-center">
        <div className="mx-auto h-12 w-12 animate-spin rounded-full border-2 border-white/20 border-t-indigo-400" />
        <h1 className="mt-5 text-xl font-bold">{loadingMetadata ? "Preparing your workspace" : "Workspace unavailable"}</h1>
        <p className="mt-2 text-sm text-slate-400">{error?.message ?? "Loading the server-supported design catalog…"}</p>
        {!loadingMetadata && <button type="button" onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-950">Try again</button>}
      </div>
    </div>
  );

  const visibleResult = generation.bestPlan;
  const preview = generation.view === "running" ? displayPreview : null;
  const previewTitle = preview?.kind === "candidate"
    ? `${preview.phase === "accepted" ? "Selected candidate" : "Last sampled candidate"} ${preview.trialNumber}${preview.rejected ? " · rejected" : ""}`
    : preview?.kind === "attempt"
      ? `${preview.stage.replaceAll("_", " ")}${preview.refinementRound ? ` ${preview.refinementRound}` : ""} · candidate ${preview.candidateNumber}, attempt ${preview.attemptNumber}`
      : visibleResult ? "Latest eligible plan" : undefined;
  const adverse = generation.view === "failed" || generation.view === "cancelled" || generation.view === "expired" ||
    (generation.view === "completed" && !visibleResult);
  const phase: FloorPlanWorkspacePhase = resolveWorkspacePhase({
    activeTab, generationActive: activeViews.has(generation.view), startingGeneration,
    hasVisibleResult: visibleResult !== null, adverseResult: adverse, hasBuildableResult: buildableResult !== null,
  });
  const terminalOverlay = adverse && !visibleResult ? (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/25 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-xl">
        <h2 className="text-lg font-bold">{generation.view === "completed" ? "No plan found" : generation.view === "cancelled" ? "Generation cancelled" : generation.view === "expired" ? "Job expired" : "Generation failed"}</h2>
        <p className="mt-2 text-sm text-slate-600">{generation.message}</p>
        <button type="button" onClick={() => void generate()} className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white">Generate again</button>
      </div>
    </div>
  ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-100 lg:overflow-hidden">
      <FloorPlanWorkspace
        phase={phase} value={snapshot.value} onChange={handleEditorChange}
        readOnly={findingBuildable || startingGeneration || buildableResult !== null || generation.view !== "idle"}
        buildableResult={buildableResult}
        generation={startingGeneration ? { message: "Starting the floor-plan generator…", hints: [], candidatePlan: null } : activeViews.has(generation.view) ? { message: generation.message,
          hints: preview?.kind === "candidate" ? preview.hints : [],
          candidatePlan: preview?.kind === "attempt" ? preview.floorPlan : preview?.kind === "candidate" ? null : generation.bestPlan?.floorPlan ?? null,
          provisional: preview !== null, rejected: preview?.kind === "candidate" && preview.rejected,
          previewTitle, progress: { current: generation.trialNumber ?? undefined, label: generation.stage ?? undefined } } : null}
        generationLimits={requirements ? { maxWidth: requirements.floorWidth, maxLength: requirements.floorLength } : undefined}
        finalPlan={visibleResult?.floorPlan ?? null} defaultShowDimensions canvasOverlay={activeTab === "generate" ? terminalOverlay : null}
        className="min-h-0 flex-1 lg:h-full" canvasClassName="h-[58dvh] min-h-[320px] max-h-[680px] border-b border-slate-200 lg:h-full lg:max-h-none lg:min-h-0 lg:border-b-0"
        renderSidePanel={({ landModificationControls, roadPlacementControls, editorInspector, viewerControls }) => (
          <WorkflowSidebar activeTab={activeTab} metadata={metadata} buildableResult={buildableResult}
            requirements={requirements} roomDraftAvailable={roomDraft !== null} roadType={roadType} targetAreaInput={targetAreaInput} landArea={area(snapshot.value.landBoundary.points)}
            aspectRatio={aspectRatio} generation={generation} error={error} landModificationControls={landModificationControls}
            roadPlacementControls={roadPlacementControls} editorInspector={editorInspector}
            viewerControls={viewerControls} landValid={snapshot.isValid} findingBuildable={findingBuildable}
            startingGeneration={startingGeneration}
            onTabChange={setActiveTab} onStartFresh={() => void startFresh()} onTargetAreaInputChange={setTargetAreaInput} onApplyTargetArea={applyTargetArea}
            onRoadTypeChange={(value) => { setRoadType(value); setSnapshot(createWorkspaceSnapshot({ ...snapshot.value, roads: snapshot.value.roads.map((road) => ({ ...road, roadType: value })) })); if (buildableResult) invalidateLand(); }}
            onFindBuildableSpace={() => void findBuildable()} onEditLand={() => { invalidateLand(); setActiveTab("land"); }}
            onAspectRatioChange={(value) => { if (value !== aspectRatio && !activeViews.has(generation.view) && !startingGeneration) { setAspectRatio(value); reset(); setError(null); } }} onOpenRequirements={() => setRequirementsOpen(true)}
            onGenerate={() => void generate()} onCancel={() => { setError(null); void cancel(); }} />
        )} />
      {buildableResult && <RoomRequirementsDialog open={requirementsOpen} metadata={metadata}
        maxWidth={buildableResult.usableLand.width} maxLength={buildableResult.usableLand.length}
        initialValue={requirements ?? roomDraft}
        initialWidth={requirements?.floorWidth} initialLength={requirements?.floorLength}
        onClose={() => setRequirementsOpen(false)}
        onSave={(value) => { setRequirements(value); setRoomDraft(toRoomDraft(value)); setRequirementsOpen(false); reset(); }} />}
    </div>
  );
};
export default FloorPlanWorkspacePage;
