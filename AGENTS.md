# FPG App development instructions

The repository contains two independently runnable projects: `fpg-server/` and `fpg-client/`. Read the root README and the relevant component README before making changes.

- The client and server communicate exclusively over HTTP APIs and SSE. No cross-project implementation imports, direct database access, or shared runtime files.
- FPG Core remains an independent package. Keep reusable computational algorithms and domain types in Core; do not couple it to application infrastructure.
- The server's API and SSE documentation and active contracts are authoritative. Update client adapters and tests against those contracts rather than maintaining legacy API compatibility. Keep documentation consistent with implemented behavior.
- Keep Python and Node dependencies, runtime configuration, and build/test commands local to their respective projects. Deployment may coordinate both without coupling their internals.
- The server uses Python 3.11 or newer. Keep deployment settings in environment variables and algorithm settings in the server profile. Do not run the full Phase 2 server parity, lifecycle, benchmark, or deployment evaluation unless explicitly authorized.
- The client uses React, TypeScript, Vite and Konva. Retain port 5173 and strictPort; investigate a conflict rather than terminating unrelated processes. Keep transport and API mapping separate from UI and geometry.
- Preserve the canonical unit convention: 10 project units per meter; 100 square project units per square meter.
- Do not commit virtual environments, Node dependencies, caches, local configuration, generated runtime data or worktrees.

## Engineering approach

Understand the task and trace the full flow before changing code. Prefer reuse, standard libraries, native platform features and the smallest correct implementation. Fix root causes after checking callers. Prefer deletion over speculative abstractions, duplicated behavior, unnecessary dependencies and obsolete compatibility paths. Keep the implementation explicit and maintainable.

Preserve trust-boundary validation, data-loss prevention, security, accessibility and numerical correctness. Keep tests that protect current behavior; add a focused runnable check for nontrivial changes unless verification is explicitly restricted. Mark deliberate shortcuts with a `ponytail:` comment explaining the ceiling and upgrade trigger.
