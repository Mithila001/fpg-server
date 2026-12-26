from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Generic, TypeVar


class ServiceStatus(StrEnum):
    SUCCEEDED = "succeeded"
    PARTIAL = "partial"
    INVALID_RESULT = "invalid_result"
    UNSUCCESSFUL = "unsuccessful"
    INVALID_INPUT = "invalid_input"
    INVALID_CONFIGURATION = "invalid_configuration"
    FAILED = "failed"


class ServiceErrorCode(StrEnum):
    INVALID_INPUT = "INVALID_INPUT"
    INVALID_CONFIGURATION = "INVALID_CONFIGURATION"
    NO_BUILDABLE_SPACE = "NO_BUILDABLE_SPACE"
    INFEASIBLE_REQUIREMENTS = "INFEASIBLE_REQUIREMENTS"
    ATTEMPTS_EXHAUSTED = "ATTEMPTS_EXHAUSTED"
    GENERATION_TIMEOUT = "GENERATION_TIMEOUT"
    POST_PROCESSING_FAILED = "POST_PROCESSING_FAILED"
    OPENING_GENERATION_FAILED = "OPENING_GENERATION_FAILED"
    EVALUATION_FAILED = "EVALUATION_FAILED"
    INTERNAL_ERROR = "INTERNAL_ERROR"


@dataclass(frozen=True, slots=True)
class ServiceError:
    code: ServiceErrorCode
    message: str
    stage: str | None = None
    details: dict[str, object] | None = None


T = TypeVar("T")


@dataclass(frozen=True, slots=True)
class ServiceResult(Generic[T]):
    status: ServiceStatus
    value: T | None = None
    error: ServiceError | None = None

    def __post_init__(self) -> None:
        if self.status is ServiceStatus.SUCCEEDED:
            if self.value is None or self.error is not None:
                raise ValueError("successful service results require a value and no error")
        elif self.status is ServiceStatus.PARTIAL:
            if self.value is None:
                raise ValueError("partial service results require an available value")
        elif self.status is ServiceStatus.INVALID_RESULT:
            if self.error is None:
                raise ValueError("invalid results require a structured error")
        elif self.error is None or self.value is not None:
            raise ValueError("failed service results require an error and no value")
