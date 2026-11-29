import Konva from "konva";
import { useEffect, useRef, useState } from "react";
import { Group, Layer } from "react-konva";
import type { BuildableSpaceResult, Point } from "../../../../types";
import type { EditorRoadPlacement } from "../../engine/model/editor-state";
import { BuildableLandLayer } from "../layers/BuildableLandLayer";
import { LandBoundaryLayer } from "../layers/LandBoundaryLayer";
import { LandDimensionLayer } from "../layers/LandDimensionLayer";
import { RoadLayer } from "../layers/RoadLayer";
import { UsableLandLayer } from "../layers/UsableLandLayer";
import { SetbackLayer } from "../layers/SetbackLayer";

interface BuildableReviewSceneProps {
  landBoundary: Point[];
  road: EditorRoadPlacement | null;
  result?: BuildableSpaceResult | null;
  scale: number;
  showDimensions?: boolean;
  muted?: boolean;
  visible?: boolean;
}

export const BuildableReviewScene = ({
  landBoundary,
  road,
  result,
  scale,
  showDimensions = true,
  muted = false,
  visible = true,
}: BuildableReviewSceneProps) => {
  const group = useRef<Konva.Group>(null);
  const [initialOpacity] = useState(visible ? 1 : 0);
  useEffect(() => {
    const node = group.current;
    if (!node) return;
    const opacity = visible ? 1 : 0;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      node.opacity(opacity);
      return;
    }
    const tween = new Konva.Tween({ node, opacity, duration: 0.65, easing: Konva.Easings.EaseInOut });
    tween.play();
    return () => tween.destroy();
  }, [visible]);
  return (
  <Layer listening={false}>
    <Group ref={group} opacity={initialOpacity}>
    <RoadLayer
      boundary={landBoundary}
      road={road}
      preview={null}
      scale={scale}
    />
    <LandBoundaryLayer
      points={landBoundary}
      scale={scale}
      showVertexLabels={!muted}
      muted={muted}
    />
    {result && (
      <>
        <BuildableLandLayer
          points={result.buildableLand.boundary.points}
          scale={scale}
        />
        <UsableLandLayer
          points={result.usableLand.boundary.points}
          scale={scale}
        />
      </>
    )}
    {showDimensions && (
      <>
        <LandDimensionLayer points={landBoundary} scale={scale} />
        {result && <SetbackLayer points={landBoundary} setbacks={result.buildableLand.edgeSetbacks} scale={scale} />}
        {result && (
          <LandDimensionLayer
            points={result.usableLand.boundary.points}
            scale={scale}
            color="#1d4ed8"
            offsetPx={18}
            placement="inside"
            edgeIndexes={[0, 1]}
          />
        )}
      </>
    )}
    </Group>
  </Layer>
  );
};
