"""Controlled checks for retries, inventory, seeds, deadlines and refinement."""

from __future__ import annotations

from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import patch

from fpg_core.domain import (
    ExecutionMetadata,
    FeatureExecution,
    FloorPlan,
    FloorPlanGenerationSpec,
    FloorPlanRoom,
    FloorSpec,
    HallwayRoomCountRange,
    Point,
    Polygon,
    RoomId,
    RoomSizeSpec,
    RoomSpec,
    RoomType,
)
from fpg_core.floor_plan_solver.contracts import FloorPlanSolveResult, SolverStatus
from fpg_core.floor_plan_preprocessing.exceptions import FloorPreparationError
from fpg_core.usable_land.transform import RoadAlignedTransform
from fpg_core.floor_plan_openings.contracts import OpeningGenerationResult, OpeningGenerationStatus
from fpg_core.floor_plan_post_processing.contracts import PipelineStatus, PostProcessingResult
from fpg_core.floor_plan_scoring.types import FloorPlanScoringResult
from fpg_core.floor_plan_scoring.exceptions import EvaluatorExecutionError
from fpg_core.floor_plan_scoring.evaluators.natural_ventilation import (
    NaturalVentilationEvaluation, NaturalVentilationScoringConfig, VentilationEvaluationStatus,
)

from app.configuration import load_configuration
from app.services.contracts import ServiceErrorCode, ServiceStatus
from app.services.floor_plan.contracts import (
    FloorLimits,
    FloorPlanGenerationInput,
)
from app.services.floor_plan import service


def fixture_preprocessing():
    boundary = Polygon((Point(0, 0), Point(100, 0), Point(100, 80), Point(0, 80)))
    room_types = (
        ("bedroom_1", RoomType.BEDROOM),
        ("hallway_1", RoomType.HALLWAY),
        ("hallway_2", RoomType.HALLWAY),
        ("hallway_3", RoomType.HALLWAY),
        ("hallway_4", RoomType.HALLWAY),
    )
    rooms = tuple(
        RoomSpec(
            RoomId(room_id),
            room_type,
            room_id,
            RoomSizeSpec(10, 30, 100, 900),
        )
        for room_id, room_type in room_types
    )
    specification = FloorPlanGenerationSpec(FloorSpec(100, 80), rooms, ())
    prepared = SimpleNamespace(
        generation_spec=specification,
        candidate_grid=None,
        hallway_room_count_range=HallwayRoomCountRange(maximum=4, minimum=1),
    )
    return SimpleNamespace(result=prepared, details=SimpleNamespace(normalizations=()), metadata=ExecutionMetadata(True, 0.01))


def solved_plan() -> FloorPlan:
    boundary = Polygon((Point(0, 0), Point(100, 0), Point(100, 80), Point(0, 80)))
    room_boundary = Polygon((Point(0, 0), Point(10, 0), Point(10, 10), Point(0, 10)))
    rooms = [
        FloorPlanRoom(RoomId("bedroom_1"), RoomType.BEDROOM, "Bedroom", room_boundary),
        FloorPlanRoom(RoomId("hallway_2"), RoomType.HALLWAY, "Hallway 2", room_boundary),
    ]
    return FloorPlan(boundary, rooms)


def execution(status: SolverStatus, plan: FloorPlan | None):
    result = FloorPlanSolveResult(status, plan, "test", status.value)
    return FeatureExecution(result, None, ExecutionMetadata(True, 0.02))


def invoke(fake_solver, *, config=None, clock=None, post=None, openings=None, scoring=None, preprocessing=None):
    configured = config or load_configuration()
    request = FloorPlanGenerationInput(
        FloorLimits(100, 80),
        "4:3",
        (),
    )
    with (
        patch.object(service, "load_configuration", return_value=configured),
        patch.object(service, "prepare_generation_input", side_effect=preprocessing or (lambda *a, **k: fixture_preprocessing())),
        patch.object(service, "generate_floor_plan", side_effect=fake_solver),
        patch.object(service, "post_process_floor_plan", side_effect=post or fake_post_processing),
        patch.object(service, "generate_openings", side_effect=openings or fake_openings),
        patch.object(service, "score_floor_plan", side_effect=scoring or fake_scoring),
        patch.object(service.secrets, "randbelow", return_value=100),
    ):
        if clock is None:
            return service.prepare_and_generate(request)
        with patch.object(service.time, "monotonic", side_effect=clock):
            return service.prepare_and_generate(request)


def fake_post_processing(request, *, config, include_details):
    result = PostProcessingResult(PipelineStatus.SUCCESS, request.floor_plan)
    return FeatureExecution(result, SimpleNamespace(executions=()), ExecutionMetadata(True, 0.01))


def fake_openings(request, *, config, include_details):
    result = OpeningGenerationResult(
        OpeningGenerationStatus.FEASIBLE,
        request.floor_plan,
        "controlled",
        "controlled opening result",
    )
    return FeatureExecution(result, SimpleNamespace(raw_status="FEASIBLE"), ExecutionMetadata(True, 0.01))


def fake_scoring(request, *, config, include_details):
    result = FloorPlanScoringResult(80.0, True, None)
    payload = NaturalVentilationEvaluation(VentilationEvaluationStatus.COMPLETED, 80.0, None, None, None, 0, (), None, NaturalVentilationScoringConfig(), ())
    details = SimpleNamespace(evaluator_results=(SimpleNamespace(evaluator_key="natural_ventilation", visualization_payload=payload),))
    return FeatureExecution(result, details, ExecutionMetadata(True, 0.01))


def main() -> None:
    invalid_input = service.prepare_and_generate(object())
    assert invalid_input.status is ServiceStatus.INVALID_INPUT
    assert invalid_input.error is not None
    assert invalid_input.error.code is ServiceErrorCode.INVALID_INPUT

    config = load_configuration()
    assert config.execution.total_time_budget_seconds == 150
    assert config.execution.maximum_initial_solving_attempts == 5
    assert config.execution.refinement_profile == "B"
    assert config.execution.maximum_refinement_rounds == 5
    capped = service._stage_config(
        config.computational.floor_plan_solver.initial,
        remaining_seconds=0.125,
        seed=123,
    )
    assert capped.solver.max_time_seconds == 0.125
    assert capped.solver.random_seed == 123

    request = FloorPlanGenerationInput(FloorLimits(100, 80), "4:3", ())
    for placement in (RoadAlignedTransform(Point(float("nan"), 0), (1, 0), (0, 1)),
                      RoadAlignedTransform(Point(0, 0), (1, 0), (0, -1)),
                      RoadAlignedTransform(Point(0, 0), (1, 0), (1, 0))):
        rejected = service.prepare_and_generate(replace(request, placement=placement))
        assert rejected.status is ServiceStatus.INVALID_INPUT
        assert rejected.value.request.placement is placement
    with (
        patch.object(service, "load_configuration", side_effect=ValueError("bad configuration")),
        patch.object(service.secrets, "randbelow", return_value=100),
    ):
        invalid_configuration = service.prepare_and_generate(request)
    assert invalid_configuration.status is ServiceStatus.INVALID_CONFIGURATION
    assert invalid_configuration.error is not None
    assert invalid_configuration.error.code is ServiceErrorCode.INVALID_CONFIGURATION
    with patch.object(service, "load_configuration", side_effect=RuntimeError("unexpected")), patch.object(service.logger, "error") as logged:
        unexpected = service.prepare_and_generate(request)
    assert unexpected.status is ServiceStatus.FAILED and unexpected.value is not None
    assert unexpected.error.code is ServiceErrorCode.INTERNAL_ERROR
    logged.assert_called_once()
    preparation_error = FloorPreparationError("too small", details={"minimum_area": 100})
    preprocessing_failure = invoke(lambda *a, **k: (_ for _ in ()).throw(AssertionError("solver must not run")),
        config=config, preprocessing=lambda *a, **k: (_ for _ in ()).throw(preparation_error))
    assert preprocessing_failure.status is ServiceStatus.UNSUCCESSFUL
    assert preprocessing_failure.error.code is ServiceErrorCode.INFEASIBLE_REQUIREMENTS
    assert preprocessing_failure.error.details["core_code"] == "floor_limits_insufficient"
    assert preprocessing_failure.error.details["core_details"]["minimum_area"] == 100
    assert preprocessing_failure.value.preprocessing is None

    profiles = config.computational.floor_plan_solver
    bad_refinement = replace(profiles.refinement_b, seed=service.SeedPolicy(source=service.SeedSource.NONE))
    bad_profiles = replace(profiles, refinement_b=bad_refinement)
    bad_config = replace(config, computational=replace(config.computational, floor_plan_solver=bad_profiles))
    assert invoke(lambda *a, **k: None, config=bad_config).status is ServiceStatus.INVALID_CONFIGURATION

    calls = []
    plan = solved_plan()

    def retry_then_refine(request, *, config, include_details):
        calls.append((request, config, include_details))
        if config.name == "initial_generation" and len([x for x in calls if x[1].name == config.name]) == 1:
            return execution(SolverStatus.UNKNOWN, None)
        if config.name == "initial_generation":
            return execution(SolverStatus.FEASIBLE, plan)
        assert config.name == "refinement_b"
        assert request.existing_floor_plan is plan
        assert sum(room.room_type is RoomType.HALLWAY for room in request.specification.rooms) == 1
        return execution(SolverStatus.UNKNOWN, None)

    result = invoke(retry_then_refine, config=config)
    assert result.status is ServiceStatus.SUCCEEDED
    output = result.value
    assert output is not None
    assert len(output.initial_attempts) == 2
    assert len(output.refinement_rounds) == 5
    assert output.initial_successful_geometry is plan
    assert output.latest_successful_geometry is plan
    assert output.latest_completed_stage == "architectural_evaluation"
    assert output.post_processing is not None
    assert output.opening_generation is not None
    assert output.architectural_evaluation is not None
    assert sum(room.room_type is RoomType.HALLWAY for room in output.active_specification.rooms) == 1
    assert output.effective_configuration.preprocessing.max_hallway_room_count == 4
    assert output.effective_configuration.initial_solver.hallway_count_range == (1, 4)
    assert output.effective_configuration.refinement_solver.hallway_count_range is None
    assert any(
        str(rule.key) == "natural_ventilation" and rule.enabled
        for rule in output.effective_configuration.architectural_evaluation.evaluators
    )
    seeds = [item.seed for item in output.initial_attempts] + [item.seed for item in output.refinement_rounds]
    assert len(seeds) == len(set(seeds)) == 7
    assert all(1 <= seed <= 2**31 - 1 for seed in seeds)
    opening_stage = next(item for item in output.stage_records if item.stage == "opening_generation")
    assert opening_stage.seed is not None
    assert opening_stage.solver_configuration.random_seed == opening_stage.seed
    assert opening_stage.solver_configuration.max_time_seconds <= config.computational.openings.solver.max_time_seconds
    assert len(set(seeds + [opening_stage.seed])) == 8
    assert all(item.execution.result.status is SolverStatus.UNKNOWN for item in output.refinement_rounds)
    assert output.deadline_notes
    profile_a = replace(config, execution=replace(config.execution, refinement_profile="A", maximum_refinement_rounds=1))
    seen = []
    def solve_a(request, *, config, include_details):
        seen.append(config)
        return execution(SolverStatus.FEASIBLE, plan) if len(seen) == 1 else execution(SolverStatus.UNKNOWN, None)
    assert invoke(solve_a, config=profile_a).status is ServiceStatus.SUCCEEDED
    assert seen[1].name == "refinement_a"
    assert seen[1].seed.source is service.SeedSource.EXISTING_FLOOR_PLAN

    missing_ventilation = invoke(retry_then_refine, config=config, scoring=lambda *a, **k: FeatureExecution(
        FloorPlanScoringResult(80.0, True, None), SimpleNamespace(evaluator_results=()), ExecutionMetadata(True, 0.01)))
    assert missing_ventilation.status is ServiceStatus.PARTIAL
    assert missing_ventilation.error.code is ServiceErrorCode.EVALUATION_FAILED
    complete_payload = fake_scoring(None, config=None, include_details=True).details.evaluator_results[0].visualization_payload
    for status in (VentilationEvaluationStatus.COMPLETED, VentilationEvaluationStatus.NOT_APPLICABLE):
        payload = replace(complete_payload, status=status)
        evaluation = FeatureExecution(FloorPlanScoringResult(80.0, True, None),
            SimpleNamespace(evaluator_results=(SimpleNamespace(evaluator_key="natural_ventilation", visualization_payload=payload),)),
            ExecutionMetadata(True, 0.01))
        assert not service._natural_ventilation_incomplete(evaluation)
        assert invoke(retry_then_refine, config=config, scoring=lambda *a, **k: evaluation).status is ServiceStatus.SUCCEEDED

    with patch.object(service, "active_specification", side_effect=RuntimeError("inventory failure")):
        with patch.object(service.logger, "error") as logged:
            inventory_failure = invoke(lambda *a, **k: execution(SolverStatus.FEASIBLE, plan), config=config)
    assert inventory_failure.status is ServiceStatus.PARTIAL
    assert inventory_failure.value.latest_successful_geometry is plan
    assert inventory_failure.value.active_specification is None
    logged.assert_called_once()

    with patch.object(service, "prepare_refinement_request", side_effect=RuntimeError("refinement request failure")), \
         patch.object(service.logger, "error") as logged:
        request_failure = invoke(lambda *a, **k: execution(SolverStatus.FEASIBLE, plan), config=config)
    assert request_failure.status is ServiceStatus.PARTIAL
    assert request_failure.value.latest_successful_geometry is plan
    logged.assert_called_once()

    real_active_specification = service.active_specification
    with patch.object(service, "active_specification", side_effect=[
        real_active_specification(fixture_preprocessing().result.generation_spec, plan),
        RuntimeError("refinement inventory failure"),
    ]), patch.object(service.logger, "error") as logged:
        refinement_failure = invoke(lambda *a, **k: execution(SolverStatus.FEASIBLE, plan), config=config)
    assert refinement_failure.status is ServiceStatus.PARTIAL
    assert refinement_failure.value.latest_successful_geometry is plan
    assert refinement_failure.value.active_specification is not None
    assert not refinement_failure.value.refinement_rounds[0].accepted
    logged.assert_called_once()

    def incomplete_refinement(request, *, config, include_details):
        if config.name == "initial_generation":
            return execution(SolverStatus.FEASIBLE, plan)
        return execution(SolverStatus.FEASIBLE, None)

    incomplete = invoke(incomplete_refinement, config=config)
    assert incomplete.status is ServiceStatus.PARTIAL
    assert incomplete.value is not None
    assert incomplete.value.latest_successful_geometry is plan
    assert incomplete.error is not None
    assert incomplete.error.code is ServiceErrorCode.INTERNAL_ERROR

    def initial_success(request, *, config, include_details):
        return execution(SolverStatus.FEASIBLE, plan)

    def post_failure(request, *, config, include_details):
        return FeatureExecution(
            PostProcessingResult(PipelineStatus.FAILED, request.floor_plan),
            SimpleNamespace(executions=()),
            ExecutionMetadata(True, 0.01),
        )

    post_failed = invoke(
        initial_success,
        config=config,
        post=post_failure,
        openings=lambda *a, **k: (_ for _ in ()).throw(AssertionError("openings must not run")),
    )
    assert post_failed.status is ServiceStatus.PARTIAL
    assert post_failed.value is not None
    assert post_failed.error is not None
    assert post_failed.error.code is ServiceErrorCode.POST_PROCESSING_FAILED
    assert post_failed.value.final_available_floor_plan is plan

    def opening_failure(request, *, config, include_details):
        return FeatureExecution(
            OpeningGenerationResult(
                OpeningGenerationStatus.INFEASIBLE,
                None,
                "controlled",
                "controlled failure",
            ),
            SimpleNamespace(raw_status="INFEASIBLE"),
            ExecutionMetadata(True, 0.01),
        )

    opening_failed = invoke(
        initial_success,
        config=config,
        openings=opening_failure,
        scoring=lambda *a, **k: (_ for _ in ()).throw(AssertionError("scoring must not run")),
    )
    assert opening_failed.status is ServiceStatus.PARTIAL
    assert opening_failed.value is not None
    assert opening_failed.error is not None
    assert opening_failed.error.code is ServiceErrorCode.OPENING_GENERATION_FAILED

    critical_failure = invoke(
        initial_success,
        config=config,
        scoring=lambda *a, **k: FeatureExecution(
            FloorPlanScoringResult(0.0, False, None),
            SimpleNamespace(evaluator_results=()),
            ExecutionMetadata(True, 0.01),
        ),
    )
    assert critical_failure.status is ServiceStatus.INVALID_RESULT
    assert critical_failure.value is not None
    assert critical_failure.value.final_available_floor_plan is plan
    assert critical_failure.error is not None
    assert critical_failure.error.code is ServiceErrorCode.EVALUATION_FAILED

    evaluation_failed = invoke(
        initial_success,
        config=config,
        scoring=lambda *a, **k: (_ for _ in ()).throw(EvaluatorExecutionError("controlled failure")),
    )
    assert evaluation_failed.status is ServiceStatus.PARTIAL
    assert evaluation_failed.value is not None
    assert evaluation_failed.value.final_available_floor_plan is plan
    assert evaluation_failed.error is not None
    assert evaluation_failed.error.code is ServiceErrorCode.EVALUATION_FAILED

    ventilation_incomplete = invoke(
        initial_success,
        config=config,
        scoring=lambda *a, **k: FeatureExecution(
            FloorPlanScoringResult(70.0, True, None),
            SimpleNamespace(
                evaluator_results=(
                    SimpleNamespace(
                        evaluator_key="natural_ventilation",
                        visualization_payload=SimpleNamespace(
                            status=VentilationEvaluationStatus.INCOMPLETE
                        ),
                    ),
                )
            ),
            ExecutionMetadata(True, 0.01),
        ),
    )
    assert ventilation_incomplete.status is ServiceStatus.PARTIAL
    assert ventilation_incomplete.value is not None
    assert ventilation_incomplete.error is not None
    assert ventilation_incomplete.error.code is ServiceErrorCode.EVALUATION_FAILED

    clock_now = [0.0]

    def controlled_clock():
        return clock_now[0]

    def post_finishes_after_deadline(request, *, config, include_details):
        clock_now[0] = 121.0
        return fake_post_processing(request, config=config, include_details=include_details)

    deadline_result = invoke(
        initial_success,
        config=config,
        clock=controlled_clock,
        post=post_finishes_after_deadline,
        openings=lambda *a, **k: (_ for _ in ()).throw(AssertionError("openings must not start after deadline")),
    )
    assert deadline_result.status is ServiceStatus.PARTIAL
    assert deadline_result.value is not None
    assert deadline_result.value.latest_completed_stage == "post_processing"
    assert deadline_result.error is not None
    assert deadline_result.error.code is ServiceErrorCode.GENERATION_TIMEOUT

    infeasible = invoke(lambda *a, **k: execution(SolverStatus.INFEASIBLE, None), config=config)
    assert infeasible.status is ServiceStatus.UNSUCCESSFUL
    assert infeasible.error is not None
    assert infeasible.error.code is ServiceErrorCode.INFEASIBLE_REQUIREMENTS
    assert len(infeasible.value.initial_attempts) == 1

    exhausted = invoke(lambda *a, **k: execution(SolverStatus.UNKNOWN, None), config=config)
    assert exhausted.status is ServiceStatus.UNSUCCESSFUL
    assert exhausted.error is not None
    assert exhausted.error.code is ServiceErrorCode.ATTEMPTS_EXHAUSTED
    assert len(exhausted.value.initial_attempts) == 5
    malformed = invoke(lambda *a, **k: execution(SolverStatus.FEASIBLE, None), config=config)
    assert malformed.status is ServiceStatus.INVALID_RESULT and malformed.value is not None
    assert len(malformed.value.initial_attempts) == 1 and malformed.error is not None

    short_execution = replace(config.execution, total_time_budget_seconds=1)
    short_config = replace(config, execution=short_execution)
    timed_out = invoke(
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("solver must not run")),
        config=short_config,
        clock=[0, 0, 0, 2, 2, 2, 2],
    )
    assert timed_out.status is ServiceStatus.UNSUCCESSFUL
    assert timed_out.error is not None
    assert timed_out.error.code is ServiceErrorCode.GENERATION_TIMEOUT

    no_rounds = replace(config, execution=replace(config.execution, maximum_refinement_rounds=0))
    for stage in ("initial_feasible", "initial_infeasible", "post", "openings", "scoring", "scoring_rejected"):
        now = [0.0]
        started = []
        def late_solver(*args, **kwargs):
            started.append("initial")
            if stage.startswith("initial"):
                now[0] = 121.0
            return execution(SolverStatus.INFEASIBLE, None) if stage == "initial_infeasible" else execution(SolverStatus.FEASIBLE, plan)
        def late_post(*args, **kwargs):
            started.append("post")
            if stage == "post":
                now[0] = 121.0
            return fake_post_processing(*args, **kwargs)
        def late_openings(*args, **kwargs):
            started.append("openings")
            if stage == "openings":
                now[0] = 121.0
            return fake_openings(*args, **kwargs)
        def late_scoring(*args, **kwargs):
            started.append("scoring")
            now[0] = 121.0
            result = fake_scoring(*args, **kwargs)
            if stage == "scoring_rejected":
                return replace(result, result=FloorPlanScoringResult(0.0, False, None))
            return result
        late = invoke(late_solver, config=no_rounds, clock=lambda: now[0], post=late_post,
                      openings=late_openings, scoring=late_scoring)
        assert late.error.code is ServiceErrorCode.GENERATION_TIMEOUT, (stage, late)
        assert late.status is (ServiceStatus.UNSUCCESSFUL if stage == "initial_infeasible" else ServiceStatus.PARTIAL)
        assert late.error.stage == {"initial_feasible": "initial_solving", "initial_infeasible": "initial_solving",
            "post": "post_processing", "openings": "opening_generation", "scoring": "architectural_evaluation",
            "scoring_rejected": "architectural_evaluation"}[stage]
        expected = {"initial_feasible": ["initial"], "initial_infeasible": ["initial"],
            "post": ["initial", "post"], "openings": ["initial", "post", "openings"],
            "scoring": ["initial", "post", "openings", "scoring"],
            "scoring_rejected": ["initial", "post", "openings", "scoring"]}
        assert started == expected[stage]
        if stage.startswith("scoring"):
            assert late.value.architectural_evaluation is not None
    now = [0.0]
    def late_preprocessing(*args, **kwargs):
        now[0] = 121.0
        return fixture_preprocessing()
    late = invoke(lambda *a, **k: (_ for _ in ()).throw(AssertionError("solver must not run")),
                  config=no_rounds, clock=lambda: now[0], preprocessing=late_preprocessing)
    assert late.error.code is ServiceErrorCode.GENERATION_TIMEOUT
    assert late.error.stage == "requirements_preprocessing" and late.value.preprocessing is not None
    print("Controlled generation-service checks: OK")


if __name__ == "__main__":
    main()
