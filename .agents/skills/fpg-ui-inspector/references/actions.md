# Bounded interaction

Run `inspect.mjs actions /workspace '<JSON array>'` from the repository root using shell-appropriate JSON quoting. Each run uses a fresh browser; up to eight actions share that session. After initial page load only same-origin frontend GET/HEAD requests outside /api/ are allowed; this is a frontend-only test, not a generation or persistence test. Existing connections and browser storage are not a security sandbox.

Actions:
- {"op":"click","selector":"button[aria-label='Zoom in']"} — non-destructive buttons in workspace controls, panels, dialogs or navigation.
- {"op":"fill","selector":"input[name='area']","value":"100"} — workspace panel text/number/range inputs; no submission.
- {"op":"drag","from":[400,300],"to":[450,350]} — viewport pixel coordinates, both inside canvas.
- {"op":"scroll","selector":"aside","dy":400} — scroll element.
- {"op":"scene","group":"land"} — group optional.
- {"op":"screenshot"} — returns PNG path; open it with image viewer.

Example JSON: [{"op":"click","selector":"button[aria-label='Zoom in']"},{"op":"scene"},{"op":"screenshot"}]

Use unique selectors from source or compact elements output. Do not submit backend mutations, trigger generation, or delete data without authorization. If required data is unavailable, report the limitation. Keep sequences short and request only necessary outputs.

Additional actions: {"op":"select","selector":"select#land-vertex","value":"0"}, {"op":"check","selector":"input[type=checkbox]","checked":true}.

## Saved-plan fixture

Pass an explicit local JSON file as the fourth argument after the action array. It must contain one SavedPlan record (id, name, savedAt, schemaVersion: 1, result), using the application's actual GenerationResult contract. The script seeds only the isolated browser's IndexedDB and opens it through the real saved-plan dialog. Do not fabricate a result or read the user's browser profile. Reuse an existing authorized fixture or ask for one if unavailable; keep implementing independent work.

Example (shell-appropriate quoting):

```sh
node .agents/skills/fpg-ui-inspector/scripts/inspect.mjs actions /workspace '[{"op":"openSaved"},{"op":"screenshot"},{"op":"click","selector":"button[aria-label=\"Switch to 3D view\"]"},{"op":"screenshot"}]' ./local-plan.json
```

The fixture is not printed or committed. The application validates compatibility when opening it. Browser state is discarded at exit.
