from __future__ import annotations

import copy
import math
import tomllib
from dataclasses import dataclass
from importlib.resources import files
from pathlib import Path
from typing import Any

from fpg_core.config import BuildableSpaceConfig, FpgCoreConfig
from fpg_core.configuration_api import decode_fpg_core_config
from fpg_core.domain import (
    LandSide,
    RoadType,
    SetbackCalculationMode,
    SetbackProfile,
    UsableLandConstraints,
    ValidationLimits,
)
from fpg_core.generation_defaults import default_generation_document


@dataclass(frozen=True, slots=True)
class SpatialConfiguration:
    project_units_per_meter: int
    buildable_space: BuildableSpaceConfig


@dataclass(frozen=True, slots=True)
class ExecutionConfiguration:
    total_time_budget_seconds: int
    maximum_initial_solving_attempts: int
    hallway_selection: str
    minimum_hallway_count: int
    maximum_hallway_count: int
    refinement_profile: str
    maximum_refinement_rounds: int
    seeding: str


@dataclass(frozen=True, slots=True)
class GenerationPolicyConfiguration:
    default_budget_seconds: float = 150
    maximum_budget_seconds: float = 600
    minimum_score: float = 80
    desired_score: float = 90

    def __post_init__(self) -> None:
        values = (self.default_budget_seconds, self.maximum_budget_seconds, self.minimum_score, self.desired_score)
        if any(type(v) not in (int, float) or not math.isfinite(v) for v in values):
            raise ValueError("generation policy values must be finite numbers")
        if not 0 < self.default_budget_seconds <= self.maximum_budget_seconds <= 600:
            raise ValueError("generation budgets must be positive and at most 600 seconds")
        if not 0 <= self.minimum_score <= self.desired_score <= 100:
            raise ValueError("generation score thresholds must be ordered within 0..100")


@dataclass(frozen=True, slots=True)
class JobConfiguration:
    max_concurrent_jobs: int = 1
    queue_capacity: int = 8
    retention_seconds: int = 1800

    def __post_init__(self) -> None:
        if any(type(v) is not int for v in (self.max_concurrent_jobs, self.queue_capacity, self.retention_seconds)):
            raise ValueError("job settings must be integers")
        if self.max_concurrent_jobs < 1 or self.queue_capacity < 0 or self.retention_seconds < 1:
            raise ValueError("invalid generation job limits")


@dataclass(frozen=True, slots=True)
class ServerConfiguration:
    spatial: SpatialConfiguration
    computational: FpgCoreConfig
    execution: ExecutionConfiguration
    generation_policy: GenerationPolicyConfiguration = GenerationPolicyConfiguration()
    jobs: JobConfiguration = JobConfiguration()


def _merge(base: dict[str, Any], overrides: dict[str, Any]) -> None:
    for key, value in overrides.items():
        if key in base and isinstance(base[key], dict) and isinstance(value, dict):
            _merge(base[key], value)
        else:
            base[key] = value


def _read_configuration(path: str | Path | None) -> dict[str, Any]:
    source = Path(path) if path is not None else Path(str(files("app").joinpath("config/server.toml")))
    with source.open("rb") as stream:
        return tomllib.load(stream)


def _spatial_configuration(raw: dict[str, Any]) -> SpatialConfiguration:
    spatial_raw = raw["spatial"]
    setbacks = spatial_raw["setbacks"]
    integer_values = {
        "project_units_per_meter": spatial_raw["project_units_per_meter"],
        **setbacks,
        **spatial_raw["usable_land"],
        **spatial_raw["validation"],
    }
    if any(type(value) is not int for value in integer_values.values()):
        raise ValueError("spatial configuration values must be integers")
    if spatial_raw["project_units_per_meter"] != 10:
        raise ValueError("project_units_per_meter must preserve the canonical value 10")
    if any(value < 0 for key, value in setbacks.items()):
        raise ValueError("setbacks must be non-negative")
    profile = SetbackProfile(
        name="server_default",
        status="active",
        description="Server-owned initial regulatory setback policy.",
        calculation_mode=SetbackCalculationMode.BASE_PLUS_ROAD_ADJUSTMENT,
        base_setbacks={
            LandSide.FRONT: setbacks["front"],
            LandSide.BACK: setbacks["back"],
            LandSide.LEFT: setbacks["left"],
            LandSide.RIGHT: setbacks["right"],
        },
        road_adjustments={
            RoadType.MAIN_ROAD: {LandSide.FRONT: setbacks["main_road_front_adjustment"]},
            RoadType.PRIVATE_ROAD: {LandSide.FRONT: setbacks["private_road_front_adjustment"]},
        },
    )
    usable = spatial_raw["usable_land"]
    limits = spatial_raw["validation"]
    buildable_space = BuildableSpaceConfig(
        active_profile=profile,
        usable_land_constraints=UsableLandConstraints(**usable),
        validation_limits=ValidationLimits(**limits),
    )
    from fpg_core.buildable_land.api import BuildableLandConfig
    from fpg_core.usable_land.api import UsableLandConfig

    if limits["minimum_vertex_count"] < 4:
        raise ValueError("minimum_vertex_count must be at least 4")
    BuildableLandConfig(profile, buildable_space.validation_limits)
    UsableLandConfig.from_constraints(buildable_space.usable_land_constraints)
    return SpatialConfiguration(spatial_raw["project_units_per_meter"], buildable_space)


def load_spatial_configuration(path: str | Path | None = None) -> SpatialConfiguration:
    return _spatial_configuration(_read_configuration(path))


def load_configuration(path: str | Path | None = None) -> ServerConfiguration:
    raw = _read_configuration(path)
    spatial = _spatial_configuration(raw)
    buildable_space = spatial.buildable_space
    core_document = copy.deepcopy(default_generation_document())
    overrides = raw.get("computational", {})
    if not isinstance(overrides, dict):
        raise TypeError("computational configuration must be a TOML table")
    allowed_overrides = {
        "preprocessing", "floor_plan_solver", "post_processing",
        "floor_plan_scoring", "floor_plan_quantities", "generation_policy",
    }
    unknown_overrides = overrides.keys() - allowed_overrides
    if unknown_overrides:
        raise ValueError("unsupported computational overrides: " + ", ".join(sorted(unknown_overrides)))
    _merge(core_document, overrides)
    core_document["project_units_per_meter"] = spatial.project_units_per_meter
    computational = decode_fpg_core_config(core_document, buildable_space=buildable_space)

    execution = ExecutionConfiguration(**raw["execution"])
    if any(type(value) is not int for value in (
        execution.total_time_budget_seconds,
        execution.maximum_initial_solving_attempts,
        execution.minimum_hallway_count,
        execution.maximum_hallway_count,
        execution.maximum_refinement_rounds,
    )):
        raise ValueError("execution counts and time budget must be integers")
    if execution.total_time_budget_seconds <= 0 or execution.maximum_initial_solving_attempts <= 0:
        raise ValueError("execution time budget and attempt count must be positive")
    if not 1 <= execution.minimum_hallway_count <= execution.maximum_hallway_count:
        raise ValueError("hallway count range is invalid")
    if execution.maximum_refinement_rounds < 0:
        raise ValueError("maximum_refinement_rounds must be non-negative")
    if execution.refinement_profile not in {"A", "B"}:
        raise ValueError("refinement_profile must be A or B")
    if execution.hallway_selection != "solver_selected":
        raise ValueError("hallway_selection must be solver_selected")
    if execution.seeding != "random_per_generation_request":
        raise ValueError("seeding must be random_per_generation_request")
    return ServerConfiguration(spatial, computational, execution, GenerationPolicyConfiguration(**raw.get("generation_policy", {})), JobConfiguration(**raw.get("jobs", {})))
