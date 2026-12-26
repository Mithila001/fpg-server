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
from fpg_core.floor_plan_openings.contracts import OpeningGenerationResult, OpeningGenerationStatus
from fpg_core.floor_plan_post_processing.contracts import PipelineStatus, PostProcessingResult
from fpg_core.floor_plan_scoring.types import FloorPlanScoringResult
from fpg_core.floor_plan_scoring.exceptions import EvaluatorExecutionError
from fpg_core.floor_plan_scoring.evaluators.natural_ventilation import VentilationEvaluationStatus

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


def invoke(fake_solver, *, config=None, clock=None, post=None, openings=None, scoring=None):
    configured = config or load_configuration()
    request = FloorPlanGenerationInput(
        FloorLimits(100, 80),
        "4:3",
        (),
        Point(20, 30),
    )
    with (
        patch.object(service, "load_configuration", return_value=configured),
        patch.object(service, "prepare_generation_input", return_value=fixture_preprocessing()),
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
    return FeatureExecution(result, SimpleNamespace(evaluator_results=()), ExecutionMetadata(True, 0.01))


def main() -> None:
    invalid_input = service.prepare_and_generate(object())
    assert invalid_input.status is ServiceStatus.INVALID_INPUT
    assert invalid_input.error is not None
    assert invalid_input.error.code is ServiceErrorCode.INVALID_INPUT

    config = load_configuration()
    assert config.execution.total_time_budget_seconds == 120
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
    with (
        patch.object(service, "load_configuration", side_effect=ValueError("bad configuration")),
        patch.object(service.secrets, "randbelow", return_value=100),
    ):
        invalid_configuration = service.prepare_and_generate(request)
    assert invalid_configuration.status is ServiceStatus.INVALID_CONFIGURATION
    assert invalid_configuration.error is not None
    assert invalid_configuration.error.code is ServiceErrorCode.INVALID_CONFIGURATION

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

    def incomplete_refinement(request, *, config, include_details):
        if config.name == "initial_generation":
            return execution(SolverStatus.FEASIBLE, plan)
        return execution(SolverStatus.FEASIBLE, None)

    incomplete = invoke(incomplete_refinement, config=config)
    assert incomplete.status is ServiceStatus.PARTIAL
    assert incomplete.value is not None
    assert incomplete.value.latest_successful_geometry is plan
    assert incomplete.value.completion_error is not None
    assert incomplete.value.completion_error.code is ServiceErrorCode.INTERNAL_ERROR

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
    assert post_failed.value.completion_error is not None
    assert post_failed.value.completion_error.code is ServiceErrorCode.POST_PROCESSING_FAILED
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
    assert opening_failed.value.completion_error is not None
    assert opening_failed.value.completion_error.code is ServiceErrorCode.OPENING_GENERATION_FAILED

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
    assert evaluation_failed.value.completion_error is not None
    assert evaluation_failed.value.completion_error.code is ServiceErrorCode.EVALUATION_FAILED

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
    assert ventilation_incomplete.value.completion_error is not None
    assert ventilation_incomplete.value.completion_error.code is ServiceErrorCode.EVALUATION_FAILED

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
    assert deadline_result.value.completion_error is not None
    assert deadline_result.value.completion_error.code is ServiceErrorCode.GENERATION_TIMEOUT

    infeasible = invoke(lambda *a, **k: execution(SolverStatus.INFEASIBLE, None), config=config)
    assert infeasible.status is ServiceStatus.UNSUCCESSFUL
    assert infeasible.error is not None
    assert infeasible.error.code is ServiceErrorCode.INFEASIBLE_REQUIREMENTS
    assert len(infeasible.error.details["attempts"]) == 1

    exhausted = invoke(lambda *a, **k: execution(SolverStatus.UNKNOWN, None), config=config)
    assert exhausted.status is ServiceStatus.UNSUCCESSFUL
    assert exhausted.error is not None
    assert exhausted.error.code is ServiceErrorCode.ATTEMPTS_EXHAUSTED
    assert len(exhausted.error.details["attempts"]) == 5

    short_execution = replace(config.execution, total_time_budget_seconds=1)
    short_config = replace(config, execution=short_execution)
    timed_out = invoke(
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("solver must not run")),
        config=short_config,
        clock=[0, 0, 0, 2, 2, 2],
    )
    assert timed_out.status is ServiceStatus.UNSUCCESSFUL
    assert timed_out.error is not None
    assert timed_out.error.code is ServiceErrorCode.GENERATION_TIMEOUT
    print("Controlled generation-service checks: OK")


if __name__ == "__main__":
    main()
