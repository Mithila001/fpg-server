# FPG App development instructions

The repository contains two independently runnable projects: `fpg-server/` and `fpg-client/`. Read the root README and the relevant component README before making changes.

- The client and server communicate exclusively over HTTP APIs and SSE. No cross-project implementation imports, direct database access, or shared runtime files.
- FPG Core remains an independent package. Keep reusable computational algorithms and domain types in Core; do not couple it to application infrastructure.
- The server's current API documentation and active contracts are authoritative. Update client adapters and tests against those contracts rather than maintaining legacy API compatibility. Keep documentation consistent with implemented behavior.
- Keep Python and Node dependencies, runtime configuration, and build/test commands local to their respective projects. Deployment may coordinate both without coupling their internals.
- The server uses Python 3.11 or newer. Keep deployment settings in environment variables and computational configuration separate from deployment settings. Prefer static inspection and focused verification. Run expensive parity, lifecycle, benchmark, or deployment evaluations only when explicitly authorized.
- The client uses React, TypeScript, Vite, Tailwind CSS and Three.js. Retain port 5173 and strictPort; investigate a conflict rather than terminating unrelated processes. Keep transport and API mapping separate from UI and geometry.
- Preserve the canonical unit convention: 10 project units per meter; 100 square project units per square meter.
- Architectural coordinates: Front = −Y, Back = +Y, Left = −X, Right = +X; default 2D places Front at screen bottom. Preserve these semantics in Three.js mapping and camera orientation. Never mirror or arbitrarily rotate domain geometry to fix visualization; project units remain 10 per metre. See `fpg-client/README.md` for details.
- Treat 2D and 3D as presentation modes of the same persistent architectural scene. Keep geometry and floor-aligned room annotations shared; see the workspace conventions in `fpg-client/README.md` before changing their lifecycle or camera behavior.
- Do not commit virtual environments, Node dependencies, caches, local configuration, generated runtime data or worktrees.

## Engineering approach

Trace the relevant flow and callers before changing code. Fix root causes using the smallest correct implementation. Prefer existing code, standard libraries and native platform features over speculative abstractions, duplication and unnecessary dependencies.

Preserve trust-boundary validation, data-loss prevention, security, accessibility and numerical correctness. Keep tests that protect current behavior; add a focused runnable check for nontrivial changes unless verification is explicitly restricted. Document deliberate shortcuts when their limitations or upgrade triggers are important.

## UI refinement

For frontend UI design, refinement, visual review, Three.js/canvas debugging, or interactive visualization testing, use `.agents/skills/fpg-ui-inspector/SKILL.md` if it exists. Follow its bounded inspection workflow and optional Impeccable guidance. If the skill is absent, continue normally.

Inspection and verification blockers do not halt independent implementation. Continue feasible work, distinguish implementation from verification, and report unresolved blockers without redundant retries.

## Task Persistence and Completion

Treat implementation plans as descriptions of required outcomes and constraints, not exhaustive lists of every technical action that may be necessary.

- Continue working until all requested requirements and acceptance criteria are satisfied.
- Independently investigate and resolve unexpected technical issues encountered during implementation.
- Necessary supporting changes, debugging, regression fixes and architectural adjustments within the authorized task scope are part of the implementation.
- Do not stop merely because an encountered problem or required implementation step was not explicitly described in the plan.
- When verification fails, investigate the cause, correct the implementation and repeat the relevant verification.
- Do not substitute a completion report or a list of remaining tasks for unfinished implementation.
- Do not declare a task complete while mandatory requirements remain unresolved.

Stop and request user input only when:

- A consequential product or architectural decision cannot reasonably be inferred.
- Required access, permissions or resources are genuinely unavailable.
- Continuing would violate an explicit project restriction.
- Requirements are fundamentally contradictory.
- Reasonable investigation establishes a genuine blocker that cannot be resolved within the authorized scope.

Distinguish genuine blockers from ordinary implementation difficulties.

Maintain a focused evaluate–correct–verify loop until the requested outcome is achieved. Keep verification proportional to the task and avoid unrelated improvements or unbounded experimentation.

If a genuine blocker prevents completion, explicitly report the task as incomplete, explain the blocker, summarize attempted resolutions and identify what is required to continue.
