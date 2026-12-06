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

## Visual-review learnings (2026-12-06)
- Headless chromium has NO emoji font (8 system fonts, 0 emoji) — emoji render monochrome
  (0 saturated px). Emoji presence must be verified via DOM textContent, not pixels.
- Focus screenshots: call `focus()` only AFTER first render (harness `window.__ready`);
  focusing before render lands the ring on BODY (coder's 10–13 were defective; re-shot).
- Base fixture has no needs/stalled conversations; inject via route interception of
  `**/test/fixtures/project-conversations.json` (see .agents/visual-review.md capture gaps).
- Serve repo root on a port (e.g. `python3 -m http.server 8077`) for the harness.

## Pipeline state
`.agents/pipeline.md` is the ledger. Coder done (incl. VB-1/VB-2 fix-pass 353c8d8);
QA 99→101 tests green; security clean (RA-S1 fixed, vitest 5.1.2); visual-review PASS
post-fix; devops done (CI + vendored validator, .agents/ops.md); documentation done
2026-12-06 (docs/user-guide.md, install.md, runbook.md, limitations.md + docs/images/,
README screenshot + docs map, commits df2e0e6/e59d121). Next: hindsight, reporter.
