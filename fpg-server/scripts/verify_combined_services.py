"""Simulate a caller coordinating the independent spatial and generation services."""

from app.services.contracts import ServiceStatus
from app.services.floor_plan.service import prepare_and_generate
from app.services.spatial.service import prepare_spatial
from scripts.verification_scenarios import (
    representative_generation_input,
    representative_spatial_input,
)


def main() -> None:
    spatial_result = prepare_spatial(representative_spatial_input())
    if spatial_result.status is not ServiceStatus.SUCCEEDED or spatial_result.value is None:
        raise RuntimeError(f"Representative spatial preparation failed: {spatial_result.error}")
    spatial = spatial_result.value

    generation_request = representative_generation_input(spatial)
    generation_result = prepare_and_generate(generation_request)
    if generation_result.status is not ServiceStatus.SUCCEEDED or generation_result.value is None:
        raise RuntimeError(f"Representative combined generation failed: {generation_result.error}")
    generated = generation_result.value

    assert generation_request.floor_limits.max_width == spatial.floor_width
    assert generation_request.floor_limits.max_length == spatial.floor_length
    assert generation_request.placement_origin == spatial.placement_origin
    assert generation_request.floor_width_alignment is spatial.floor_width_alignment
    assert generated.request is generation_request
    assert generated.post_processing is not None
    assert generated.post_processing.result.status.value == "success"
    assert generated.opening_generation is not None
    assert generated.opening_generation.result.solved
    assert generated.architectural_evaluation is not None
    assert generated.architectural_evaluation.result.passed_critical
    hallway_count = sum(
        room.room_type.value == "hallway"
        for room in generated.initial_successful_geometry.rooms
    )
    execution = generated.effective_configuration.execution
    assert execution.minimum_hallway_count <= hallway_count <= execution.maximum_hallway_count
    print(
        "Combined services: "
        f"usable={spatial.floor_width}x{spatial.floor_length} units, "
        f"alignment={spatial.floor_width_alignment.value}, "
        f"status={generation_result.status.value}, "
        f"hallways={hallway_count}, "
        f"refinements={len(generated.refinement_rounds)}, "
        f"score={generated.architectural_evaluation.result.total_score:.2f}, "
        f"elapsed={generated.elapsed_seconds:.3f}s"
    )


if __name__ == "__main__":
    main()
