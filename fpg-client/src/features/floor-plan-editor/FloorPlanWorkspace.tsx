import { useMemo, useState } from "react";
import { FloorPlanCanvas } from "./canvas/FloorPlanCanvas";
import { boundsFromPoints, mergeBounds } from "./canvas/canvas-bounds";
import { generationEnvelope } from "./canvas/generation-envelope";
import { flipViewY, toViewBuildable, toViewDimension, toViewPlan } from "./canvas/view-coordinates";
import { buildRoadPolygon } from "./engine/geometry/road";
import { BuildableReviewScene } from "./canvas/scenes/BuildableReviewScene";
import { FinalPlanScene } from "./canvas/scenes/FinalPlanScene";
import { GenerationScene } from "./canvas/scenes/GenerationScene";
import { LandEditingScene } from "./canvas/scenes/LandEditingScene";
import { useEditorController } from "./controller/use-editor-controller";
import { createPlanDimensions } from "./display/plan-dimensions";
import { ProcessingOverlay } from "./overlays/ProcessingOverlay";
import { ResultMessageOverlay } from "./overlays/ResultMessageOverlay";
import { EditorInspector } from "./panels/EditorInspector";
import { LandModificationToolbar, RoadPlacementToolbar } from "./panels/EditorToolbar";
import { ViewerToolbar } from "./panels/ViewerToolbar";
import type { FloorPlanWorkspaceProps } from "./types/workspace.types";

export const FloorPlanWorkspace = ({
  phase,
  value,
  initialValue,
  onChange,
  minVertices,
  maxVertices,
  readOnly = false,
  className = "",
  buildableResult: modelBuildableResult,
  generation,
  generationLimits,
  finalPlan: modelFinalPlan,
  planDimensions,
  showDimensions,
  defaultShowDimensions = false,
  onShowDimensionsChange,
  noResultMessage = "The generation run completed without a usable floor plan.",
  showGrid = true,
  canvasClassName = "",
  canvasOverlay: providedCanvasOverlay,
  renderSidePanel,
  footer,
}: FloorPlanWorkspaceProps) => {
  const editingEnabled = phase === "editing-land" && !readOnly;
  const editor = useEditorController({
    value,
    initialValue,
    onChange,
    minVertices,
    maxVertices,
    readOnly: !editingEnabled,
  });
  const [internalShowDimensions, setInternalShowDimensions] = useState(
    defaultShowDimensions,
  );
  const dimensionsVisible = showDimensions ?? internalShowDimensions;
  const [gridVisible, setGridVisible] = useState(true);
  const landBoundary = useMemo(() => editor.state.document.boundary.points.map(flipViewY), [editor.state.document.boundary.points]);
  const viewEditorState = { ...editor.state, document: { ...editor.state.document, boundary: { points: landBoundary } } };
  const buildableResult = useMemo(() => modelBuildableResult ? toViewBuildable(modelBuildableResult) : null, [modelBuildableResult]);
  const finalPlan = useMemo(() => modelFinalPlan ? toViewPlan(modelFinalPlan) : null, [modelFinalPlan]);
  const hints = useMemo(() => (generation?.hints ?? []).map(flipViewY), [generation?.hints]);
  const modelCandidatePlan = generation?.candidatePlan;
  const candidatePlan = useMemo(() => modelCandidatePlan ? toViewPlan(modelCandidatePlan) : null, [modelCandidatePlan]);
  const road = editor.state.document.road;
  const roadBounds = useMemo(() => {
    const points = road ? buildRoadPolygon(landBoundary, road) : null;
    return points ? boundsFromPoints(points) : null;
  }, [landBoundary, road]);
  const envelopeWidth = generationLimits?.maxWidth ?? buildableResult?.usableLand.width;
  const envelopeLength = generationLimits?.maxLength ?? buildableResult?.usableLand.length;
  const localEnvelope = useMemo(() => envelopeWidth && envelopeLength
    ? generationEnvelope({ maxWidth: envelopeWidth, maxLength: envelopeLength }).map(flipViewY) : [], [envelopeWidth, envelopeLength]);

  const dimensions = useMemo(() => {
    if (planDimensions !== undefined) return planDimensions.map(toViewDimension);
    return finalPlan ? createPlanDimensions(finalPlan) : [];
  }, [finalPlan, planDimensions]);

  const bounds = useMemo(() => {
    const landBounds = boundsFromPoints(landBoundary);
    const buildableBounds = buildableResult
      ? boundsFromPoints(buildableResult.buildableLand.boundary.points)
      : null;
    const usableBounds = buildableResult
      ? boundsFromPoints(buildableResult.usableLand.boundary.points)
      : null;
    const candidateBounds = candidatePlan
      ? boundsFromPoints(candidatePlan.boundary.points)
      : null;
    const hintBounds = hints.length > 0 ? boundsFromPoints(hints) : null;
    const finalBounds = finalPlan
      ? boundsFromPoints(finalPlan.boundary.points)
      : null;

    switch (phase) {
      case "editing-land":
        return mergeBounds([landBounds, roadBounds]);
      case "buildable-review":
      case "no-result":
        return mergeBounds([landBounds, roadBounds, buildableBounds, usableBounds]);
      case "generating":
        return mergeBounds([localEnvelope.length ? boundsFromPoints(localEnvelope) : null, candidateBounds, hintBounds]);
      case "final-plan":
        return finalBounds ?? landBounds;
      default:
        return landBounds;
    }
  }, [
    buildableResult,
    candidatePlan,
    finalPlan,
    hints,
    landBoundary,
    localEnvelope,
    roadBounds,
    phase,
  ]);

  const fitKey = useMemo(() => {
    switch (phase) {
      case "buildable-review":
        return `buildable-review:${JSON.stringify(buildableResult?.usableLand.boundary.points ?? [])}`;
      case "generating":
        return `generating:${envelopeWidth ?? 0}:${envelopeLength ?? 0}`;
      case "final-plan":
        return `final-plan:${JSON.stringify(finalPlan?.boundary.points ?? [])}`;
      default:
        return phase;
    }
  }, [
    buildableResult?.usableLand.boundary.points,
    envelopeWidth,
    envelopeLength,
    finalPlan?.boundary.points,
    phase,
  ]);

  const changeDimensionsVisibility = (visible: boolean) => {
    if (showDimensions === undefined) setInternalShowDimensions(visible);
    onShowDimensionsChange?.(visible);
  };

  const landModificationControls = phase === "editing-land" ? (
    <LandModificationToolbar
      mode={editor.state.mode}
      vertexCount={editor.state.document.boundary.points.length}
      minVertices={editor.config.minVertices}
      maxVertices={editor.config.maxVertices}
      readOnly={readOnly}
      onModeChange={editor.actions.setMode}
      onAddVertex={editor.actions.addVertex}
      onRemoveVertex={editor.actions.removeSelectedVertex}
    />
  ) : null;

  const roadPlacementControls = phase === "editing-land" ? (
    <RoadPlacementToolbar
      mode={editor.state.mode}
      hasRoad={editor.state.document.road !== null}
      readOnly={readOnly}
      onModeChange={editor.actions.setMode}
      onClearRoad={editor.actions.clearRoad}
    />
  ) : null;

  const editorInspector = phase === "editing-land" ? <EditorInspector state={editor.state} readOnly={!editingEnabled} onMoveVertex={editor.actions.moveVertex} /> : null;

  const viewerControls =
    ((phase === "final-plan" && finalPlan) || phase === "buildable-review") ? (
      <ViewerToolbar
        label={phase === "buildable-review" ? "Site dimensions and setbacks" : "Room and plan dimensions"}
        showDimensions={dimensionsVisible}
        onShowDimensionsChange={changeDimensionsVisibility}
      />
    ) : null;

  const canvasOverlay =
    providedCanvasOverlay ??
    (renderSidePanel === undefined
      ? phase === "generating"
        ? (
            <ProcessingOverlay
              title={generation?.title}
              message={generation?.message ?? "Preparing the generation run..."}
              progress={generation?.progress}
            />
          )
        : phase === "no-result"
          ? <ResultMessageOverlay message={noResultMessage} />
          : phase === "final-plan" && !finalPlan
            ? (
                <ResultMessageOverlay
                  title="Final floor plan unavailable"
                  message="The workspace is in final-plan mode, but no final floor-plan data was provided."
                />
              )
            : null
      : null);

  const canvas = (
    <FloorPlanCanvas
      bounds={bounds}
      fitKey={fitKey}
      interaction="navigate"
      showGrid={showGrid && gridVisible}
      onToggleGrid={showGrid ? () => setGridVisible((visible) => !visible) : undefined}
      showFrontDirection={phase === "generating" || phase === "final-plan"}
      fitPadding={phase === "final-plan" && dimensionsVisible ? 88 : 48}
      overlay={canvasOverlay}
      legend={(phase === "final-plan" && finalPlan) || (phase === "generating" && candidatePlan) ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg border border-slate-200/80 bg-white/90 px-2.5 py-2 text-[9px] font-bold text-slate-600 shadow-sm backdrop-blur">
          {phase === "generating" && <span className="basis-full font-semibold">{generation?.previewTitle ?? "Latest plan"}{generation?.provisional ? " · provisional, not validated" : ""}</span>}
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-orange-600" /> Main entrance</span>
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-amber-600" /> Secondary entrance</span>
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-violet-600" /> Door</span>
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-sky-600" /> Window</span>
        </div>
      ) : phase === "buildable-review" ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm">
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-slate-800" /> Land</span>
          <span className="flex items-center gap-1"><span className="w-3 border-t-2 border-dashed border-emerald-600" /> Buildable</span>
          <span className="flex items-center gap-1"><span className="h-0.5 w-3 bg-blue-600" /> Usable</span>
        </div>
      ) : phase === "generating" ? (
        <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">{generation?.previewTitle ?? "Maximum floor envelope · awaiting first eligible plan"}{generation?.provisional ? " · preview" : ""}</div>
      ) : undefined}
      className={canvasClassName}
      onPointerMove={
        editingEnabled && editor.state.mode === "place-road"
          ? (point) => editor.actions.previewRoadAt(point ? flipViewY(point) : null)
          : undefined
      }
      onPointerLeave={
        editingEnabled
          ? () => editor.actions.previewRoadAt(null)
          : undefined
      }
      onPrimaryPointerDown={
        editingEnabled
          ? ({ isBackground }) => {
              if (editor.state.mode === "place-road") {
                editor.actions.placePreviewRoad();
                return;
              }
              if (isBackground) editor.actions.selectVertex(null);
            }
          : undefined
      }
    >
      {({ scale }) => {
        switch (phase) {
          case "editing-land":
            return (
              <LandEditingScene
                state={viewEditorState}
                readOnly={!editingEnabled}
                scale={scale}
                onSelectVertex={editor.actions.selectVertex}
                onMoveVertex={(index, point) => editor.actions.moveVertex(index, flipViewY(point))}
              />
            );
          case "buildable-review":
          case "no-result":
            return (
              <BuildableReviewScene
                landBoundary={landBoundary}
                road={editor.state.document.road}
                result={buildableResult}
                scale={scale}
                showDimensions={dimensionsVisible}
              />
            );
          case "generating":
            return (
              <GenerationScene
                hints={hints}
                candidatePlan={candidatePlan}
                provisional={generation?.provisional}
                rejected={generation?.rejected}
                floorBoundary={localEnvelope}
                scale={scale}
              />
            );
          case "final-plan":
            return finalPlan ? (
              <FinalPlanScene
                plan={finalPlan}
                scale={scale}
                dimensions={dimensions}
                showDimensions={dimensionsVisible}
              />
            ) : (
              <BuildableReviewScene
                landBoundary={landBoundary}
                road={editor.state.document.road}
                result={buildableResult}
                scale={scale}
                showDimensions={false}
                muted
              />
            );
          default:
            return null;
        }
      }}
    </FloorPlanCanvas>
  );

  return (
    <section
      className={
        renderSidePanel
          ? `grid min-h-0 lg:grid-cols-[minmax(0,1fr)_clamp(300px,25vw,390px)] ${className}`
          : `space-y-3 ${className}`
      }
    >
      {renderSidePanel ? (
        <>
          <div className="min-h-0 min-w-0">{canvas}</div>
          {renderSidePanel({ landModificationControls, roadPlacementControls, editorInspector, viewerControls })}
        </>
      ) : (
        <>
          {landModificationControls}
          {roadPlacementControls}
          {editorInspector}
          {viewerControls}
          {canvas}
        </>
      )}
      {footer}
    </section>
  );
};
