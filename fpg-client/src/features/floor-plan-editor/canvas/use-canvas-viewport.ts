import { useCallback, useEffect, useRef, useState } from "react";
import type { Point } from "../../../types";
import { clamp } from "../engine/geometry/vector";
import type { CanvasSize, CanvasViewport, WorldBounds } from "./canvas.types";

const MIN_SCALE = 0.5;
const MAX_SCALE = 80;

export const fitViewport = (
  bounds: WorldBounds,
  size: CanvasSize,
  fitPadding: number,
): CanvasViewport => {
  const availableWidth = Math.max(1, size.width - fitPadding * 2);
  const availableHeight = Math.max(1, size.height - fitPadding * 2);
  const scale = clamp(
    Math.min(availableWidth / bounds.width, availableHeight / bounds.height),
    MIN_SCALE,
    MAX_SCALE,
  );
  return {
    scale,
    x: (size.width - bounds.width * scale) / 2 - bounds.minX * scale,
    y: (size.height - bounds.height * scale) / 2 - bounds.minY * scale,
  };
};

export const recenterViewport = (
  viewport: CanvasViewport,
  oldSize: CanvasSize,
  newSize: CanvasSize,
): CanvasViewport => {
  const worldCenter = {
    x: (oldSize.width / 2 - viewport.x) / viewport.scale,
    y: (oldSize.height / 2 - viewport.y) / viewport.scale,
  };
  return {
    ...viewport,
    x: newSize.width / 2 - worldCenter.x * viewport.scale,
    y: newSize.height / 2 - worldCenter.y * viewport.scale,
  };
};

export const interpolateViewport = (from: CanvasViewport, to: CanvasViewport, progress: number): CanvasViewport => {
  const t = Math.max(0, Math.min(1, progress));
  const eased = t * t * (3 - 2 * t);
  return { scale: from.scale + (to.scale - from.scale) * eased,
    x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
};

export const useCanvasViewport = (
  bounds: WorldBounds,
  size: CanvasSize,
  fitKey: string,
  fitPadding = 48,
  animateFitMs = 0,
) => {
  const [viewport, setViewportState] = useState<CanvasViewport>({ scale: 1, x: 0, y: 0 });
  const current = useRef<CanvasViewport>({ scale: 1, x: 0, y: 0 });
  const previousFitKey = useRef<string | null>(null);
  const previousSize = useRef<CanvasSize>(size);
  const automaticFit = useRef(true);
  const animation = useRef<number | null>(null);
  const cancelAnimation = useCallback(() => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    animation.current = null;
  }, []);
  useEffect(() => cancelAnimation, [cancelAnimation]);

  const setViewport = useCallback((update: CanvasViewport | ((value: CanvasViewport) => CanvasViewport)) => {
    const next = typeof update === "function" ? update(current.current) : update;
    current.current = next;
    setViewportState(next);
  }, []);

  const { minX, minY, maxX, maxY, width, height } = bounds;
  const fittedViewport = useCallback(() => fitViewport({ minX, minY, maxX, maxY, width, height }, size, fitPadding),
    [minX, minY, maxX, maxY, width, height, size, fitPadding]);

  const fit = useCallback(() => {
    cancelAnimation();
    automaticFit.current = true;
    setViewport(fittedViewport());
  }, [cancelAnimation, fittedViewport, setViewport]);

  useEffect(() => {
    if (size.width <= 0 || size.height <= 0) return;
    const previousKey = previousFitKey.current;
    const phaseChanged = previousKey !== fitKey;
    const resized = previousSize.current.width !== size.width || previousSize.current.height !== size.height;
    const oldSize = previousSize.current;
    previousFitKey.current = fitKey;
    previousSize.current = size;
    if (phaseChanged) {
      cancelAnimation();
      automaticFit.current = true;
      const target = fittedViewport();
      if (!previousKey || !animateFitMs || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        setViewport(target);
        return;
      }
      const from = current.current;
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / animateFitMs);
        setViewport(interpolateViewport(from, target, progress));
        animation.current = progress < 1 ? requestAnimationFrame(tick) : null;
      };
      animation.current = requestAnimationFrame(tick);
    } else if (resized && automaticFit.current) {
      cancelAnimation();
      setViewport(fittedViewport());
    } else if (resized) {
      setViewport((value) => recenterViewport(value, oldSize, size));
    } else if (automaticFit.current && animation.current === null) {
      setViewport(fittedViewport());
    }
  }, [fitKey, fittedViewport, size, animateFitMs, cancelAnimation, setViewport]);

  const markNavigated = useCallback(() => {
    cancelAnimation();
    automaticFit.current = false;
  }, [cancelAnimation]);
  const zoomAt = useCallback((screenPoint: Point, factor: number) => {
    markNavigated();
    setViewport((value) => {
      const scale = clamp(value.scale * factor, MIN_SCALE, MAX_SCALE);
      return {
        scale,
        x: screenPoint.x - ((screenPoint.x - value.x) / value.scale) * scale,
        y: screenPoint.y - ((screenPoint.y - value.y) / value.scale) * scale,
      };
    });
  }, [markNavigated, setViewport]);

  return { viewport, setViewport, fit, zoomAt, markNavigated };
};
