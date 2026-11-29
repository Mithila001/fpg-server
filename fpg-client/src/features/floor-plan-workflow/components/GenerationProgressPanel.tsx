import type { GenerationRunState } from "../generation-state";

const stages = [
  { label: "Prepare", matches: ["configuration", "preprocessing"] },
  { label: "Search", matches: ["candidate_search", "candidate_circulation", "candidate_specification", "candidate_scoring"] },
  { label: "Solve", matches: ["initial"] },
  { label: "Refine", matches: ["refinement", "refinement_a", "refinement_1", "post_processing"] },
  { label: "Openings", matches: ["openings"] },
  { label: "Evaluate", matches: ["scoring"] },
];
const activeStates = new Set(["queued", "running", "cancellation_requested"]);
const stopLabels: Record<string, string> = {
  ideal_score_reached: "Target score reached",
  candidate_trial_limit_reached: "Candidate search limit reached",
  overall_time_limit_reached: "Time limit reached",
  user_cancellation: "Cancelled by user",
  interrupted: "Server interrupted the run",
  invalid_requirements: "Requirements could not be prepared",
};
const scoreLabel = (score: number | null) => score === null ? "--" : score.toFixed(1);

export const GenerationProgressPanel = ({ state, starting }: { state: GenerationRunState; starting: boolean }) => {
  const live = starting || activeStates.has(state.view);
  const stats = state.statistics;
  const activeStage = state.view === "running" ? stages.findIndex((stage) => stage.matches.includes(state.stage ?? "") || (stage.label === "Refine" && (state.stage ?? "").startsWith("refinement_"))) : -1;
  const title = starting ? "Submitting request" : state.view === "queued" ? "Queued" :
    state.view === "cancellation_requested" ? "Stopping" : state.view === "running" ? "Generating" :
    state.view === "completed" ? "Generation complete" : state.view === "cancelled" ? "Cancelled" :
    state.view === "expired" ? "Job expired" : "Generation failed";
  const connection = state.connection === "open" ? "Live" : state.connection === "reconnecting" ? "Reconnecting" : "Connecting";
  const outcome = state.status?.outcome;
  const resultTitle = outcome === "ideal_plan_found" ? "Ideal plan" : !live ? "Best available plan" : "Current best plan";
  return (
    <section className="space-y-3 border-t border-slate-200 pt-4" aria-label="Generation progress">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {live && <span className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className={`h-2 w-2 rounded-full ${state.connection === "open" ? "bg-emerald-600" : "bg-amber-500 motion-safe:animate-pulse"}`} />
          {starting ? "Connecting" : connection}
        </span>}
      </div>
      <p className="text-xs leading-relaxed text-slate-600" role="status">{starting ? "Submitting floor requirements to the server." : state.connection === "reconnecting" && live ? "Connection lost. The server may still be generating." : state.message}</p>
      {live && (
        <ol className="grid grid-cols-3 gap-1.5 text-xs" aria-label="Current generation stage">
          {stages.map((stage, index) => (
            <li key={stage.label} aria-current={index === activeStage ? "step" : undefined}
              className={`relative isolate overflow-hidden rounded-md px-2 py-1.5 text-center ${index === activeStage ? "bg-indigo-600 font-semibold text-white" : "bg-slate-100 text-slate-600"}`}>
              {stage.label}
              {index === activeStage && (
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <rect className="generation-stage-tracer" x="1" y="1" width="98" height="26" rx="5" fill="none"
                    stroke="#c7d2fe" strokeWidth="1.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" pathLength="100" strokeDasharray="14 86" />
                </svg>
              )}
            </li>
          ))}
        </ol>
      )}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-lg bg-slate-50 p-3">
        <div><dt className="text-xs text-slate-500">Candidates evaluated</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{stats.evaluated}</dd></div>
        <div><dt className="text-xs text-slate-500">Solver attempts</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{stats.attempts}</dd></div>
        <div><dt className="text-xs text-slate-500">Best candidate score</dt><dd className="mt-1 text-base font-semibold tabular-nums">{scoreLabel(stats.bestCandidateScore)}</dd></div>
        <div><dt className="text-xs text-slate-500">Critical-passing attempts</dt><dd className="mt-1 text-base font-semibold tabular-nums">{stats.eligibleAttempts}</dd></div>
      </dl>
      {live && state.trialNumber !== null && <p className="text-xs tabular-nums text-slate-500">
        Trial {state.trialNumber}{state.candidateNumber !== null && ` / Candidate ${state.candidateNumber}`}{state.attemptNumber !== null && ` / Attempt ${state.attemptNumber}`}
      </p>}
      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer">Run statistics</summary>
        <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 tabular-nums">
          <dt>Rejected candidates</dt><dd className="text-right">{stats.rejected}</dd>
          <dt>Candidate failures</dt><dd className="text-right">{stats.candidateFailures}</dd>
          <dt>Accepted candidates</dt><dd className="text-right">{stats.accepted}</dd>
          <dt>Completed attempts</dt><dd className="text-right">{stats.finishedAttempts}</dd>
          <dt>Failed attempts</dt><dd className="text-right">{stats.failedAttempts}</dd>
          <dt>Last candidate score</dt><dd className="text-right">{scoreLabel(stats.lastCandidateScore)}</dd>
        </dl>
        <p className="mt-2 text-slate-500">Counts reflect received events, including replayed events.</p>
      </details>
      {state.warning && live && <p className="border-l-2 border-amber-400 pl-2 text-xs text-amber-800">{state.warning}</p>}
      {live && state.preview && <p className="rounded-md border border-indigo-100 bg-indigo-50 px-2.5 py-2 text-xs text-indigo-800">
        {state.preview.kind === "candidate" ? "Canvas shows sampled room positions, not a solved plan." : "Canvas shows provisional solver geometry, not yet validated."}
      </p>}
      {state.bestPlan ? (
        <div className="border-t border-slate-200 pt-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">{resultTitle}</h3>
            <strong className="text-2xl font-semibold tabular-nums text-indigo-700">{state.bestPlan.score.toFixed(1)}<span className="text-xs font-normal text-slate-500"> / 100</span></strong>
          </div>
          <p className="mt-1 text-xs text-slate-600">{state.bestPlan.passedCritical ? "Critical checks passed" : "Critical checks not passed"} · Candidate {state.bestPlan.candidateNumber}, attempt {state.bestPlan.attemptNumber}</p>
        </div>
      ) : live ? (
        <p className="border-t border-slate-200 pt-3 text-xs text-slate-500">The first eligible result will appear here when it passes critical checks.</p>
      ) : null}
      {!live && state.status?.stopReason && <p className="text-xs text-slate-600">Stopped: {stopLabels[state.status.stopReason] ?? state.status.stopReason.replaceAll("_", " ")}</p>}
    </section>
  );
};
