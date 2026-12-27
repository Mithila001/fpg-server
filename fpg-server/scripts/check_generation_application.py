"""Focused simulated checks for application generation policy."""
from types import SimpleNamespace as NS
from unittest.mock import patch

from app.application import generation
from app.application.contracts import GenerationJobRequirements, ProgressKind, TerminationReason
from app.configuration import GenerationPolicyConfiguration
from app.services.contracts import ServiceError, ServiceErrorCode, ServiceResult, ServiceStatus
from app.services.floor_plan.service import _GenerationContext, _emit, _next_seed


def success(score, critical=True):
    evaluation = NS(result=NS(total_score=score, passed_critical=critical))
    return ServiceResult(ServiceStatus.SUCCEEDED, NS(final_available_floor_plan=object(), latest_completed_stage="architectural_evaluation", architectural_evaluation=evaluation))


def failure(code):
    return ServiceResult(ServiceStatus.UNSUCCESSFUL, error=ServiceError(code, "simulated"))


def run(results, budget=3):
    clock = [0.0]
    events, deadlines = [], []
    allocated = set()
    def generate(_request, *, deadline, progress, run_number, used_seeds):
        assert used_seeds is allocated or used_seeds == allocated
        context = _GenerationContext(0, 1, None, used_seeds=used_seeds)
        seed = _next_seed(context)
        assert seed not in allocated
        allocated.add(seed)
        deadlines.append(deadline)
        clock[0] += 1
        return results.pop(0)
    with patch.object(generation.time, "monotonic", side_effect=lambda: clock[0]), patch.object(generation, "prepare_and_generate", side_effect=generate):
        result = generation.generate_job(GenerationJobRequirements(None, budget), progress=events.append)
    return result, events, deadlines


def main():
    result, events, deadlines = run([success(91)])
    assert result.termination is TerminationReason.TARGET_REACHED and result.selected.score == 91
    assert [e.kind for e in events] == [ProgressKind.RUN_STARTED, ProgressKind.RUN_OUTCOME, ProgressKind.QUALITY, ProgressKind.FINISHED]
    result, events, deadlines = run([failure(ServiceErrorCode.INFEASIBLE_REQUIREMENTS), success(79), success(90)])
    assert result.selected.score == 90 and deadlines == [3, 3, 3]
    assert [e.outcome for e in events if e.kind is ProgressKind.QUALITY] == ['invalid', 'below_minimum', 'target_reached']
    assert next(e.outcome for e in events if e.kind is ProgressKind.RUN_OUTCOME) == 'infeasible_requirements'
    result, _, _ = run([success(81), success(88), success(82)])
    assert result.termination is TerminationReason.BUDGET_EXHAUSTED and result.selected.score == 88
    result, _, _ = run([success(99, False), success(79), failure(ServiceErrorCode.GENERATION_TIMEOUT)])
    assert result.selected is None
    result, _, _ = run([failure(ServiceErrorCode.INTERNAL_ERROR)])
    assert result.termination is TerminationReason.ERROR
    for args in [(0, 600, 80, 90), (120, 601, 80, 90), (120, 600, 91, 90), (120, 600, -1, 90)]:
        try:
            GenerationPolicyConfiguration(*args)
            raise AssertionError(args)
        except ValueError:
            pass
    for budget in [0, -1, 601, float('nan'), True]:
        try:
            generation.generate_job(GenerationJobRequirements(None, budget))
            raise AssertionError(budget)
        except ValueError:
            pass
    first = _GenerationContext(0, 123, None)
    second = _GenerationContext(0, 123, None)
    assert [_next_seed(first) for _ in range(8)] == [_next_seed(second) for _ in range(8)]
    events = []
    context = _GenerationContext(0, 1, None, progress=events.append)
    geometry = [1]
    _emit(context, ProgressKind.INITIAL_GEOMETRY, geometry=geometry)
    geometry.append(2)
    assert events[0].geometry == [1]
    print("Application generation checks: OK")


if __name__ == "__main__":
    main()
