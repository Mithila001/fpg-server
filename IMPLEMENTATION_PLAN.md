# FPG App — 1.0.0 Beta 1 release consolidation

Temporary implementation instructions for the coding agent. Target repository: Mithila001/fpg-server, branch v0-1-0 (reviewed baseline d362a3a8eee0e50b30c184fb0f0ab0154ca5b1ea). Inspect the current checkout, branch, uncommitted changes and repository instructions before editing. Preserve unrelated changes. Implement the following as one focused release consolidation, not a new feature-development phase.

## 1. Project identity and release

- Present FPG App as a functional reference application showcasing the practical integration of FPG Core (currently 0.3.0) through backend services and an interactive residential planning workspace. It is usable for personal and educational exploration; commercial product development is not its primary purpose.
- Emphasize the engineering achievement positively. Avoid language such as demo-only, toy, unfinished product, simple wrapper, or claims of production-grade reliability.
- Target application release: 1.0.0-beta.1 (Git tag convention v1.0.0-beta.1; eventual GitHub release title FPG App 1.0.0 Beta 1, marked pre-release). Replace stale Alpha status and reconcile actual application version metadata, badges and documentation where relevant. Do not change Core's independent version or dependency merely to match the app version. Preserve existing v0.1.0 tag and v0-1-0 branch. Do not create tags, publish releases, merge branches, commit, push or pull without separate explicit permission for those actions.
- Intended use is personal, educational and non-commercial exploration. Verify actual license files and notices: app MIT and Core PolyForm Noncommercial were previously identified. Do not imply MIT itself prohibits commercial use; do not change licenses without owner approval. Explain applicable dependency licensing accurately and concisely.

## 2. Root README

Use the established Approachable Professional style: plain internationally understandable English, purpose before implementation, concise technical explanations, no development-history filler or internal agent notes. Inspect existing FPG README visual conventions and reuse suitable assets: centered full-width SVG banner where appropriate, light/dark compatibility, restrained Shields.io badges, useful screenshots with concise captions, GitHub-native Markdown. Avoid inventing screenshots or creating decorative clutter. Retain only accurate current visuals.

Suggested structure:
- Header, concise subtitle, release/Core/status badges and overview.
- Early runtime considerations note (see section 5).
- Selected current screenshots and capabilities.
- Compact end-to-end workflow and architecture: land/spatial preparation or direct dimensions, initial constraint solving, refinement/post-processing, opening generation, evaluation; React/Three.js client, FastAPI server, reusable FPG Core. Verify actual stages and technology.
- Getting started: local Docker deployment first, native development second or linked compactly; preserve accurate Windows and Ubuntu prerequisites, clone branch, setup/manage commands, default URL, local-only deployment and same-origin proxy behavior. Distinguish tested platforms from supported but unverified workflows.
- Compact configuration reference and links to technical documentation and performance guide.
- Scope and licensing: single-story residential conceptual planning, convex land parcels where applicable, not construction drawings or structural/services engineering. No claims of regulatory certification. Explain local saved plans and in-memory jobs where useful.

Suggested overview wording: "FPG App is a reference application developed to demonstrate the practical capabilities of FPG Core, a reusable computational package for automated residential floor-plan generation. It brings together spatial preparation, constraint-based generation, geometric refinement and architectural evaluation within an interactive browser workspace. Its primary focus is demonstrating how FPG Core can be integrated into a complete application, connecting computational algorithms with backend services and interactive architectural visualization."

Remove obsolete reset/migration narrative and future-tense descriptions of implemented features. Do not turn the README into a comprehensive operational manual.

## 3. Documentation and artifact audit

Inventory all tracked READMEs, documentation directories, Markdown files, diagrams, screenshots, banners and documentation-only assets. Trace active implementation, configuration, imports, entry points and UI before making claims. Classify each as retain, update, consolidate or remove. Delete obsolete migration instructions, superseded plans, redundant documents and unused documentation artifacts when verified; Git history is sufficient, no archive directory needed. Preserve useful independent technical references and assets used by application code or other documents. Fix all affected links.

- Client README: compact purpose, stack, local development commands, backend connectivity and essential conventions. No duplicated root Docker manual.
- Server README: compact purpose, Core integration, startup commands, configuration and links to useful API/architecture references.
- Review actual architecture, API and service documents (including ARCHITECTURE.md, API.md, SERVICES.md where present). Keep only useful current content, consolidate overlap or remove obsolete files.
- Verify land/road selection (do not assume exactly one main road), 2D/3D shared model and coordinate conventions, active dimension labels versus disabled detailed dimension overlay, saved plan persistence, traffic/route/ventilation visualization, generation jobs and SSE, retry and scoring policy, actual endpoint and request contracts, direct versus background execution, Docker versus standalone deployment ports, version and dependency references. Do not confuse traffic heatmap height with stacked route height. Check all claims against source rather than prior notes.
- Avoid modifying application behavior to match outdated documentation. Do not introduce new features or redesign UI.

## 4. Docker memory input fix

Verified defect: scripts/deployment.py valid_setting currently accepts bare memory numbers as bytes; scripts/setup.py ask_setting saves the input unchanged. A user typing 4 intending 4 GB can therefore configure 4 bytes.

- In interactive setup, label memory input clearly (GB by default), accept 4, 8, 2.5 as gigabyte quantities and normalize to explicit Docker-compatible values such as 4g, 8g, 2.5g (verify accepted syntax against existing Compose contract; use equivalent explicit unit representation if necessary). Accept existing explicit supported units, including 4g, 4GB, 512m, case-insensitive; normalize harmless spacing/aliases if needed. Preserve explicit unit semantics. Explain that Docker binary units correspond to GiB/MiB.
- Normalize before validation, display and persistence; reuse existing ask_setting retry loop. Invalid, zero, negative, malformed, nonfinite, overflowing or unusably small allocations must receive a clear actionable message with examples and retry rather than proceeding. Do not arbitrarily impose a new large minimum; distinguish Docker's minimum from recommended application resources.
- Handle existing bare values in .env safely: detect ambiguity, prompt to correct/confirm through modify flow rather than silently reuse a byte value or silently reinterpret a manually supplied configuration. For shell overrides, clearly identify invalid/ambiguous values and instruct the user to correct the override; do not silently override it. Ensure reuse, modify, restore and fresh setup behave consistently. Preserve shell precedence and existing unrelated dotenv entries.
- Keep .env.example FPG_MEMORY_LIMIT=4g, CPU=2, port=8080 and restart policy unless-stopped. Add concise comment explaining explicit units are required in raw .env/Compose and bare numbers are GB only in interactive setup.
- Update deployment.defaults() to safely skip blank/comment lines when reading the example (currently splits every nonempty line on '='). Keep the shared validation and normalization focused, no new dependencies or broad CLI refactor. Review write_settings and manage.py interactions so existing configurations remain compatible.
- Ensure the confirmation summary shows the effective normalized value. Explain that resource changes require container recreation through setup modify/apply, not simply manage restart. Do not change resource defaults.

## 5. Performance and computational configuration

Root README early note, immediately after overview or near the top before installation:
"Floor-plan generation is a CPU-intensive process. Generation time and search success may vary depending on problem complexity, available computational resources and the execution environment. Both Docker resource limits and server-side solver settings are configurable. See the Performance and Configuration Guide for recommended adjustments."

Create one concise root-level docs/PERFORMANCE.md, linked from the early note and bottom configuration section. Keep detailed tuning out of the main README. Include:
- CPU-intensive constraint search, refinement and evaluation; randomized search and input complexity can affect outcomes. More resources/time may help but do not guarantee feasibility. Do not blame Docker or Intel hardware without evidence.
- Observed reference environment: AMD Ryzen 5 5600G (6 cores/12 threads), Windows Docker/WSL2, backend allocation 2 CPUs and 4 GB RAM, moderately complex plans observed within approximately one minute in local runs. This is anecdotal reference performance, not a controlled benchmark or guaranteed timing. WSL2 saw 3 logical CPUs and about 3.8 GiB total in the observed environment; include only if useful. Friend's slower machine is not a verified benchmark; omit its unverified specifications.
- Explain Docker CPU quota, memory limits and Docker/WSL2 host resource availability. Include concise optional diagnostics (docker stats, docker inspect, docker info) for readers to run themselves, not for this implementation task.
- Existing server configuration fpg-server/app/config/server.toml already exposes tuning. Verify current configuration and runtime wiring. Document initial solver max_time_seconds (30.0), maximum_initial_solving_attempts (5), execution total_time_budget_seconds (150), generation_policy default_budget_seconds (150), maximum_budget_seconds (600), minimum_score (80), desired_score (90). Explain per-attempt search versus overall pipeline/job deadline; longer initial search may help slower hardware but consumes shared budget. Distinguish job concurrency and solver worker count; do not invent a worker setting.
- Suggested illustrative profiles, not validated benchmarks: default 30/150/150 seconds; extended 60/300/300; high effort 90/450/450 (initial solver/pipeline/default job budget). Keep attempts 5, maximum job budget 600, scores 80/90. Explain these budgets are shared and do not guarantee all attempts can run to their full limits or leave sufficient refinement time. Show partial TOML excerpts with exact existing section names and instruct readers to edit existing keys, not duplicate tables. Verify client/API budget behavior and any timeout constraints before claiming settings take effect.
- Applying changes: Docker resource changes through setup modify and recreate; server TOML packaged into backend image requires backend rebuild using actual manage.py menu or verified Compose commands; native server restart as appropriate. Explain active jobs may be lost on backend recreation. Verify exact menu labels.
- Keep computational defaults, constraints, scoring, algorithms, concurrency and generation behavior unchanged. No new tuning UI, environment variables or config mechanisms are needed.

## 6. Verification boundaries — mandatory

Use source inspection and lightweight static checks only: inspect diffs, syntax/AST parsing, configuration and documentation consistency, tracked asset references and relative links, and existing lightweight lint tools if already available and appropriate. A tiny isolated standard-library check of pure memory normalization/validation is acceptable only if it does not initialize Docker, start services or install anything. Do not run Docker initialization, Docker builds, Compose up/down/restarts, Docker runtime diagnostics, server/client startup, browser/Playwright, floor-plan generation, solver experiments, benchmarks, expensive evaluations, full integration suites or broad test runs. Do not install dependencies or external tools. Do not access or modify files outside the designated project directory. Do not claim runtime verification; leave manual deployment/generation validation to the owner. If a check cannot be performed within these limits, report it as not run rather than expanding scope.

## 7. Completion

Review all changes against the above requirements. Ensure no stale documentation links, accidental license changes, unrelated code changes or misleading performance claims. Report updated/removed/consolidated documents and assets, memory handling behavior, version metadata changes, checks actually performed, skipped runtime checks, remaining uncertainties and any decisions needing owner review. Once implementation and permitted verification are fully complete, delete this temporary root IMPLEMENTATION_PLAN.md as part of the final working-tree changes. Do not leave a replacement temporary plan or link to it in permanent documentation. If blocked or incomplete, retain the plan and report the blocker. Do not commit or push implementation changes unless the owner separately authorizes them.
