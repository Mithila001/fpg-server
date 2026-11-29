import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { FloorPlanServiceError, cancelFloorPlanGeneration, createFloorPlanJob, getFloorPlanJob, subscribeToFloorPlanEvents, type FloorPlanEventSubscription } from "../../service/floor-plan";
import type { FloorPlanGenerationRequest, GenerationJobDescriptor } from "../../types";
import { generationReducer, initialGenerationState, loadPersistedGeneration, persistGeneration } from "./generation-state";

const active = new Set(["queued", "running", "cancellation_requested"]);
export const useGeneration = (onError: (error: unknown) => void) => {
  const [generation, dispatch] = useReducer(generationReducer, undefined, () => loadPersistedGeneration() ?? initialGenerationState);
  const [starting, setStarting] = useState(false);
  const subscription = useRef<FloorPlanEventSubscription | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequence = useRef(generation.lastSequence);
  const currentJob = useRef(generation.descriptor?.jobId ?? null);
  const errorHandler = useRef(onError); errorHandler.current = onError;
  useEffect(() => { persistGeneration(generation); }, [generation]);
  const close = useCallback(() => {
    if (retry.current) clearTimeout(retry.current);
    retry.current = null; subscription.current?.close(); subscription.current = null;
  }, []);
  const reconcile = useCallback(async (job: GenerationJobDescriptor) => {
    try {
      const status = await getFloorPlanJob(job.statusUrl);
      if (currentJob.current !== job.jobId) return null;
      if (status.jobId !== job.jobId) throw new Error("Job status identity mismatch");
      dispatch({ type: "status", status });
      if (!active.has(status.state)) close();
      return status;
    } catch (error) {
      if (currentJob.current !== job.jobId) return null;
      if (error instanceof FloorPlanServiceError && error.status === 404) {
        currentJob.current = null; close(); dispatch({ type: "expired", message: "This job has expired. Start a new run to continue." });
      } else errorHandler.current(error);
      return null;
    }
  }, [close]);
  const connect = useCallback((job: GenerationJobDescriptor) => {
    close();
    let reconnecting = false;
    let checking = false;
    const reconcileUntilAvailable = () => {
      if (checking) return;
      checking = true;
      void reconcile(job).then((status) => {
        checking = false;
        if (!status && reconnecting && currentJob.current === job.jobId) retry.current = setTimeout(() => {
          retry.current = null; reconcileUntilAvailable();
        }, 3000);
      });
    };
    subscription.current = subscribeToFloorPlanEvents(job, {
      onConnectionChange: (connection) => {
        if (currentJob.current !== job.jobId) return;
        reconnecting = connection === "reconnecting";
        dispatch({ type: "connection", connection });
        if (connection === "open" && retry.current) { clearTimeout(retry.current); retry.current = null; }
        if (connection === "reconnecting" && !retry.current) reconcileUntilAvailable();
      },
      onEvent: (event) => {
        if (currentJob.current !== job.jobId) return;
        sequence.current = event.sequence; dispatch({ type: "event", event });
        if (event.eventType === "job.finished") void reconcile(job);
      },
      onError: (error) => { errorHandler.current(error); void reconcile(job); },
      onGap: () => {
        void reconcile(job).then((status) => {
          if ((!status || active.has(status.state)) && currentJob.current === job.jobId) {
            retry.current = setTimeout(() => connect(job), 1000);
          }
        });
      },
    }, { after: sequence.current });
  }, [close, reconcile]);
  useEffect(() => {
    const job = generation.descriptor;
    if (!job || !active.has(generation.view) || subscription.current) return;
    connect(job);
    void reconcile(job);
  }, [generation.descriptor, generation.view, connect, reconcile]);
  useEffect(() => () => { close(); }, [close]);
  const reset = useCallback(() => { currentJob.current = null; close(); sequence.current = 0; dispatch({ type: "reset" }); }, [close]);
  const discard = () => {
    if (generation.descriptor && active.has(generation.view)) {
      void cancelFloorPlanGeneration(generation.descriptor).catch(errorHandler.current);
    }
    reset();
  };
  const start = async (request: FloorPlanGenerationRequest) => {
    reset(); setStarting(true);
    try {
      const job = await createFloorPlanJob(request); currentJob.current = job.jobId;
      dispatch({ type: "job_created", descriptor: job }); connect(job);
    } catch (error) { errorHandler.current(error); }
    finally { setStarting(false); }
  };
  const cancel = async () => {
    const job = generation.descriptor; if (!job) return;
    try { const status = await cancelFloorPlanGeneration(job); if (currentJob.current === job.jobId) { dispatch({ type: "status", status });
        if (!active.has(status.state)) close(); }
    } catch (error) { errorHandler.current(error); void reconcile(job); }
  };
  return { generation, starting, start, cancel, reset, discard };
};
