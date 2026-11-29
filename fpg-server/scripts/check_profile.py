"""Focused checks for profile edits and Core installation validation."""

import copy
import json
from unittest.mock import patch

from app.config.codec import CoreConfigurationError
from app.config.profile import CORE_REVISION, PROFILE_PATH, effective_flow, load_profile, validate_profile


class CoreDistribution:
    version = "0.2.0"

    def __init__(self, metadata):
        self.metadata = metadata

    def read_text(self, name):
        return json.dumps(self.metadata)


def main():
    profile = json.loads(PROFILE_PATH.read_text(encoding="utf-8"))
    edited = copy.deepcopy(profile)
    edited["generation_runtime"]["trial_count"] += 1
    edited["flow_configuration"]["candidate_search"]["max_grid_node_count"] += 1
    validate_profile(edited)
    effective = effective_flow(profile["flow_configuration"], {
        "rooms": [{"room_type": "bedroom", "requested_size": "medium"}]
    })
    assert "bedroom" in effective["preprocessing"]["size_normalization_exclusions"]
    assert effective["floor_plan_solver"]["initial"]["seed"]["source"] == "candidate_hints"
    assert effective["floor_plan_solver"]["refinement_a"]["seed"]["source"] == "existing_floor_plan"
    scoring = effective["floor_plan_scoring"]
    traffic = next(rule for rule in scoring["evaluators"] if rule["key"] == "floor_traffic_quality")
    assert traffic["enabled"] and next(group for group in scoring["groups"] if group["key"] == traffic["group_key"])["enabled"]
    for metadata, valid in (
        ({"dir_info": {"editable": True}}, True),
        ({"vcs_info": {"commit_id": CORE_REVISION}}, True),
        ({"vcs_info": {"commit_id": "wrong"}}, False),
        ({}, False),
    ):
        with patch("app.config.profile.distribution", return_value=CoreDistribution(metadata)):
            try:
                load_profile()
            except CoreConfigurationError:
                assert not valid
            else:
                assert valid
    print("Profile edits and Core installation validation: OK")


if __name__ == "__main__":
    main()
