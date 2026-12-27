"""Spawned-process lifecycle checks without invoking Core generation."""
import multiprocessing
import os
import threading
import time
from types import SimpleNamespace

from app.application.contracts import GenerationJobRequirements, ProgressEvent, ProgressKind, TerminationReason
from app.application.jobs import GenerationJobManager, JobState, JobTermination, QueueFullError, _register_core_serialization
from app.configuration import JobConfiguration, GenerationPolicyConfiguration


def worker(request, deadline, connection, events, policy):
    _register_core_serialization()
    mode = request.generation
    if mode == "crash":
        os._exit(7)
    if mode in ("checkpoint", "target"):
        events.send(ProgressEvent(ProgressKind.INITIAL_GEOMETRY, geometry=[1]))
        from types import MappingProxyType
        connection.send(("checkpoint", SimpleNamespace(score=85, frozen=MappingProxyType({"nested": MappingProxyType({"value": 1})}))))
        connection.recv()
    if mode == "target":
        connection.send(("finished", (TerminationReason.TARGET_REACHED, SimpleNamespace(score=90), None)))
        connection.recv()
    else:
        time.sleep(20)


def wait_for(manager, job_id, predicate, timeout=8):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        snapshot = manager.get(job_id)
        if predicate(snapshot):
            return snapshot
        time.sleep(.02)
    raise AssertionError(manager.get(job_id))


def request(mode, budget=4):
    return GenerationJobRequirements(mode, budget)


def main():
    settings = JobConfiguration(1, 1, 5)
    policy = GenerationPolicyConfiguration(4, 600, 80, 90)
    manager = GenerationJobManager(settings=settings, policy=policy, worker_target=worker)
    try:
        first = manager.submit(request("checkpoint", 3))
        wait_for(manager, first, lambda j: j.selected is not None and j.geometry is not None)
        second = manager.submit(request("target"))
        assert manager.get(second).state is JobState.QUEUED
        try:
            manager.submit(request("target"))
            raise AssertionError("queue capacity not enforced")
        except QueueFullError:
            pass
        assert manager.cancel(second)
        assert manager.get(second).termination is JobTermination.CANCELLED
        second = manager.submit(request("target"))
        fallback = wait_for(manager, first, lambda j: j.finished_at is not None)
        assert fallback.termination is JobTermination.ACCEPTABLE_FALLBACK and fallback.selected.score == 85
        assert type(fallback.selected.frozen).__name__ == "mappingproxy" and fallback.selected.frozen["nested"]["value"] == 1
        assert fallback.state is JobState.SUCCEEDED
        target = wait_for(manager, second, lambda j: j.finished_at is not None)
        assert target.termination is JobTermination.TARGET_REACHED
        assert target.started_at >= fallback.submitted_at and target.selected.score == 90
        timeout_job = manager.submit(request("sleep", 2))
        timeout_result = wait_for(manager, timeout_job, lambda j: j.finished_at is not None)
        assert timeout_result.state is JobState.UNSUCCESSFUL and timeout_result.termination is JobTermination.BUDGET_EXHAUSTED
        failed = manager.submit(request("crash"))
        assert wait_for(manager, failed, lambda j: j.finished_at is not None).state is JobState.FAILED
        running = manager.submit(request("sleep"))
        wait_for(manager, running, lambda j: j.state is JobState.RUNNING)
        assert manager.cancel(running)
        assert not manager.cancel(running)
        assert manager.get(running).state is JobState.CANCELLED
        time.sleep(5.2)
        try:
            manager.get(first)
            raise AssertionError("expired result retained")
        except KeyError:
            pass
        shutdown = manager.submit(request("sleep"))
        wait_for(manager, shutdown, lambda j: j.state is JobState.RUNNING)
        manager.close()
        assert manager.get(shutdown).termination is JobTermination.SHUTDOWN
        assert not multiprocessing.active_children()
        assert not [t for t in threading.enumerate() if t.name.startswith("generation-")]
    finally:
        manager.close()
    # Exercise the real worker wrapper with an invalid input; no solver is run.
    manager = GenerationJobManager(settings=settings, policy=policy)
    try:
        invalid = manager.submit(GenerationJobRequirements(None, 5))
        outcome = wait_for(manager, invalid, lambda j: j.finished_at is not None)
        assert outcome.state is JobState.FAILED and outcome.termination is JobTermination.ERROR
        assert "INVALID_INPUT" in outcome.error
    finally:
        manager.close()
    print("Generation job lifecycle checks: OK")


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
