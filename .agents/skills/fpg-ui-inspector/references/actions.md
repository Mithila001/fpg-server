# Bounded interaction

Run `inspect.mjs actions /workspace '<JSON array>'` from the repository root using shell-appropriate JSON quoting. Each run uses a fresh browser; up to eight actions share that session. After initial page load all subsequent HTTP requests are blocked; this is a frontend-only test, not a generation or persistence test. Existing connections and browser storage are not a security sandbox.

Actions:
- {"op":"click","selector":"button[aria-label='Zoom in']"} — only workspace/canvas toolbar buttons.
- {"op":"fill","selector":"input[name='area']","value":"100"} — workspace panel text/number/range inputs; no submission.
- {"op":"drag","from":[400,300],"to":[450,350]} — viewport pixel coordinates, both inside canvas.
- {"op":"scroll","selector":"aside","dy":400} — scroll element.
- {"op":"scene","group":"land"} — group optional.
- {"op":"screenshot"} — returns PNG path; open it with image viewer.

Example JSON: [{"op":"click","selector":"button[aria-label='Zoom in']"},{"op":"scene"},{"op":"screenshot"}]

Use unique selectors from source or compact elements output. Do not use arbitrary clicks, submit forms, trigger generation, or bypass blocked requests. If required data is unavailable, report the limitation. Keep sequences short and request only necessary outputs.
