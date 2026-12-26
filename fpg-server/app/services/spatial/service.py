from __future__ import annotations

import logging
import tomllib

from fpg_core.buildable_land.api import (
    BuildableLandConfig,
    BuildableLandConfigurationError,
    BuildableLandError,
    BuildableLandInputError,
    BuildableLandRequest,
    BuildableLandStatus,
    calculate_buildable_land,
)
from fpg_core.domain import BuildableSpaceErrorCode
from fpg_core.usable_land.api import (
    UsableLandConfig,
    UsableLandConfigurationError,
    UsableLandError,
    UsableLandInputError,
    UsableLandRequest,
    UsableLandStatus,
    find_usable_land,
)

from app.configuration import load_spatial_configuration
from app.services.contracts import (
    ServiceError,
    ServiceErrorCode,
    ServiceResult,
    ServiceStatus,
)
from app.services.spatial.contracts import SpatialPreparationInput, SpatialPreparationOutput

logger = logging.getLogger(__name__)

_INVALID_GEOMETRY_CODES = {
    BuildableSpaceErrorCode.INVALID_REQUEST,
    BuildableSpaceErrorCode.INVALID_LAND_BOUNDARY,
    BuildableSpaceErrorCode.NON_CONVEX_LAND,
    BuildableSpaceErrorCode.SELF_INTERSECTING_LAND,
    BuildableSpaceErrorCode.INVALID_ROAD_ATTACHMENT,
    BuildableSpaceErrorCode.MULTIPLE_MAIN_ENTRY_ROADS,
    BuildableSpaceErrorCode.UNSUPPORTED_ROAD_TYPE,
}


def _diagnostic(error: Exception, duration: float, stage: str) -> dict[str, object]:
    details: dict[str, object] = {"duration_seconds": duration, "stage": stage}
    core_code = getattr(error, "code", None)
    if core_code is not None:
        details["core_code"] = getattr(core_code, "value", str(core_code))
    core_details = getattr(error, "details", None)
    if isinstance(core_details, dict):
        details["core_details"] = core_details
    return details


def prepare_spatial(
    request: SpatialPreparationInput,
) -> ServiceResult[SpatialPreparationOutput]:
    """Calculate buildable land and its best road-aligned usable rectangle."""
    try:
        return _prepare_spatial(request)
    except Exception:
        logger.exception("Spatial preparation failed unexpectedly")
        return ServiceResult(
            ServiceStatus.FAILED,
            error=ServiceError(ServiceErrorCode.INTERNAL_ERROR, "Spatial preparation failed unexpectedly.", stage="spatial"),
        )


def _prepare_spatial(request: SpatialPreparationInput) -> ServiceResult[SpatialPreparationOutput]:
    if not isinstance(request, SpatialPreparationInput):
        return ServiceResult(
            ServiceStatus.INVALID_INPUT,
            error=ServiceError(
                ServiceErrorCode.INVALID_INPUT,
                "A SpatialPreparationInput is required.",
                stage="request_validation",
            ),
        )

    try:
        spatial = load_spatial_configuration()
    except (OSError, tomllib.TOMLDecodeError, KeyError, TypeError, ValueError, BuildableLandConfigurationError, UsableLandConfigurationError):
        return ServiceResult(
            ServiceStatus.INVALID_CONFIGURATION,
            error=ServiceError(
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Spatial service configuration is invalid.",
                stage="configuration",
            ),
        )

    buildable_config = BuildableLandConfig(
        setback_profile=spatial.buildable_space.active_profile,
        validation_limits=spatial.buildable_space.validation_limits,
    )
    usable_values = spatial.buildable_space.usable_land_constraints
    usable_config = UsableLandConfig(
        minimum_width=usable_values.minimum_width,
        minimum_length=usable_values.minimum_length,
        search_resolution=usable_values.search_resolution,
        maximum_sweep_lines=usable_values.maximum_sweep_lines,
    )

    try:
        buildable_execution = calculate_buildable_land(
            BuildableLandRequest(request.to_core_request()),
            config=buildable_config,
            include_details=True,
        )
    except BuildableLandConfigurationError:
        return ServiceResult(
            ServiceStatus.INVALID_CONFIGURATION,
            error=ServiceError(
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Spatial buildable-land configuration is invalid.",
                stage="buildable_land",
            ),
        )
    except BuildableLandInputError as exc:
        return ServiceResult(
            ServiceStatus.INVALID_INPUT,
            error=ServiceError(
                ServiceErrorCode.INVALID_INPUT,
                "Land geometry or road attachments are invalid.",
                stage="buildable_land",
                details=_diagnostic(exc, 0.0, "buildable_land"),
            ),
        )
    except BuildableLandError as exc:
        if exc.code in _INVALID_GEOMETRY_CODES:
            return ServiceResult(
                ServiceStatus.INVALID_INPUT,
                error=ServiceError(
                    ServiceErrorCode.INVALID_INPUT,
                    "Land geometry or road attachments are invalid.",
                    stage="buildable_land",
                    details=_diagnostic(exc, 0.0, "buildable_land"),
                ),
            )
        return ServiceResult(
            ServiceStatus.FAILED,
            error=ServiceError(
                ServiceErrorCode.INTERNAL_ERROR,
                "Buildable-land calculation failed.",
                stage="buildable_land",
                details=_diagnostic(exc, 0.0, "buildable_land"),
            ),
        )
    except Exception:
        logger.exception("Buildable-land calculation failed unexpectedly")
        return ServiceResult(
            ServiceStatus.FAILED,
            error=ServiceError(
                ServiceErrorCode.INTERNAL_ERROR,
                "Buildable-land calculation failed unexpectedly.",
                stage="buildable_land",
            ),
        )

    buildable_duration = buildable_execution.metadata.duration_seconds
    buildable = buildable_execution.result
    if buildable.status is BuildableLandStatus.NO_BUILDABLE_LAND:
        return ServiceResult(
            ServiceStatus.UNSUCCESSFUL,
            error=ServiceError(
                ServiceErrorCode.NO_BUILDABLE_SPACE,
                buildable.outcome_message or "Setbacks leave no buildable land.",
                stage="buildable_land",
                details={
                    "duration_seconds": buildable_duration,
                    "edge_classifications": [
                        {"edge_index": item.edge_index, "side": item.side.value}
                        for item in (buildable_execution.details.edge_classifications if buildable_execution.details else ())
                    ],
                },
            ),
        )

    try:
        usable_execution = find_usable_land(
            UsableLandRequest(buildable.buildable_land, buildable.normalized_land),
            config=usable_config,
            include_details=True,
        )
    except UsableLandConfigurationError:
        return ServiceResult(
            ServiceStatus.INVALID_CONFIGURATION,
            error=ServiceError(
                ServiceErrorCode.INVALID_CONFIGURATION,
                "Usable-land configuration is invalid.",
                stage="usable_land",
            ),
        )
    except UsableLandInputError as exc:
        return ServiceResult(
            ServiceStatus.INVALID_INPUT,
            error=ServiceError(
                ServiceErrorCode.INVALID_INPUT,
                "Land geometry or road attachments are invalid.",
                stage="usable_land",
                details=_diagnostic(exc, buildable_duration, "usable_land"),
            ),
        )
    except UsableLandError as exc:
        if exc.code is BuildableSpaceErrorCode.SEARCH_LIMIT_EXCEEDED:
            return ServiceResult(
                ServiceStatus.UNSUCCESSFUL,
                error=ServiceError(
                    ServiceErrorCode.SPATIAL_SEARCH_LIMIT_EXCEEDED,
                    "Usable-land search exceeds the configured limit.",
                    stage="usable_land",
                    details=_diagnostic(exc, buildable_duration, "usable_land"),
                ),
            )
        return ServiceResult(
            ServiceStatus.FAILED,
            error=ServiceError(
                ServiceErrorCode.INTERNAL_ERROR,
                "Usable-land calculation failed.",
                stage="usable_land",
                details=_diagnostic(exc, buildable_duration, "usable_land"),
            ),
        )
    except Exception:
        logger.exception("Usable-land calculation failed unexpectedly")
        return ServiceResult(
            ServiceStatus.FAILED,
            error=ServiceError(
                ServiceErrorCode.INTERNAL_ERROR,
                "Usable-land calculation failed unexpectedly.",
                stage="usable_land",
            ),
        )

    usable_duration = usable_execution.metadata.duration_seconds
    usable = usable_execution.result
    if usable.status is UsableLandStatus.NO_USABLE_LAND:
        return ServiceResult(
            ServiceStatus.UNSUCCESSFUL,
            error=ServiceError(
                ServiceErrorCode.NO_BUILDABLE_SPACE,
                usable.outcome_message or "No usable floor space meets the configured limits.",
                stage="usable_land",
                details={
                    "duration_seconds": buildable_duration + usable_duration,
                    "evaluated_rectangle_pairs": (
                        usable_execution.details.evaluated_rectangle_pairs
                        if usable_execution.details
                        else None
                    ),
                },
            ),
        )

    output = SpatialPreparationOutput(
        buildable=buildable,
        buildable_details=buildable_execution.details,
        usable=usable,
        usable_details=usable_execution.details,
        project_units_per_meter=spatial.project_units_per_meter,
        duration_seconds=buildable_duration + usable_duration,
    )
    return ServiceResult(ServiceStatus.SUCCEEDED, value=output)
