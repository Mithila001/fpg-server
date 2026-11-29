import Konva from "konva";
import { useEffect, useRef } from "react";

// Only interpolate presentation properties. No artificial solver states.
export const useHintPosition = (x: number, y: number) => {
  const node = useRef<Konva.Group>(null);
  const initial = useRef({ x, y });
  useEffect(() => {
    const group = node.current;
    if (!group) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      group.position({ x, y });
      return;
    }
    const tween = new Konva.Tween({ node: group, x, y, duration: 0.18, easing: Konva.Easings.EaseOut });
    tween.play();
    return () => tween.destroy();
  }, [x, y]);
  return { node, initial: initial.current };
};
