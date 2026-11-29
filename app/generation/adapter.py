from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any

from app.config.codec import ResolvedSystemConfiguration


class FpgCoreAdapterError(RuntimeError):
    pass


class FpgCoreCandidateRejected(FpgCoreAdapterError):
    """Expected candidate-level rejection that should be recorded with score 0."""

    def __init__(self, message: str, *, cause_type: str) -> None:
        self.cause_type = cause_type
        super().__init__(message)


@dataclass(slots=True)
class SearchTrial:
    trial_no: int
    suggestion: Any
    candidate: Any


class IncrementalCandidateSearch:
    def __init__(self, session: Any) -> None:
        self._session = session
        self._issued = 0
        self._has_pending = False

    @property
    def has_remaining_trials(self) -> bool:
        return int(self._session.remaining_trials) > 0

    def ask(self) -> SearchTrial:
        suggestion = self._session.ask_next_trial()
        self._issued += 1
        self._has_pending = True
        return SearchTrial(
            trial_no=self._issued,
            suggestion=suggestion,
            candidate=suggestion.candidate,
        )

    def record_score(self, trial: SearchTrial, score: float, *, usable: bool = True) -> None:
        self._session.record_score(trial.suggestion, score, usable=usable)
        self._has_pending = False

    def fail_pending(self) -> None:
        if not self._has_pending:
            return
        self._session.fail_pending_trial()
        self._has_pending = False


class FpgCoreAdapter:
    """Explicit adapter for the documented public fpg-core consumer API."""

    def __init__(self, configuration: ResolvedSystemConfiguration) -> None:
        self.core_config = configuration

    def _required(self, section: str) -> Any:
        value = getattr(self.core_config, section)
        if value is None:
            raise FpgCoreAdapterError(f"Required configuration section {section!r} is missing")
        return value

    @staticmethod
    def execution_mode(*, debug: bool) -> Any:
        from fpg_core.domain import ExecutionMode

        return ExecutionMode.DEBUG if debug else ExecutionMode.PRODUCTION

    def preprocess(
        self,
        floor_plan_request: dict[str, Any],
        *,
        debug: bool,
    ) -> Any:
        from fpg_core.domain import RoomType
        from fpg_core.floor_plan_preprocessing import (
            FloorLimits,
            PreprocessingInput,
            PreprocessingRequest,
            RequestedRoom,
            prepare_generation_input,
        )

        try:
            limits_payload = floor_plan_request["floor_limits"]
            rooms_payload = floor_plan_request["rooms"]
            aspect_ratio = floor_plan_request["aspect_ratio"]
        except KeyError as exc:
            raise FpgCoreAdapterError(
                f"floor_plan_request is missing required field {exc.args[0]!r}"
            ) from exc
        if not isinstance(limits_payload, dict):
            raise FpgCoreAdapterError("floor_limits must be a JSON object")
        if not isinstance(rooms_payload, list):
            raise FpgCoreAdapterError("rooms must be a JSON array")

        try:
            request = PreprocessingRequest(
                floor_limits=FloorLimits(
                    max_width=float(limits_payload["max_width"]),
                    max_length=float(limits_payload["max_length"]),
                ),
                aspect_ratio=aspect_ratio,
                rooms=tuple(
                    RequestedRoom(
                        room_type=RoomType(item["room_type"]),
                        id=item.get("id"),
                        name=item.get("name"),
                        requested_size=item.get("requested_size"),
                    )
                    for item in rooms_payload
                ),
            )
            return prepare_generation_input(
                PreprocessingInput(
                    request=request,
                    config=self._required("preprocessing"),
                ),
                mode=self.execution_mode(debug=debug),
            )
        except FpgCoreAdapterError:
            raise
        except Exception as exc:
            raise FpgCoreAdapterError(f"FPG Core preprocessing failed: {exc}") from exc

    def create_candidate_search(
        self,
        prepared: Any,
        *,
        trial_count: int,
    ) -> IncrementalCandidateSearch:
        from fpg_core.candidate_search import (
            CandidateSearchConfig,
            CandidateSearchInput,
            CandidateSearchSession,
            build_candidate_search_targets,
        )

        specification = prepared.generation_spec
        search_config = self._required("candidate_search")

        search_input = CandidateSearchInput(
            targets=build_candidate_search_targets(specification),
            grid=prepared.candidate_grid,
            hallway_room_count_range=prepared.hallway_room_count_range,
            config=CandidateSearchConfig(
                max_grid_node_count=search_config.max_grid_node_count,
                trial_count=trial_count,
                random_seed=search_config.random_seed,
            ),
            # Score externally so each stage can be recorded and cancelled.
            evaluator=lambda _candidate: 0.0,
        )
        return IncrementalCandidateSearch(CandidateSearchSession(search_input))

    def run_circulation(
        self,
        candidate: Any,
        *,
        prepared: Any,
        debug: bool,
    ) -> Any:
        from fpg_core.candidate_circulation import (
            CandidateCirculationInput,
            CirculationPathNotFoundError,
            refine_candidate_circulation,
        )

        try:
            return refine_candidate_circulation(
                CandidateCirculationInput(
                    candidate=candidate,
                    config=self._circulation_config(candidate),
                    room_relations=prepared.generation_spec.room_relations,
                ),
                mode=self.execution_mode(debug=debug),
            )
        except CirculationPathNotFoundError as exc:
            raise FpgCoreCandidateRejected(
                str(exc),
                cause_type=type(exc).__name__,
            ) from exc
        except Exception as exc:
            raise FpgCoreAdapterError(f"FPG Core candidate circulation failed: {exc}") from exc

    def score_candidate(
        self,
        specification: Any,
        circulation_execution: Any,
        *,
        debug: bool,
    ) -> Any:
        from fpg_core.candidate_scoring import (
            CandidateScoringInput,
            create_default_registry,
            evaluate_candidate,
        )

        try:
            return evaluate_candidate(
                CandidateScoringInput(
                    specification=specification,
                    candidate=circulation_execution.result.candidate,
                    final_circulation=circulation_execution.result.final_circulation,
                    hallway_classifications=(circulation_execution.result.hallway_classifications),
                ),
                registry=create_default_registry(),
                config=self._required("candidate_scoring"),
                mode=self.execution_mode(debug=debug),
            )
        except Exception as exc:
            raise FpgCoreAdapterError(f"FPG Core candidate scoring failed: {exc}") from exc

    @staticmethod
    def final_score(scoring_result: Any) -> float:
        try:
            return float(scoring_result.total_score)
        except (AttributeError, TypeError, ValueError) as exc:
            raise FpgCoreAdapterError(
                "Candidate scoring did not return a numeric total_score"
            ) from exc

    @staticmethod
    def generation_specification_for_candidate(prepared: Any, candidate: Any) -> Any:
        try:
            return prepared.generation_spec_for_candidate(candidate)
        except ValueError as exc:
            raise FpgCoreCandidateRejected(
                f"Candidate-specific floor-plan specification failed: {exc}",
                cause_type=type(exc).__name__,
            ) from exc
        except Exception as exc:
            raise FpgCoreAdapterError(
                f"Candidate-specific floor-plan specification failed: {exc}"
            ) from exc

    @staticmethod
    def candidate_hints(candidate: Any) -> tuple[Any, ...]:
        from fpg_core.floor_plan_solver import RoomPlacementHint

        return tuple(
            RoomPlacementHint(
                room_id=point.room_id, x=point.x, y=point.y, position_reference="center"
            )
            for point in candidate.points
        )

    def post_process_floor_plan(
        self, specification: Any, floor_plan: Any, *, solver_config: Any, debug: bool
    ) -> Any:
        from copy import deepcopy

        from fpg_core.floor_plan_post_processing import (
            PostProcessingRequest,
            post_process_floor_plan,
        )

        return post_process_floor_plan(
            PostProcessingRequest(
                floor_plan=deepcopy(floor_plan),
                config=self._required("post_processing"),
                specification=specification,
                solver_config=solver_config,
            ),
            mode=self.execution_mode(debug=debug),
        )

    def generate_floor_plan_openings(self, floor_plan: Any, *, debug: bool) -> Any:
        from fpg_core.floor_plan_openings import OpeningGenerationRequest, generate_openings

        return generate_openings(
            OpeningGenerationRequest(floor_plan=floor_plan, config=self._required("openings")),
            mode=self.execution_mode(debug=debug),
        )

    def score_completed_floor_plan(
        self, floor_plan: Any, specification: Any, *, debug: bool
    ) -> Any:
        from fpg_core.floor_plan_scoring import FloorPlanScoringInput, score_floor_plan

        return score_floor_plan(
            FloorPlanScoringInput(
                floor_plan=floor_plan,
                specification=specification,
                config=self._required("floor_plan_scoring"),
            ),
            mode=self.execution_mode(debug=debug),
        )

    def _circulation_config(self, candidate: Any) -> Any:
        from fpg_core.domain import DestinationSelection

        config = self._required("candidate_circulation")
        available = {point.room_type for point in candidate.points}
        rules = tuple(
            rule
            for rule in config.route_rules
            if rule.source_room_type in available
            and (
                rule.destination_room_type in available
                or rule.destination_selection is DestinationSelection.ASSIGNED_RELATION
            )
        )
        if not rules:
            raise FpgCoreAdapterError("No circulation route rules match the candidate rooms")
        return replace(config, route_rules=rules)
