"""Run Phase 2 configuration, lifecycle, HTTP, and optional generation checks."""

import argparse
import asyncio
import json
import re
import socket
import tempfile
import threading
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from uuid import uuid4

import app.generation.manager as manager_module
from app.config.codec import CoreConfigCodec
from app.config.profile import (
    SOURCE_RECORD_HASH,
    SOURCE_SNAPSHOT_HASH,
    effective_flow,
    load_profile,
)
from app.contracts import JobSnapshot
from app.database.store import JobStore
from app.generation.manager import JobManager
from pydantic import ValidationError


def verify_configuration(export_path: Path | None) -> dict:
    profile, core = load_profile()
    snapshot = profile["flow_configuration"]
    assert core.floor_plan_solver.initial.solver.num_search_workers == 0
    assert core.openings.solver.num_search_workers == 1
    assert core.openings.solver.random_seed == 0

    if export_path:
        export = json.loads(export_path.read_text(encoding="utf-8"))
        system = export["system_configuration"]
        record = system["associated_system_configuration_record_current"]
        full = record["configuration_data"]
        source_snapshot = system["run_flow_configuration_snapshot"]
        assert CoreConfigCodec.hash_payload(source_snapshot) == SOURCE_SNAPSHOT_HASH
        assert CoreConfigCodec.hash_payload(full) == SOURCE_RECORD_HASH
        assert full["buildable_space"] == profile["buildable_space"]
        assert all(full[key] == snapshot[key] for key in snapshot)
        runtime = dict(export["final_run"]["generation_runtime_settings"])
        runtime.pop("should_save", None)
        assert runtime == profile["generation_runtime"]

    request = {"rooms": [{"room_type": "bedroom", "requested_size": "medium"}]}
    effective = effective_flow(snapshot, request)
    assert "bedroom" in effective["preprocessing"]["size_normalization_exclusions"]
    initial = effective["floor_plan_solver"]["initial"]["seed"]
    refinement = effective["floor_plan_solver"]["refinement_a"]["seed"]
    assert (
        initial["source"] == "candidate_hints"
        and initial["require_source"]
        and initial["apply_hints"]
    )
    assert (
        refinement["source"] == "existing_floor_plan" and refinement["require_source"]
    )
    scoring = effective["floor_plan_scoring"]
    traffic = next(
        rule for rule in scoring["evaluators"] if rule["key"] == "floor_traffic_quality"
    )
    assert traffic["enabled"]
    assert next(
        group for group in scoring["groups"] if group["key"] == traffic["group_key"]
    )["enabled"]
    return profile


def verify_database_and_lifecycle(profile: dict) -> None:
    with tempfile.TemporaryDirectory(prefix="fpg-phase2-db-") as directory:
        store = JobStore(Path(directory) / "jobs.sqlite3")
        assert store.connection.execute("PRAGMA foreign_keys").fetchone()[0] == 1
        assert (
            store.connection.execute("PRAGMA journal_mode").fetchone()[0].lower()
            == "wal"
        )
        assert store.connection.execute("PRAGMA user_version").fetchone()[0] == 1
        manager = JobManager(
            store, profile, workers=1, queue_size=2, retention=3600, grace=0.1
        )

        request = {
            "floor_limits": {"max_width": 200, "max_length": 200},
            "aspect_ratio": "4:3",
            "rooms": [{"room_type": "bedroom", "id": "bedroom_1", "name": "Bedroom 1"}],
        }
        queued = manager.submit(request)
        assert queued and queued["state"] == "queued"
        cancelled = manager.cancel(queued["job_id"])
        assert cancelled["state"] == "cancelled"
        assert manager.cancel(queued["job_id"]) == cancelled
        events = store.events(queued["job_id"], 0)
        assert [event["sequence"] for event in events] == [1, 2]
        assert [event["type"] for event in events] == ["job.queued", "job.finished"]
        assert JobSnapshot.model_validate(cancelled)

        # Invalid event validation must roll back the whole snapshot/event transaction.
        transaction_id = str(uuid4())
        transaction_time = datetime.now(UTC).isoformat()
        transaction_snapshot = JobSnapshot(
            job_id=transaction_id,
            state="queued",
            created_at=transaction_time,
            updated_at=transaction_time,
        ).model_dump(mode="json")
        store.create(
            transaction_id,
            transaction_time,
            request,
            {},
            transaction_snapshot,
            {"type": "job.queued"},
        )
        before = store.get(transaction_id)
        try:
            store.append_many(
                transaction_id,
                before["updated_at"],
                transaction_snapshot,
                [{"type": "not-an-event"}],
            )
        except ValidationError:
            pass
        else:
            raise AssertionError("Invalid event unexpectedly committed")
        after = store.get(transaction_id)
        assert after["last_sequence"] == before["last_sequence"]
        assert after["snapshot"] == before["snapshot"]

        interrupted_id = str(uuid4())
        timestamp = datetime.now(UTC).isoformat()
        interrupted = JobSnapshot(
            job_id=interrupted_id,
            state="queued",
            created_at=timestamp,
            updated_at=timestamp,
        ).model_dump(mode="json")
        store.create(
            interrupted_id, timestamp, request, {}, interrupted, {"type": "job.queued"}
        )

        async def recover():
            await manager.start()
            try:
                result = manager.snapshot(interrupted_id)
                assert (
                    result["state"] == "failed"
                    and result["stop_reason"] == "interrupted"
                )
                assert [e["type"] for e in store.events(interrupted_id, 0)] == [
                    "job.queued",
                    "job.finished",
                ]
            finally:
                await manager.shutdown()

        asyncio.run(recover())
        store.close()

    async def active_cancellation():
        with tempfile.TemporaryDirectory(prefix="fpg-phase2-cancel-") as directory:
            store = JobStore(Path(directory) / "jobs.sqlite3")
            manager = JobManager(
                store, profile, workers=1, queue_size=2, retention=3600, grace=0.1
            )
            original = manager_module.run_worker

            async def waiting_worker(
                request, configuration, cancellation, on_message, grace
            ):
                await on_message(
                    {"kind": "stage", "stage": "preprocessing", "at": monotonic()}
                )
                await cancellation.wait()
                return "user_cancellation"

            manager_module.run_worker = waiting_worker
            try:
                await manager.start()
                queued = manager.submit(
                    {
                        "floor_limits": {"max_width": 200, "max_length": 200},
                        "aspect_ratio": "4:3",
                        "rooms": [
                            {
                                "room_type": "bedroom",
                                "id": "bedroom_1",
                                "name": "Bedroom 1",
                            }
                        ],
                    }
                )
                assert queued
                deadline = time.monotonic() + 5
                while manager.snapshot(queued["job_id"])["state"] != "running":
                    if time.monotonic() > deadline:
                        raise AssertionError("Queued job did not start")
                    await asyncio.sleep(0.01)
                assert (
                    manager.cancel(queued["job_id"])["state"]
                    == "cancellation_requested"
                )
                while manager.snapshot(queued["job_id"])["state"] != "cancelled":
                    if time.monotonic() > deadline + 5:
                        raise AssertionError(
                            "Active cancellation did not reach a terminal state"
                        )
                    await asyncio.sleep(0.01)
                events = store.events(queued["job_id"], 0)
                assert [event["sequence"] for event in events] == list(
                    range(1, len(events) + 1)
                )
                assert [event["type"] for event in events].count("job.finished") == 1
                assert manager.cancel(queued["job_id"])["state"] == "cancelled"
            finally:
                await manager.shutdown()
                manager_module.run_worker = original
                store.close()

    asyncio.run(active_cancellation())


def verify_http(benchmark: bool) -> None:
    with tempfile.TemporaryDirectory(prefix="fpg-phase2-http-") as directory:
        database = Path(directory) / "jobs.sqlite3"
        import app.main as service
        import uvicorn

        service.settings.database = database
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        server = uvicorn.Server(
            uvicorn.Config(
                service.app,
                host="127.0.0.1",
                port=port,
                log_config=None,
                access_log=False,
            )
        )
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()

        def call(
            path: str, method: str = "GET", body: dict | None = None, headers=None
        ):
            data = json.dumps(body).encode() if body is not None else None
            request = urllib.request.Request(
                f"http://127.0.0.1:{port}{path}",
                data=data,
                method=method,
                headers={"Content-Type": "application/json", **(headers or {})},
            )
            try:
                return urllib.request.urlopen(request, timeout=5)
            except urllib.error.HTTPError as exc:
                return exc

        try:
            deadline = time.monotonic() + 30
            while True:
                if not thread.is_alive():
                    raise RuntimeError("Uvicorn exited during Phase 2 HTTP checks")
                try:
                    response = call("/ready")
                    if response.status == 200:
                        break
                except urllib.error.URLError:
                    pass
                if time.monotonic() > deadline:
                    raise RuntimeError("Uvicorn readiness timed out")
                time.sleep(0.1)

            assert call("/api/v1/metadata").status == 200
            assert call("/api/v1/floor-plan-jobs/not-a-uuid").status == 422
            assert (
                call(
                    "/api/v1/floor-plan-jobs/00000000-0000-0000-0000-000000000000"
                ).status
                == 404
            )
            invalid = call("/api/v1/floor-plan-jobs", "POST", {"rooms": []})
            assert (
                invalid.status == 422
                and json.load(invalid)["code"] == "invalid_request"
            )

            land = {
                "land_boundary": {
                    "points": [
                        {"x": 0, "y": 0},
                        {"x": 300, "y": 0},
                        {"x": 300, "y": 250},
                        {"x": 0, "y": 250},
                    ]
                },
                "roads": [
                    {
                        "boundary_edge_index": 0,
                        "role": "main_entry",
                        "road_type": "main_road",
                    }
                ],
            }
            assert call("/api/v1/buildable-space", "POST", land).status == 200

            if benchmark:
                payload = {
                    "floor_limits": {"max_width": 240, "max_length": 180},
                    "aspect_ratio": "4:3",
                    "rooms": [
                        {
                            "room_type": "bedroom",
                            "id": "bedroom_1",
                            "name": "Bedroom 1",
                        },
                        {
                            "room_type": "bathroom",
                            "id": "bathroom_1",
                            "name": "Bathroom 1",
                        },
                        {
                            "room_type": "living_room",
                            "id": "living_room_1",
                            "name": "Living Room",
                        },
                        {"room_type": "kitchen", "id": "kitchen_1", "name": "Kitchen"},
                    ],
                }
                start = time.monotonic()
                created = call("/api/v1/floor-plan-jobs", "POST", payload)
                assert created.status == 202
                job_id = json.load(created)["job_id"]
                while True:
                    snapshot = json.load(call(f"/api/v1/floor-plan-jobs/{job_id}"))
                    if snapshot["state"] in ("completed", "failed", "cancelled"):
                        break
                    if time.monotonic() - start > 140:
                        call(f"/api/v1/floor-plan-jobs/{job_id}", "DELETE")
                        raise RuntimeError(
                            "Generation exceeded the 140 second benchmark ceiling"
                        )
                    time.sleep(0.25)
                assert snapshot["state"] == "completed"
                assert snapshot["outcome"] == "ideal_plan_found"
                assert (
                    snapshot["best_plan"] and snapshot["best_plan"]["passed_critical"]
                )
                events = call(f"/api/v1/floor-plan-jobs/{job_id}/events")
                replay = events.read().decode()
                assert "job_event" in replay and "job.finished" in replay
                event_ids = [
                    int(value)
                    for value in re.findall(r"^id: (\d+)$", replay, re.MULTILINE)
                ]
                assert event_ids == list(range(1, len(event_ids) + 1))
                assert (
                    call(
                        f"/api/v1/floor-plan-jobs/{job_id}/events?after={event_ids[-1]}"
                    ).status
                    == 204
                )
                assert (
                    call(f"/api/v1/floor-plan-jobs/{job_id}/events?after=999999").status
                    == 422
                )
                precedence = call(
                    f"/api/v1/floor-plan-jobs/{job_id}/events?after={event_ids[-1]}",
                    headers={"Last-Event-ID": "0"},
                )
                assert (
                    precedence.status == 200 and "id: 1" in precedence.read().decode()
                )
                elapsed = time.monotonic() - start
                print(
                    f"Generation benchmark: {elapsed:.2f}s, state={snapshot['state']}, "
                    f"outcome={snapshot.get('outcome')}, best={bool(snapshot.get('best_plan'))}"
                )

                cancelled_job = json.load(
                    call("/api/v1/floor-plan-jobs", "POST", payload)
                )["job_id"]
                deadline = time.monotonic() + 10
                while (
                    json.load(call(f"/api/v1/floor-plan-jobs/{cancelled_job}"))["state"]
                    == "queued"
                ):
                    if time.monotonic() > deadline:
                        raise RuntimeError("Cancellation check job did not start")
                    time.sleep(0.02)
                assert (
                    call(f"/api/v1/floor-plan-jobs/{cancelled_job}", "DELETE").status
                    == 200
                )
                while True:
                    cancelled_snapshot = json.load(
                        call(f"/api/v1/floor-plan-jobs/{cancelled_job}")
                    )
                    if cancelled_snapshot["state"] in (
                        "completed",
                        "failed",
                        "cancelled",
                    ):
                        break
                    if time.monotonic() > deadline + 10:
                        raise RuntimeError(
                            "Spawned worker did not stop after cancellation"
                        )
                    time.sleep(0.05)
                assert cancelled_snapshot["state"] == "cancelled"
                cancelled_events = (
                    call(f"/api/v1/floor-plan-jobs/{cancelled_job}/events")
                    .read()
                    .decode()
                )
                assert cancelled_events.count("event: job_event")
                assert cancelled_events.count('"type":"job.finished"') == 1
                print("Spawned-worker cancellation: OK")

            print("Phase 2 HTTP and API checks: OK")
        finally:
            server.should_exit = True
            thread.join(timeout=15)
            if thread.is_alive():
                raise RuntimeError("Uvicorn did not shut down cleanly")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--export", type=Path, help="compare the profile to the source research export"
    )
    parser.add_argument(
        "--benchmark", action="store_true", help="run one real floor-plan generation"
    )
    args = parser.parse_args()
    profile = verify_configuration(args.export)
    verify_database_and_lifecycle(profile)
    verify_http(args.benchmark)
    print("Phase 2 configuration, lifecycle, and startup checks: OK")


if __name__ == "__main__":
    main()
