# AGENTS.md — openhands-dashboard (agent-status)

## What this repo is
Agent Canvas App `agent-status`: single self-contained ESM (`extension.js` at repo root),
no build step, no runtime deps. Manifest `canvas-extension.json` (schema 1, host API "1").
Dev deps only: vitest + jsdom (`npm test`).

## Testing / verification commands
- `npm test` — 85 vitest tests across 6 suites (skeleton, classifier, lifecycle, normalizers, fetch, ui).
- Static validator: `node /opt/agent-canvas/node_modules/@openhands/extensions/skills/canvas-extension-api/scripts/validate-extension.mjs .`
- UI harness: `test/harness.html` served from workspace root; states via `?state=<name>`
  (loading, ready-projects-expanded, ready-fallback, empty, error-panel, stale, truncated,
  per-card-error, refresh-in-flight, focus-*, phone-390, tinted-rows). Readiness flag
  `window.__ready`, teardown `window.__unregister`, controls `window.__harness.failNext()/recover()`.

## Screenshot capture (for visual-reviewer)
- Bundled Playwright browsers are NOT installed and `npx playwright install chrome` hangs.
  Use `playwright-core` (installed) with `executablePath: "/usr/bin/chromium"`,
  args `--no-sandbox --disable-dev-shm-usage`. The `playwright_browser_navigate` MCP tool
  is unusable (chrome not at /opt/google/chrome/chrome).
- Screenshots live in `.agents/screenshots/` (15 PNGs, 01–15).

## Gotchas
- `write_artifact` only accepts paths inside the conversation workspace.
- Commit messages with `Closes #NN` auto-close issues on push to main.
- Project board "agent-status delivery" is project number 8 (id PVT_kwHOABMxus4Bu3Uz);
  `gh project item-list 1` is a DIFFERENT project. Status option IDs: Todo f75ad846,
  In Progress 47fc9ee4, Done 98236657.
- `test/harness.html` tinted-rows block must wait for first render (poll for `.as-card`)
  before mutating rows; rows are `div`s inside `.as-card-body`, not table rows.

## Pipeline state
`.agents/pipeline.md` is the ledger. Coder stage done 2026-12-06 (all WL-01…WL-17,
issues #5–#29 + epics #1–#4 closed, board synced). Next stages: qa, visual-review,
security, devops, documentation, hindsight, reporter.