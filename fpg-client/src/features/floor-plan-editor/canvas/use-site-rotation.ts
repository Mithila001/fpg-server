import { useEffect, useRef, useState } from "react";

export const SITE_FOCUS_MS = 1600;

// Rotate only the view. Generation and the camera's fit are independent of
// solver progress; an early result never waits for the animation.
export const useSiteRotation = (target: number, planView: boolean): number => {
  const [angle, setAngle] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    const update = (value: number) => {
      current.current = value;
      setAngle(value);
    };
    if (!planView || from === target || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      update(target);
      return;
    }
    const start = performance.now();
    let frame: number;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / SITE_FOCUS_MS));
      const eased = t * t * (3 - 2 * t);
      update(t === 1 ? target : from + (target - from) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, planView]);
  return planView ? angle : 0;
};
