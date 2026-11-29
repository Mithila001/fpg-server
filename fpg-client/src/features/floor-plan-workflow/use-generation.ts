import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { FloorPlanServiceError, cancelFloorPlanGeneration, createFloorPlanJob, getFloorPlanJob, subscribeToFloorPlanEvents, type FloorPlanEventSubscription } from "../../service/floor-plan";
import type { FloorPlanGenerationRequest } from "../../types";
import { generationReducer, initialGenerationState, loadPersistedGeneration, persistGeneration } from "./generation-state";
import { usePreviewPresentation } from "./use-preview-presentation";

const active = new Set(["queued", "running", "cancellation_requested"]);
export const useGeneration = (onError: (error: unknown) => void) => {
  const [generation, dispatch] = useReducer(generationReducer, undefined, () => loadPersistedGeneration() ?? initialGenerationState);
  const { preview: displayPreview, observe: observePreview, clear: clearPreview } = usePreviewPresentation(generation.preview);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const mounted = useRef(false);
  const sequence = useRef(generation.lastSequence);
  const currentJob = useRef(generation.descriptor?.jobId ?? null);
  const errorHandler = useRef(onError);
  useEffect(() => { errorHandler.current = onError; }, [onError]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { persistGeneration(generation); }, [generation]);

  const job = generation.descriptor;
  const running = active.has(generation.view);
  useEffect(() => {
    if (!job || !running) return;
    const controller = new AbortController();
    let stream: FloorPlanEventSubscription | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 500;
    let streamVersion = 0;
    let stopped = false;

    const isCurrent = () => !stopped && !controller.signal.aborted && currentJob.current === job.jobId;
    const closeStream = () => {
      streamVersion += 1;
      const previous = stream;
      stream = null;
      previous?.close();
    };
    const stop = () => {
      stopped = true;
      closeStream();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const reconcile = async () => {
      try {
        const status = await getFloorPlanJob(job.statusUrl, { signal: controller.signal });
        if (!isCurrent()) return;
        if (status.jobId !== job.jobId) throw new Error("Job status identity mismatch");
        dispatch({ type: "status", status });
        if (!active.has(status.state) || status.state === "cancellation_requested") clearPreview();
        if (!active.has(status.state)) stop();
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof FloorPlanServiceError && error.status === 404) {
          currentJob.current = null;
          stop();
          clearPreview();
          dispatch({ type: "expired", message: "This job has expired. Start a new run to continue." });
        }
        // A transient REST failure does not cancel generation or erase its best plan.
      }
    };
    const scheduleRecovery = () => {
      if (!isCurrent() || timer !== null) return;
      closeStream();
      dispatch({ type: "connection", connection: "reconnecting" });
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, 10000);
      timer = setTimeout(async () => {
        // Keep the timer guard until reconciliation finishes.
        await reconcile();
        timer = null;
        if (isCurrent()) connect();
      }, delay);
    };
    const connect = () => {
      if (!isCurrent()) return;
      closeStream();
      const version = streamVersion;
      const valid = () => isCurrent() && version === streamVersion;
      try {
        stream = subscribeToFloorPlanEvents(job, {
          onConnectionChange: (connection) => {
            if (!valid()) return;
            if (connection === "reconnecting") scheduleRecovery();
            else if (connection !== "closed") dispatch({ type: "connection", connection });
          },
          onEvent: (event) => {
            if (!valid()) return;
            sequence.current = event.sequence;
            retryDelay = 500;
            dispatch({ type: "event", event });
            observePreview(event);
            if (event.eventType === "job.finished") stop();
          },
          onError: () => { if (valid()) scheduleRecovery(); },
          onGap: () => { if (valid()) scheduleRecovery(); },
        }, { after: sequence.current });
      } catch {
        scheduleRecovery();
      }
    };
    connect();
    void reconcile();
    return () => {
      stop();
      controller.abort();
    };
  }, [job, running, observePreview, clearPreview]);

  const reset = useCallback(() => {
    currentJob.current = null;
    sequence.current = 0;
    clearPreview();
    dispatch({ type: "reset" });
  }, [clearPreview]);
  const discard = async () => {
    if (startingRef.current) return false;
    if (job && running) {
      try {
        const status = await cancelFloorPlanGeneration(job);
        if (currentJob.current !== job.jobId || !mounted.current) return false;
        dispatch({ type: "status", status });
      } catch (error) {
        if (!(error instanceof FloorPlanServiceError && error.status === 404)) {
          errorHandler.current(error);
          return false;
        }
      }
    }
    reset();
    return true;
  };
  const start = async (request: FloorPlanGenerationRequest) => {
    if (startingRef.current || running) return;
    startingRef.current = true;
    setStarting(true);
    try {
      const created = await createFloorPlanJob(request);
      if (!mounted.current) {
        // A submission completing after navigation must not leave an untracked job.
        void cancelFloorPlanGeneration(created).catch(() => undefined);
        return;
      }
      currentJob.current = created.jobId;
      sequence.current = 0;
      clearPreview();
      dispatch({ type: "job_created", descriptor: created });
    } catch (error) {
      if (mounted.current) errorHandler.current(error);
    } finally {
      startingRef.current = false;
      if (mounted.current) setStarting(false);
    }
  };
  const cancel = async () => {
    if (!job || !running || generation.view === "cancellation_requested") return;
    try {
      const status = await cancelFloorPlanGeneration(job);
      if (mounted.current && currentJob.current === job.jobId) {
        if (!active.has(status.state) || status.state === "cancellation_requested") clearPreview();
        dispatch({ type: "status", status });
      }
    } catch (error) {
      if (mounted.current && currentJob.current === job.jobId) errorHandler.current(error);
    }
  };
  return { generation, displayPreview, starting, start, cancel, reset, discard };
};
