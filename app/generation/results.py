from dataclasses import replace

from fpg_core.floor_plan_solver import SeedSource

def error_payload(exc, *, stage, rejected=False, code=None):
    cause = exc.__cause__ or exc
    raw_code = code or getattr(cause, "code", None)
    return {
        "stage": stage,
        "code": getattr(raw_code, "value", raw_code),
        "message": str(exc),
        "type": type(exc).__name__,
        "rejected": rejected,
    }


def score_candidate(adapter, specification, circulation, *, debug):
    result = adapter.score_candidate(specification, circulation, debug=debug)
    return result, adapter.final_score(result)


def refinement_profile(config):
    profile = config.floor_plan_solver.refinement_a
    return replace(
        profile,
        seed=replace(profile.seed, source=SeedSource.EXISTING_FLOOR_PLAN, require_source=True),
    )
