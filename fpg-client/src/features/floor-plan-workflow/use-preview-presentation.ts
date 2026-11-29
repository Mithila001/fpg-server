import { useCallback, useEffect, useRef, useState } from "react";
import type { GenerationPreview, GenerationSseEvent } from "../../types";
import { enqueuePreview, markCandidateOutcome, PREVIEW_INTERVAL_MS } from "./preview-buffer";

// Presentation only. SSE processing and the authoritative reducer never wait for
// these transitions. A terminal event or cancellation discards queued frames.
export const usePreviewPresentation = (initial: GenerationPreview | null) => {
  const [preview, setPreview] = useState(initial);
  const current = useRef(initial);
  const pending = useRef<GenerationPreview[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const publish = useCallback((frame: GenerationPreview | null) => {
    current.current = frame;
    setPreview(frame);
  }, []);
  const clearPending = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pending.current = [];
  }, []);
  const clear = useCallback(() => {
    clearPending();
    publish(null);
  }, [clearPending, publish]);
  useEffect(() => clearPending, [clearPending]);

  const observe = useCallback((event: GenerationSseEvent) => {
    if (event.eventType === "job.finished" || event.eventType === "job.cancellation_requested") {
      clear();
      return;
    }
    if (event.preview) {
      if (timer.current !== null) {
        pending.current = enqueuePreview(pending.current, event.preview);
        return;
      }
      publish(event.preview);
      const advance = () => {
        timer.current = null;
        const frame = pending.current.shift();
        if (!frame) return;
        publish(frame);
        timer.current = setTimeout(advance, PREVIEW_INTERVAL_MS);
      };
      timer.current = setTimeout(advance, PREVIEW_INTERVAL_MS);
      return;
    }
    if (event.eventType === "candidate.evaluated") {
      pending.current = pending.current.map((frame) => markCandidateOutcome(frame, event) ?? frame);
      const updated = markCandidateOutcome(current.current, event);
      if (updated !== current.current) publish(updated);
    }
  }, [clear, publish]);

  return { preview, observe, clear };
};
