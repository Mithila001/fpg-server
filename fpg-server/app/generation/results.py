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
