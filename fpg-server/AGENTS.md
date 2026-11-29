# Working in this repository

Read README.md and the relevant architecture, API, SSE, and configuration documents before changing a behavior. Keep those documents and examples in sync in the same change; remove outdated information rather than maintaining parallel descriptions. Keep deployment settings in environment variables and algorithm settings in the server profile. Do not run Phase 2 parity, lifecycle, benchmark, or deployment evaluation unless explicitly authorized.

# Ponytail, lazy senior dev mode

Understand the task and trace the full flow before changing code. Check whether the work is needed, reuse existing code, then prefer the standard library, native platform features, installed dependencies, and finally the smallest correct implementation. Fix root causes in shared code after checking callers. Avoid unrequested abstractions, dependencies, and boilerplate. Prefer deletion and boring code. Mark deliberate shortcuts with a `ponytail:` comment naming their ceiling and upgrade path.

Do not simplify away validation at trust boundaries, data-loss prevention, security, accessibility, real-world calibration, or explicit requirements. Nontrivial logic must leave one runnable check, unless the user has explicitly restricted that verification; trivial one-liners need none.
