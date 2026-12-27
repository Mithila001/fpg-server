"""Bounded, in-memory generation jobs supervised in spawned processes."""
from __future__ import annotations

import multiprocessing
import queue
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass
from enum import StrEnum
from typing import Callable

from app.application.contracts import (GenerationJobRequirements, GenerationRunOutcome,
                                       ProgressEvent, TerminationReason)
from app.application.generation import generate_job, generation_budget
from app.configuration import JobConfiguration, GenerationPolicyConfiguration, load_configuration


class JobState(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    UNSUCCESSFUL = "unsuccessful"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobTermination(StrEnum):
    TARGET_REACHED = "target_reached"
    ACCEPTABLE_FALLBACK = "acceptable_fallback"
    BUDGET_EXHAUSTED = "budget_exhausted"
    ERROR = "error"
    CANCELLED = "cancelled"
    SHUTDOWN = "shutdown"


@dataclass(frozen=True, slots=True)
class JobSnapshot:
    id: str
    state: JobState
    submitted_at: float
    started_at: float | None = None
    finished_at: float | None = None
    termination: JobTermination | None = None
    selected: GenerationRunOutcome | None = None
    progress: ProgressEvent | None = None
    geometry: ProgressEvent | None = None
    error: str | None = None


@dataclass(slots=True)
class _Job:
    snapshot: JobSnapshot
    request: GenerationJobRequirements | None
    budget: float
    finished_monotonic: float | None = None


class QueueFullError(RuntimeError):
    """All execution and waiting slots are occupied."""


def _worker(request, deadline, connection, events, policy):
    def send(kind, payload):
        connection.send((kind, payload))
        connection.recv()  # A checkpoint is durable in the parent before the next run.

    pending = queue.Queue(maxsize=4)

    def forward_progress():
        try:
            while True:
                events.send(pending.get())
        except (BrokenPipeError, EOFError, OSError):
            pass

    threading.Thread(target=forward_progress, daemon=True).start()

    def report(event):
        try:
            pending.put_nowait(event)
        except queue.Full:
            pass

    try:
        result = generate_job(request, progress=report, checkpoint=lambda run: send("checkpoint", run), deadline=deadline, retain_runs=False, policy=policy)
        send("finished", (result.termination, result.selected,
                          str(result.runs[-1].result.error) if result.runs and result.runs[-1].result.error else None))
    except BaseException as exc:
        try:
            send("error", f"{type(exc).__name__}: {exc}")
        except (BrokenPipeError, EOFError, OSError):
            pass
    finally:
        connection.close()
        events.close()


class GenerationJobManager:
    """Thread-safe single-instance manager. Call close() during shutdown."""

    def __init__(self, *, settings: JobConfiguration | None = None,
                 policy: GenerationPolicyConfiguration | None = None,
                 worker_target: Callable = _worker):
        if settings is None or policy is None:
            config = load_configuration()
            settings = settings or config.jobs
            policy = policy or config.generation_policy
        self._settings, self._policy, self._target = settings, policy, worker_target
        self._context = multiprocessing.get_context("spawn")
        self._condition = threading.Condition()
        self._jobs: dict[str, _Job] = {}
        self._waiting: deque[str] = deque()
        self._closed = False
        self._threads = [threading.Thread(target=self._serve, name=f"generation-supervisor-{i}", daemon=True)
                         for i in range(settings.max_concurrent_jobs)]
        for thread in self._threads:
            thread.start()

    def submit(self, request: GenerationJobRequirements) -> str:
        budget = generation_budget(request, self._policy)
        with self._condition:
            self._expire()
            if self._closed:
                raise RuntimeError("generation manager is closed")
            active = sum(j.snapshot.state in (JobState.QUEUED, JobState.RUNNING) for j in self._jobs.values())
            if active >= self._settings.max_concurrent_jobs + self._settings.queue_capacity:
                raise QueueFullError("generation job capacity exhausted")
            job_id = uuid.uuid4().hex
            self._jobs[job_id] = _Job(JobSnapshot(job_id, JobState.QUEUED, time.time()), request, budget)
            self._waiting.append(job_id)
            self._condition.notify()
            return job_id

    def get(self, job_id: str) -> JobSnapshot:
        with self._condition:
            self._expire()
            return self._jobs[job_id].snapshot

    def cancel(self, job_id: str) -> bool:
        with self._condition:
            job = self._jobs[job_id]
            if job.snapshot.state not in (JobState.QUEUED, JobState.RUNNING):
                return False
            if job.snapshot.state is JobState.QUEUED:
                self._waiting.remove(job_id)
                job.request = None
            self._finish(job, JobState.CANCELLED, JobTermination.CANCELLED)
            self._condition.notify_all()
            return True

    def close(self) -> None:
        with self._condition:
            if not self._closed:
                self._closed = True
                for job in self._jobs.values():
                    if job.snapshot.state in (JobState.QUEUED, JobState.RUNNING):
                        job.request = None
                        self._finish(job, JobState.CANCELLED, JobTermination.SHUTDOWN)
                self._waiting.clear()
                self._condition.notify_all()
        for thread in self._threads:
            thread.join()

    def _expire(self):
        now = time.monotonic()
        for job_id, job in list(self._jobs.items()):
            finished = job.finished_monotonic
            if finished is not None and now - finished >= self._settings.retention_seconds:
                del self._jobs[job_id]

    @staticmethod
    def _update(job, **changes):
        from dataclasses import replace
        job.snapshot = replace(job.snapshot, **changes)

    def _finish(self, job, state, termination, error=None):
        job.finished_monotonic = time.monotonic()
        self._update(job, state=state, termination=termination, error=error, finished_at=time.time())

    def _serve(self):
        while True:
            with self._condition:
                while not self._waiting and not self._closed:
                    self._expire()
                    self._condition.wait(timeout=1)
                if self._closed:
                    return
                job_id = self._waiting.popleft()
                job = self._jobs[job_id]
                self._update(job, state=JobState.RUNNING, started_at=time.time())
            self._execute(job)

    def _execute(self, job):
        parent, child = self._context.Pipe()
        progress_parent, progress_child = self._context.Pipe(duplex=False)
        process = None
        reader = None
        progress_reader = None
        deadline = time.monotonic() + job.budget

        def read_messages():
            try:
                while True:
                    kind, payload = parent.recv()
                    with self._condition:
                        if job.snapshot.state is JobState.RUNNING and time.monotonic() < deadline:
                            if kind == "checkpoint":
                                self._update(job, selected=payload)
                            elif kind == "finished":
                                reason, selected, error = payload
                                if selected is not None:
                                    self._update(job, selected=selected)
                                if reason is TerminationReason.TARGET_REACHED:
                                    self._finish(job, JobState.SUCCEEDED, JobTermination.TARGET_REACHED)
                                elif reason is TerminationReason.BUDGET_EXHAUSTED:
                                    self._finish(job, JobState.SUCCEEDED if selected else JobState.UNSUCCESSFUL,
                                                 JobTermination.ACCEPTABLE_FALLBACK if selected else JobTermination.BUDGET_EXHAUSTED)
                                else:
                                    self._finish(job, JobState.FAILED, JobTermination.ERROR, error or "generation failed")
                            elif kind == "error":
                                self._finish(job, JobState.FAILED, JobTermination.ERROR, payload)
                    parent.send(None)
            except (EOFError, OSError, BrokenPipeError):
                pass

        def read_progress():
            try:
                while True:
                    event = progress_parent.recv()
                    with self._condition:
                        if job.snapshot.state is JobState.RUNNING:
                            self._update(job, progress=event, **({"geometry": event} if event.geometry is not None else {}))
            except (EOFError, OSError):
                pass

        try:
            with self._condition:
                if job.snapshot.state is not JobState.RUNNING:
                    return
                process = self._context.Process(target=self._target, args=(job.request, deadline, child, progress_child, self._policy))
                process.start()
                child.close()
                progress_child.close()
                job.request = None
            reader = threading.Thread(target=read_messages, name="generation-result-reader", daemon=True)
            progress_reader = threading.Thread(target=read_progress, name="generation-progress-reader", daemon=True)
            reader.start()
            progress_reader.start()
            while True:
                with self._condition:
                    if job.snapshot.state is not JobState.RUNNING:
                        break
                    if time.monotonic() >= deadline:
                        selected = job.snapshot.selected
                        self._finish(job, JobState.SUCCEEDED if selected else JobState.UNSUCCESSFUL,
                                     JobTermination.ACCEPTABLE_FALLBACK if selected else JobTermination.BUDGET_EXHAUSTED)
                        break
                with self._condition:
                    self._condition.wait(timeout=min(0.05, max(0.001, deadline - time.monotonic())))
                if not process.is_alive():
                    if reader:
                        reader.join(timeout=0.1)
                    with self._condition:
                        if job.snapshot.state is JobState.RUNNING:
                            self._finish(job, JobState.FAILED, JobTermination.ERROR, f"worker exited with code {process.exitcode}")
                    break
        except Exception as exc:
            with self._condition:
                if job.snapshot.state is JobState.RUNNING:
                    self._finish(job, JobState.FAILED, JobTermination.ERROR, f"{type(exc).__name__}: {exc}")
        finally:
            child.close()
            progress_child.close()
            if process is not None and process.pid is not None:
                if process.is_alive():
                    process.terminate()
                process.join(timeout=1)
                if process.is_alive():
                    process.kill()
                    process.join()
                process.close()
            if reader:
                reader.join(timeout=1)
            if progress_reader:
                progress_reader.join(timeout=1)
            parent.close()
            progress_parent.close()
