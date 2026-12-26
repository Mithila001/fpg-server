"""One representative end-to-end generation run using a direct Python caller."""

from app.services.contracts import ServiceStatus
from app.services.floor_plan.service import prepare_and_generate
from scripts.verification_scenarios import representative_generation_input


def main() -> None:
    result = prepare_and_generate(representative_generation_input())
    if result.status is not ServiceStatus.SUCCEEDED or result.value is None:
        raise RuntimeError(f"Representative direct generation failed: {result.error}")

    output = result.value
    config = output.effective_configuration.execution
    hallway_count = sum(
        room.room_type.value == "hallway"
        for room in output.initial_successful_geometry.rooms
    )
    assert config.minimum_hallway_count <= hallway_count <= config.maximum_hallway_count
    assert output.effective_configuration.refinement_solver.name == "refinement_b"
    assert len(output.initial_attempts) <= config.maximum_initial_solving_attempts
    assert len(output.refinement_rounds) <= config.maximum_refinement_rounds
    assert all(item.config.name == "refinement_b" for item in output.refinement_rounds)
    assert output.post_processing is not None
    assert output.post_processing.result.status.value == "success"
    assert output.opening_generation is not None and output.opening_generation.result.solved
    assert output.architectural_evaluation is not None
    assert output.architectural_evaluation.result.passed_critical
    ventilation = next(
        item
        for item in output.architectural_evaluation.details.evaluator_results
        if str(item.evaluator_key) == "natural_ventilation"
    )
    assert getattr(ventilation.visualization_payload, "status", None).value != "incomplete"
    assert output.latest_completed_stage == "architectural_evaluation"
    seeds = [item.seed for item in output.initial_attempts]
    seeds.extend(item.seed for item in output.refinement_rounds)
    opening_stage = next(item for item in output.stage_records if item.stage == "opening_generation")
    assert opening_stage.seed is not None
    seeds.append(opening_stage.seed)
    assert len(seeds) == len(set(seeds))
    assert all(1 <= seed <= 2**31 - 1 for seed in seeds)
    assert all(item.config.solver.random_seed == item.seed for item in output.initial_attempts)
    assert all(item.config.solver.random_seed == item.seed for item in output.refinement_rounds)
    assert opening_stage.solver_configuration.random_seed == opening_stage.seed
    assert output.elapsed_seconds < config.total_time_budget_seconds
    assert all(item.duration_seconds >= 0 for item in output.stage_records)

    print(
        "Direct generation: "
        f"status={result.status.value}, "
        f"attempts={len(output.initial_attempts)}, "
        f"hallways={hallway_count}, "
        f"refinements={len(output.refinement_rounds)}, "
        f"score={output.architectural_evaluation.result.total_score:.2f}, "
        f"elapsed={output.elapsed_seconds:.3f}s, "
        f"latest_stage={output.latest_completed_stage}"
    )


if __name__ == "__main__":
    main()
