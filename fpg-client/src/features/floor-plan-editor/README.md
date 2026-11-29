# Floor-plan workspace

This feature owns the shared Konva workspace used across the floor-plan workflow.

## Public components

- `FloorPlanEditor`: backward-compatible land/road editor.
- `FloorPlanWorkspace`: phase-based workspace for editing, buildable-space review, generation progress, final-plan viewing, and no-result display.

## Design

- `FloorPlanCanvas` owns viewport behavior only: resize, pan, zoom, fit, grid, blur, and HTML overlays.
- `scenes/` compose the visible content for each workflow phase.
- `layers/` render one type of geometry and do not call APIs.
- `controller/` and `engine/` continue to own land-editing state, commands, rules, and validation.
- API and SSE code must prepare application-level data and pass it into `FloorPlanWorkspace`.

Adding a visual feature normally means adding a layer and composing it into the relevant scene. It should not require changing viewport or editor-engine code.

## Continuous canvas

Land and Plan tabs select sidebar content without swapping the canvas. When generation starts, the viewport animates to the usable rectangle (1.6 seconds) and rotates the view so the solver axes align horizontally and vertically, with the solver front at the bottom. Surrounding site context fades while real hint and solver previews are rendered. The search grid is a display-only metric grid, not the Core candidate grid. Static hint dots begin staggered ring pulses after one second. The canvas ruler toggles dimension annotations; the final-plan layers control shows or hides land context.

The solver uses local coordinates. For display only, the requested generation envelope is centered in the returned usable rectangle and aligned to its width assignment. The transform preserves distances, room identities and handedness. The final plan and optional land context share the same aligned display frame; the front indicator follows the rotation during the transition. This is illustrative site placement, not a validated placement or guarantee that the entrance faces the road (especially with perpendicular width alignment). The original API data and generation/scoring behavior are unchanged.
