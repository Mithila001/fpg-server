"""Import the verified P02A research configuration export.

Run from the repository root: python -m scripts.import_p02a_profile EXPORT.json
"""

import json
import sys
import tempfile
from pathlib import Path

from app.config.codec import CoreConfigCodec, CoreConfigurationError
from app.config.profile import (
    CORE_REVISION, PROFILE_PATH, SOURCE_RECORD_HASH, SOURCE_SNAPSHOT_HASH, validate_profile,
)


def main(source: Path) -> None:
    export = json.loads(source.read_text(encoding="utf-8"))
    system = export["system_configuration"]
    record = system["associated_system_configuration_record_current"]
    full = record["configuration_data"]
    snapshot = system["run_flow_configuration_snapshot"]
    if CoreConfigCodec.hash_payload(snapshot) != SOURCE_SNAPSHOT_HASH:
        raise CoreConfigurationError("Source run snapshot hash does not match")
    if CoreConfigCodec.hash_payload(full) != SOURCE_RECORD_HASH:
        raise CoreConfigurationError("Source associated configuration hash does not match")
    if any(full.get(key) != value for key, value in snapshot.items()):
        raise CoreConfigurationError("Source run snapshot differs from its associated configuration")

    runtime = dict(export["final_run"]["generation_runtime_settings"])
    runtime.pop("should_save", None)
    profile = {
        "provenance": {
            "configuration_id": record["id"],
            "profile": record["name"],
            "schema_version": str(record["schema_version"]),
            "core_version": record["fpg_core_version"],
            "core_revision": CORE_REVISION,
            "reference_run": f"P02A #{export['final_run']['id']}",
            "reference_checkout": export["version_information"]["current_git_commit"],
            "source_run_snapshot_sha256": SOURCE_SNAPSHOT_HASH,
            "source_associated_record_sha256": SOURCE_RECORD_HASH,
        },
        "flow_configuration": snapshot,
        "buildable_space": full["buildable_space"],
        "generation_runtime": runtime,
    }
    validate_profile(profile)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=PROFILE_PATH.parent, delete=False
        ) as output:
            temporary = Path(output.name)
            output.write(json.dumps(profile, indent=2, ensure_ascii=False) + "\n")
        temporary.replace(PROFILE_PATH)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    print(f"Imported verified P02A configuration to {PROFILE_PATH}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python -m scripts.import_p02a_profile EXPORT.json")
    main(Path(sys.argv[1]))
