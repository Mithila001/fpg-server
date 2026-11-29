"""FIFO scheduling and transactional job/event updates in the HTTP process."""

import asyncio
import copy
import json
import logging
from collections import deque
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic import ValidationError

from app.config.codec import CoreConfigCodec
from app.config.profile import effective_flow
from app.contracts import JobSnapshot, PlanResult
from app.database.store import JobStore
from app.generation.supervisor import run_worker

log = logging.getLogger(__name__)


def now():
    return datetime.now(UTC).isoformat()


class JobManager:
    def __init__(self, store: JobStore, profile: dict, workers: int, queue_size: int,
                 retention: int, grace: float):
        self.store, self.profile = store, profile
        self.workers, self.queue_size, self.retention, self.grace = workers, queue_size, retention, grace
        self.queue = deque()
        self.wakeup = asyncio.Event()
        self.events_changed = asyncio.Event()
        self.active = {}
        self.reservations = {}
        self.tasks = []
        self.stopping = False

    async def start(self):
        for row in self.store.nonterminal():
            snapshot = json.loads(row["snapshot"])
            self.finish(snapshot, "failed", "interrupted", "interrupted")
        self.tasks = [asyncio.create_task(self.worker()) for _ in range(self.workers)]
        self.tasks.append(asyncio.create_task(self.reap()))

    async def shutdown(self):
        self.stopping = True
        for job_id in list(self.queue):
            snapshot = self.snapshot(job_id)
            self.finish(snapshot, "failed", "interrupted", "interrupted")
        self.queue.clear()
        for cancellation in self.active.values():
            cancellation.set()
        self.wakeup.set()
        if self.tasks:
            self.tasks[-1].cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)

    def snapshot(self, job_id):
        row = self.store.get(job_id)
        return json.loads(row["snapshot"]) if row else None

    def notify_events(self):
        # Broadcast only after a committed append. Each stream captures the
        # current signal before reading its own durable cursor.
        changed = self.events_changed
        self.events_changed = asyncio.Event()
        changed.set()

    def emit(self, snapshot, event, terminal=False):
        timestamp = now()
        snapshot["updated_at"] = timestamp
        self.store.append(snapshot["job_id"], timestamp, snapshot, event, terminal)
        self.notify_events()

    def submit(self, request):
        if self.stopping or len(self.queue) >= self.queue_size:
            return None
        job_id, timestamp = str(uuid4()), now()
        config = copy.deepcopy(self.profile)
        config["effective_flow_configuration"] = effective_flow(config["flow_configuration"], request)
        config["server_snapshot_sha256"] = CoreConfigCodec.hash_payload(config)
        snapshot = JobSnapshot(job_id=job_id, state="queued", created_at=timestamp,
                               updated_at=timestamp).model_dump(mode="json")
        self.store.create(job_id, timestamp, request, config, snapshot, {"type": "job.queued"})
        self.notify_events()
        self.queue.append(job_id)
        self.wakeup.set()
        log.info("job queued", extra={"job_id": job_id, "state": "queued"})
        return snapshot

    def cancel(self, job_id):
        snapshot = self.snapshot(job_id)
        if snapshot is None or snapshot["state"] in ("completed", "failed", "cancelled", "cancellation_requested"):
            return snapshot
        if snapshot["state"] == "queued":
            self.queue.remove(job_id)
            self.finish(snapshot, "cancelled", "user_cancellation")
        else:
            snapshot["state"] = "cancellation_requested"
            self.emit(snapshot, {"type": "job.cancellation_requested"})
            self.active[job_id].set()
        return snapshot

    def finish(self, snapshot, state, reason, code=None, stage=None):
        snapshot["state"] = state
        snapshot["stop_reason"] = reason
        snapshot["outcome"] = ("ideal_plan_found" if reason == "ideal_score_reached" else
                               "best_plan_returned" if snapshot["best_plan"] else "no_floor_plan_found")
        if code:
            message = ("The floor-plan requirements could not be prepared." if code == "invalid_requirements"
                       else "Generation could not be completed.")
            snapshot["error"] = {"code": code, "message": message, "stage": stage}
        timestamp = now()
        snapshot["updated_at"] = timestamp
        self.store.append(snapshot["job_id"], timestamp, snapshot,
                          {"type": "job.finished", "snapshot": snapshot}, terminal=True)
        self.notify_events()
        log.info("job finished", extra={"job_id": snapshot["job_id"], "state": state, "reason": reason})

    async def worker(self):
        while not self.stopping:
            if not self.queue:
                self.wakeup.clear()
                await self.wakeup.wait()
                continue
            job_id = self.queue.popleft()
            row = self.store.get(job_id)
            snapshot = json.loads(row["snapshot"])
            cancellation = self.active[job_id] = asyncio.Event()
            snapshot["state"] = "running"
            self.emit(snapshot, {"type": "job.started"})
            stages = {}
            terminal_message = None

            async def on_message(message):
                nonlocal terminal_message
                if cancellation.is_set():
                    return
                kind = message["kind"]
                event = None
                if kind == "stage":
                    event = {"type": "stage.started", "stage": message["stage"]}
                elif kind == "profiles":
                    event = {"type": "stage.finished", "stage": "configuration", "details": message["profiles"]}
                elif kind == "preprocessing":
                    event = {"type": "stage.finished", "stage": "preprocessing",
                             "duration_ms": message["duration_ms"]}
                elif kind == "preview":
                    # Preview validation failures must not invalidate a generation run.
                    try:
                        self.emit(snapshot, message["event"])
                    except ValidationError:
                        log.warning("Invalid spatial preview omitted", extra={"job_id": job_id})
                    return
                elif kind == "candidate_start":
                    event = {"type": "candidate.started", "trial_number": message["number"]}
                elif kind == "candidate":
                    status = message["status"]
                    event = {"type": "candidate.evaluated", "trial_number": message["number"],
                             "status": status, "score": message["score"],
                             "duration_ms": message["data"].get("duration_ms"),
                             "error": None if status == "completed" else {
                                 "code": "candidate_rejected" if status == "rejected" else "candidate_failed",
                                 "message": "Candidate could not be used.", "stage": "candidate_search"}}
                elif kind == "accepted":
                    event = {"type": "candidate.accepted", "candidate_number": message["candidate_no"],
                             "reason": message["reason"]}
                elif kind == "attempt_start":
                    key = (message["candidate_no"], message["number"])
                    stages[key] = []
                    event = {"type": "attempt.started", "candidate_number": key[0],
                             "attempt_number": key[1], "seed": message["seed"]}
                elif kind == "attempt_stage_start":
                    event = {"type": "stage.started", "candidate_number": message["candidate_no"],
                             "attempt_number": message["number"], "stage": message["stage"],
                             "effective_config": message["effective_config"]}
                elif kind == "attempt_stage":
                    stage = message["stage"]
                    key = (message["candidate_no"], message["number"])
                    summary = {k: stage[k] for k in ("name", "duration_ms", "effective_config") if k in stage}
                    stages.setdefault(key, []).append(summary)
                    stage_name = stage["name"]
                    event = {"type": "attempt.stage_finished", "candidate_number": key[0],
                             "attempt_number": key[1], "stage": stage_name,
                             "refinement_round": int(stage_name.split("_")[-1]) if stage_name.startswith("refinement_") else None,
                             "duration_ms": stage["duration_ms"], "effective_config": stage.get("effective_config")}
                elif kind == "attempt_failed":
                    event = {"type": "attempt.failed", "candidate_number": message["candidate_no"],
                             "attempt_number": message["number"], "duration_ms": message["duration_ms"],
                             "error": {"code": "solver_infeasible", "message": "The solver found no plan.",
                                       "stage": message["error"]["stage"]}}
                elif kind == "attempt_done":
                    key = (message["candidate_no"], message["number"])
                    event = {"type": "attempt.finished", "candidate_number": key[0], "attempt_number": key[1],
                             "score": message["score"], "passed_critical": message["passed"],
                             "duration_ms": message["duration_ms"]}
                    if message["best"]:
                        result = PlanResult(floor_plan=message["floor_plan"], score=message["score"],
                                            passed_critical=message["passed"], candidate_number=key[0],
                                            attempt_number=key[1], execution_summary={"stages": stages.get(key, []),
                                                "scoring_duration_ms": message["scoring_duration_ms"]}).model_dump(mode="json")
                        snapshot["best_plan"] = result
                        timestamp = now()
                        snapshot["updated_at"] = timestamp
                        self.store.append_many(job_id, timestamp, snapshot,
                                               [event, {"type": "best_plan.updated", "result": result}])
                        self.notify_events()
                    else:
                        self.emit(snapshot, event)
                    return
                elif kind in ("finished", "failure"):
                    terminal_message = message
                if event:
                    self.emit(snapshot, event)

            try:
                reason = await run_worker(json.loads(row["request"]), json.loads(row["configuration"]),
                                          cancellation, on_message, self.grace)
                snapshot = self.snapshot(job_id)
                if snapshot["state"] == "cancellation_requested":
                    self.finish(snapshot, "cancelled", "user_cancellation")
                elif self.stopping:
                    self.finish(snapshot, "failed", "interrupted", "interrupted")
                elif reason == "worker_lost":
                    self.finish(snapshot, "failed", reason, reason)
                elif terminal_message and terminal_message["kind"] == "failure":
                    failure = terminal_message["error"]
                    code = failure.get("code") or "generation_failed"
                    self.finish(snapshot, "failed", code, code, failure.get("stage"))
                else:
                    stop = reason or (terminal_message or {}).get("reason", "worker_lost")
                    if stop == "worker_lost":
                        self.finish(snapshot, "failed", stop, stop)
                    else:
                        self.finish(snapshot, "completed", stop)
            except Exception:
                log.exception("Generation worker failed")
                snapshot = self.snapshot(job_id)
                if snapshot["state"] == "cancellation_requested":
                    self.finish(snapshot, "cancelled", "user_cancellation")
                elif snapshot["state"] not in ("completed", "failed", "cancelled"):
                    self.finish(snapshot, "failed", "generation_failed", "generation_failed")
            finally:
                self.active.pop(job_id, None)

    async def reap(self):
        while True:
            await asyncio.sleep(min(60, self.retention))
            cutoff = (datetime.now(UTC) - timedelta(seconds=self.retention)).isoformat()
            self.store.expire(cutoff, set(self.reservations))
