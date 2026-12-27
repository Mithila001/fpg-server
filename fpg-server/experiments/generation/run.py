"""Run one client-shaped request through production synchronous orchestration."""
from __future__ import annotations

import argparse
from collections.abc import Mapping
from dataclasses import fields, is_dataclass
from datetime import datetime, timezone
from enum import Enum
from importlib.metadata import version
import json
import math
from pathlib import Path
import time
import traceback
from uuid import uuid4

from app.api.mapping import generation_request
from app.api.models import GenerationRequest
from app.application.generation import generate_job
from app.configuration import load_configuration

ROOT = Path(__file__).resolve().parent


def serial(value):
    if isinstance(value, Enum):
        return serial(value.value)
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if is_dataclass(value) and not isinstance(value, type):
        return {f.name: serial(getattr(value, f.name)) for f in fields(value)}
    if isinstance(value, Mapping):
        return {str(serial(k)): serial(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [serial(v) for v in value]
    if hasattr(value, "model_dump"):
        return serial(value.model_dump())
    return {"unsupported_type": type(value).__qualname__, "repr": repr(value)}


def write_json(path, value):
    path.write_text(json.dumps(serial(value), indent=2, allow_nan=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--request", type=Path, default=ROOT / "requirements.json")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()
    raw = json.loads(args.request.read_text(encoding="utf-8"))
    config = load_configuration()
    request = generation_request(GenerationRequest.model_validate(raw), config)
    if args.validate_only:
        print("Request and server configuration valid; no generation executed.")
        return

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    output = ROOT / "results" / (stamp + "-" + uuid4().hex[:8])
    output.mkdir(parents=True)
    write_json(output / "input.json", raw)
    write_json(output / "configuration.json", {
        "core_version": version("fpg-core"),
        "server_configuration": config,
    })
    started = time.monotonic()
    print(f"Results: {output}", flush=True)
    try:
        with (output / "events.jsonl").open("w", encoding="utf-8") as stream:
            def progress(event):
                elapsed = time.monotonic() - started
                stream.write(json.dumps({
                    "elapsed_seconds": elapsed, "event": serial(event)
                }, allow_nan=False) + "\n")
                stream.flush()
                print(f"{elapsed:7.2f}s run={event.run} {event.kind.value} "
                      f"number={event.number} outcome={event.outcome} score={event.score}",
                      flush=True)

            result = generate_job(request, progress=progress, retain_runs=True,
                                  policy=config.generation_policy)
        elapsed = time.monotonic() - started
        summary = {
            "termination": result.termination,
            "budget_seconds": result.budget_seconds,
            "elapsed_seconds": elapsed,
            "selected_run": result.selected.number if result.selected else None,
            "selected_score": result.selected.score if result.selected else None,
            "runs": [],
        }
        for run in result.runs:
            value = run.result.value
            summary["runs"].append({
                "run": run.number,
                "status": run.result.status,
                "error": run.result.error,
                "score": run.score,
                "acceptable": run.acceptable,
                "latest_completed_stage": value.latest_completed_stage if value else None,
                "base_seed": value.base_seed if value else None,
                "initial_geometry_available": value.initial_successful_geometry is not None if value else False,
                "stages": [
                    {"stage": s.stage, "duration_seconds": s.duration_seconds,
                     "outcome": s.outcome, "seed": s.seed}
                    for s in value.stage_records
                ] if value else [],
            })
        write_json(output / "summary.json", summary)
        write_json(output / "result.json", result)
        print(f"Termination: {result.termination.value}; selected run: "
              f"{summary['selected_run']}; score: {summary['selected_score']}")
    except BaseException:
        (output / "error.txt").write_text(traceback.format_exc(), encoding="utf-8")
        raise


if __name__ == "__main__":
    main()
