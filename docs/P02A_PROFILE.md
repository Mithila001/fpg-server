# P02A research profile import

`app/data/p02a_profile.json` contains the schema 9 `research-default` run
snapshot, the associated buildable-space section, and the run's generation
settings. The server validates and loads this profile at startup and freezes a
copy for every submitted job.

The intended Core revision is `11b4616d46ebd36a6ca68c941393636f5babf907`
(version 0.2.0). The export recorded checkout `189206213b8611ec999bd73230c0230305a819d7`,
but did not record the revision used for the run. The source run snapshot's
canonical SHA-256 is `d382052a58aca2912a2e156c1e54b07bdee71f3a07ebf581f7a08e4902add00d`;
the associated configuration data's canonical SHA-256 is
`62599d94acda7b5c840c261c16a5c5fdf619dc1db0f9656ce034ede76db3e8bf`.
These are source hashes, not hashes of an effective server job profile.

Re-import with `python -m scripts.import_p02a_profile path/to/export.json`.
The importer verifies both source hashes and validates the Core configuration
and runtime before writing. It excludes experiment settings and `should_save`.
The profile has base setbacks of 30 front, 20 back, and 15 on each side, with
10 additional front units for a main road; 10 units equal one meter. These are
research values.
