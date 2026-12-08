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
- Host-double route `match` predicates get `request.path` WITHOUT the query string; match query-bearing paths via `request.pathname` (e.g. `endsWith("/events/search")` on `path` silently never matches).
- `routes.json(path, body)` treats a function body as `respond(record)` — do NOT invoke it at setup or the body freezes.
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

## Workflow-template gotchas (round 8, #39)
- The workflow editor has two action sets: setup (Done) vs edit (Reset to default / Delete workflow). Which one renders depends on `wfSavedThisMount` (blob found in storage at first read) vs a draft built in this mount — persisting a from-scratch draft on first Add stage does NOT make it "saved". Keep this distinction when touching renderWorkflow.
- Template drafts carry `tpl*` stage ids; that prefix is the "unconfirmed" marker. Confirm paths (Use default / Done) re-id via newStageId(); close-without-confirm deletes the draft.

## Pipeline state
Round 7 (v0.7.0, #38 PR-review waiting flag): bounded event scan of stopped
conversations (GET /events/search), additive global chip + card badge + row
marker; suite 227 green (10 files); screenshots 33–35; issue #38 closed,
board Done.
`.agents/pipeline.md` is the ledger. Initial delivery complete (coder/QA/security/
visual/devops/documentation/hindsight/reporter). Post-delivery feedback round v0.2.0:
coder (#32 last-activity + #33 repo badge & agent progress bar, 101→119 tests),
QA 120 green, security PASS, visual PASS (RA-7R..RA-9R), docs updated for the three
new card elements (RA-Q18 closed). Suite is now 120 tests; version 0.2.0.

## Post-delivery round 5 (2026-12-07, #36 workflow auto-kickoff, v0.5.0)

- Suite is now 188 tests / 9 files (added test/workflow.test.js, 23 tests). Version 0.5.0.
- QA pass 2026-12-07 (commit 55bc106): 6 gap tests → 196 committed, green.
  RA-S12 (auto-recover does not exclude coordinators by role) — the failing
  gap test is held UNCOMMITTED in test/resume.test.js (annotated
  KNOWN-FAILING) pending the user's product decision; do not commit or
  resolve it either way until that answer lands. See .agents/qa.md §5.
- Workflow storage key: `agent-status::v1::<backendId>::workflow::<projectId>`, blob
  `{stages:[{id,title,prompt}], current, autoKickoff, currentConversationId}`.
- Kickoff endpoint: `POST /api/conversations` (minimal StartConversationRequest:
  workspace + agent_profile_id + initial_message{run:true}). Membership NOT settable
  at creation — new conversations land in Unassigned; documented as a limitation.
- Bug class to remember: lazy-cached state (`workflows` Map) must not gate sweeps that
  run before any render has populated the cache — `workflowSweep` originally returned
  early on `workflows.size === 0`, so auto-kickoff never fired on first mount.
- Harness states added: `workflow-editor`, `workflow-active` (seed localStorage before
  mount; POST /api/conversations + /api/agent-profiles routes added to the harness).
- Screenshots 25-workflow-editor.png / 26-workflow-active.png.
- ProjectV2 board: `gh project item-list 8` defaults to 30 items — pass `--limit 100`
  to see all; Status field id PVTSSF_lAHOABMxus4Bu3Uzzhs5xNU, Done option 98236657.
