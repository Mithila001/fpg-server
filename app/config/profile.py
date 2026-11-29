from __future__ import annotations

import json
from copy import deepcopy
from importlib.metadata import distribution
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from app.config.codec import CoreConfigCodec, CoreConfigurationError, ResolvedSystemConfiguration

PROFILE_PATH = Path(__file__).resolve().parent.parent / "data" / "p02a_profile.json"
SOURCE_SNAPSHOT_HASH = "d382052a58aca2912a2e156c1e54b07bdee71f3a07ebf581f7a08e4902add00d"
SOURCE_RECORD_HASH = "62599d94acda7b5c840c261c16a5c5fdf619dc1db0f9656ce034ede76db3e8bf"
CORE_REVISION = "11b4616d46ebd36a6ca68c941393636f5babf907"


class GenerationRuntime(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trial_count: int = Field(gt=0, strict=True)
    ideal_candidate_score: float = Field(ge=0, le=100, allow_inf_nan=False)
    ideal_floor_plan_score: float = Field(ge=0, le=100, allow_inf_nan=False)
    attempts_per_candidate: int = Field(gt=0, strict=True)
    time_limit_seconds: float = Field(gt=0, allow_inf_nan=False)
    refinement_rounds: int = Field(ge=0, strict=True)


def validate_profile(document: dict) -> ResolvedSystemConfiguration:
    snapshot = document["flow_configuration"]
    provenance = document["provenance"]
    if (CoreConfigCodec.hash_payload(snapshot) != SOURCE_SNAPSHOT_HASH
            or provenance["source_run_snapshot_sha256"] != SOURCE_SNAPSHOT_HASH
            or provenance["source_associated_record_sha256"] != SOURCE_RECORD_HASH
            or provenance["core_revision"] != CORE_REVISION):
        raise CoreConfigurationError("The imported configuration does not match its provenance")
    GenerationRuntime.model_validate(document["generation_runtime"])
    payload = {**snapshot, "buildable_space": document["buildable_space"]}
    traffic = [rule for rule in snapshot["floor_plan_scoring"]["evaluators"]
               if rule["key"] == "floor_traffic_quality"]
    if len(traffic) != 1 or not any(group["key"] == traffic[0]["group_key"]
                                    for group in snapshot["floor_plan_scoring"]["groups"]):
        raise CoreConfigurationError("The floor traffic evaluator and its group are required")
    return CoreConfigCodec().decode_for_flow(payload)


def effective_flow(snapshot: dict, request: dict) -> dict:
    flow = deepcopy(snapshot)
    exclusions = flow["preprocessing"]["size_normalization_exclusions"]
    for room in request["rooms"]:
        if room.get("requested_size") and room["room_type"] not in exclusions:
            exclusions.append(room["room_type"])
    scoring = flow["floor_plan_scoring"]
    traffic = next(rule for rule in scoring["evaluators"] if rule["key"] == "floor_traffic_quality")
    traffic["enabled"] = True
    next(group for group in scoring["groups"] if group["key"] == traffic["group_key"])["enabled"] = True
    solver = flow["floor_plan_solver"]
    solver["initial"]["seed"].update(source="candidate_hints", require_source=True, apply_hints=True)
    solver["refinement_a"]["seed"].update(source="existing_floor_plan", require_source=True)
    return flow


def load_profile(path: Path = PROFILE_PATH) -> tuple[dict, ResolvedSystemConfiguration]:
    document = json.loads(path.read_text(encoding="utf-8"))
    metadata = distribution("fpg-core").read_text("direct_url.json")
    if not metadata or json.loads(metadata).get("vcs_info", {}).get("commit_id") != CORE_REVISION:
        raise CoreConfigurationError("Installed FPG Core revision does not match the required revision")
    return document, validate_profile(document)
