import type { BuildableSpaceRequest } from "../../../../types";
import type { EditorConfig } from "./editor-state";

export const DEFAULT_EDITOR_CONFIG: EditorConfig = {
  minVertices: 4,
  maxVertices: 32,
  minimumEdgeLength: 1,
  gridStep: 1,
  roadSnapDistance: 6,
  roadWidth: 20,
  roadLength: 500,
  roadGap: 1.2,
};

export const DEFAULT_EDITOR_VALUE: BuildableSpaceRequest = {
  landBoundary: {
    points: [
      { x: 0, y: 0 },
      { x: 180, y: 0 },
      { x: 180, y: 240 },
      { x: 0, y: 240 },
    ],
  },
  roads: [],
};
