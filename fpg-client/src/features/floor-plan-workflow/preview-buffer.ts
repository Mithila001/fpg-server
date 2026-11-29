import type { GenerationPreview, GenerationSseEvent } from "../../types";

export const PREVIEW_INTERVAL_MS = 180;
export const MAX_PENDING_PREVIEWS = 4;

// Keep actual stage observations in order; coalesce rapid search samples instead
// of replaying an unbounded animation backlog on reconnect.
export const enqueuePreview = (pending: GenerationPreview[], frame: GenerationPreview): GenerationPreview[] => {
  const tail = pending.at(-1);
  if (tail?.kind === "candidate" && tail.phase === "search" &&
      frame.kind === "candidate" && frame.phase === "search") {
    return [...pending.slice(0, -1), frame];
  }
  return [...pending, frame].slice(-MAX_PENDING_PREVIEWS);
};

export const markCandidateOutcome = (preview: GenerationPreview | null, event: GenerationSseEvent): GenerationPreview | null => {
  if (event.eventType !== "candidate.evaluated" || preview?.kind !== "candidate" ||
      preview.trialNumber !== event.trialNumber) return preview;
  const rejected = event.candidateStatus !== "completed";
  return preview.rejected === rejected ? preview : { ...preview, rejected };
};
