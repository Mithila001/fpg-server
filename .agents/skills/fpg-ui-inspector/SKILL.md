---
name: fpg-ui-inspector
description: Inspect the running FPG React frontend visually using bounded Playwright screenshots and compact element measurements, Three.js diagnostics and bounded frontend interactions. Use for FPG UI layout, styling, alignment and visual verification when rendered evidence is needed; not for general browser automation or backend testing.
---

# FPG UI inspection

Run from the repository root. Find routes in `fpg-client/src/App.tsx` and follow imported route definitions if needed. Read `fpg-client/vite.config.ts` for the development port. Use the already running frontend; never start or restart it.

Use the bundled script:

```sh
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs screenshot /
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs elements /
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs inspect / "aside"
```

- Prefer source inspection for implementation details. Capture only the relevant route, normally once before and once after a visual change. Open the returned PNG with the agent's image-viewing tool; do not infer visuals from its path.
- Use `elements` only if a screenshot is insufficient; use `inspect` for a specific CSS selector. Avoid full HTML dumps, unrelated routes and arbitrary scripts; use targeted browser evaluation when needed. Do not trigger backend mutations or destructive actions without authorization. Use the bounded actions mode only when interaction is necessary.
- Use the installed Google Chrome in a fresh headless browser at 1440x900. It cannot see the user's existing browser state. Use a supplied local saved-plan fixture for saved-result inspection. Use the bundled inspector exclusively for browser inspection unless the user explicitly authorizes another tool. Do not substitute a port probe or MCP browser result for inspector evidence.
- If Playwright is missing, ask the user to install it in `fpg-client` (for local-only use: `npm install --no-save --package-lock=false playwright`). Do not install automatically or change dependency manifests. Use the installed Google Chrome (`channel: 'chrome'`); no Playwright browser download is needed. If Chrome cannot launch, report the blocker and stop visual inspection. If the server or image viewer is unavailable, report the blocker and stop visual inspection.
- Do not commit screenshots or temporary files. Keep output concise and distinguish observed visuals from source-based conclusions.

## Canvas diagnostics and interaction

Use only when needed; prefer screenshots and source inspection for ordinary styling.

```sh
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs scene /workspace
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs scene /workspace land
```

Groups: land, envelope, floor2d, floor3d, grid. Scene diagnostics require Vite development mode; bounds are world-space geometry bounds, not screen bounds. Renderer counters describe the last render, not FPS.

For interaction, read [actions reference](references/actions.md). On Windows use an action JSON file with the @path argument to avoid shell quoting failures.

## Completion and blockers

Inspection is a verification aid, not an implementation gate. Continue all independent implementation and focused checks if a browser, fixture, build or other verification prerequisite fails. Stop only the affected operation. Distinguish implemented, verified and blocked work; never claim an unperformed check passed. Retry only after a meaningful change or a plausible new remedy. Do not compensate with redundant tests.

## Optional design guidance

For UI design, refinement, redesign, or visual evaluation, if `.agents/skills/impeccable/SKILL.md` exists, read and apply its relevant instructions. Load only resources needed for the current task. Preserve the inspection limits above and the user's requested scope. If Impeccable is unavailable, continue normally without installing it. Skip it for purely technical inspection or capability smoke tests.

## Saved-result fixtures

For any generated-floor-plan visual task, first run `node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs fixtures` to list existing local fixture names and routes. Use an available relevant fixture (prefer standard-house if present), not the empty default workspace. The user's IndexedDB is not shared with the inspector. Ask the user to export a saved plan from the navbar dialog only if no suitable local fixture exists. Place the exported JSON unchanged in `fpg-client/dev/fixtures/floor-plans/standard-house.json` (or another simple filename). Use the existing running Vite server:

```sh
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs screenshot "/workspace?fixture=standard-house"
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs scene "/workspace?fixture=standard-house"
```

Use the actual discovered fixture name in these examples. Wait for the Floor plan ready panel before evaluating result geometry; use bounded interaction tools if needed. Do not generate a new plan or access the user's browser profile. Fixture JSON is local and must not be committed.
