---
name: fpg-ui-inspector
description: Inspect the running FPG React frontend visually using bounded Playwright screenshots and compact element measurements. Use for FPG UI layout, styling, alignment and visual verification when rendered evidence is needed; not for general browser automation or backend testing.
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
- Use `elements` only if a screenshot is insufficient; use `inspect` for a specific CSS selector. Never dump HTML, run arbitrary browser scripts, click, submit, or explore unrelated routes.
- Use the installed Google Chrome in a fresh headless browser at 1440x900. It cannot see the user's existing browser state. Report inaccessible interactive states rather than trying to recreate them.
- If Playwright is missing, ask the user to install it in `fpg-client` (for local-only use: `npm install --no-save --package-lock=false playwright`). Do not install automatically or change dependency manifests. Use the installed Google Chrome (`channel: 'chrome'`); no Playwright browser download is needed. If Chrome cannot launch, report the blocker and stop visual inspection. If the server or image viewer is unavailable, report the blocker and stop visual inspection.
- Do not commit screenshots or temporary files. Keep output concise and distinguish observed visuals from source-based conclusions.

## Optional design guidance

For UI design, refinement, redesign, or visual evaluation, if `.agents/skills/impeccable/SKILL.md` exists, read and apply its relevant instructions. Load only resources needed for the current task. Preserve the inspection limits above and the user's requested scope. If Impeccable is unavailable, continue normally without installing it. Skip it for purely technical inspection or capability smoke tests.
