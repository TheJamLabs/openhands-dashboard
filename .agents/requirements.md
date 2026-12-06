# Requirements & Delivery Plan — agent-status (Agent Canvas App)

Stage: product-manager (kickoff-project pipeline). Date: 2026-12-06.
Inputs: `.agents/research.md`, `.agents/architecture.md` (as amended per
review B1/B2 + RA7), `.agents/review.md` (verdict PROCEED; §4 carry-forward
items 1–10 folded in below), `.agents/research-fixtures/`,
canvas-extension-api skill.
Hindsight: bank `coding-agent::openhands-dashboard` confirmed not to exist
(search_pages → bank-not-found); per pipeline, first retain happens at the
hindsight stage. No prior requirements decisions to reconcile.

This document is the coder's contract. The work list (§6) is **exhaustive**:
a partial pass is a failed pass. Items are ordered by dependency.

---

## 1. Product summary

`agent-status` is a read-only Agent Canvas App (Canvas Extension, manifest
schema 1, host API 1): a sidebar page showing which agents need attention.
Global summary bar with six bucket counts (Needs you · Stalled · Working ·
Idle · Resolved · Other) plus per-project expandable cards with agent tables
(title deep-link, state badge, raw execution status, time since last
activity; needs-you/stalled rows tinted). All data via
`host.agentServer.request` root-relative GETs; polling only; single
self-contained `extension.js` ESM; no external runtime deps; no build step.

Target: the user's self-hosted Agent Canvas on their tailnet
(`http://office-pc-linux.tail2825d2.ts.net:4180`). **The user performs the
final install/enable themselves**; the repo README carries the walkthrough and
the QA stage performs the equivalent lifecycle locally on this environment's
1.64.1 stack.

### Locked product decisions (user-approved 2026-12-06 — not re-openable)

| # | Decision |
|---|---|
| L1 | Stalled is its own bucket (stuck/error → Stalled), diverging from server attention (both → needs_you). README explains the count difference vs Canvas's own grouping. |
| L2 | Fallback-mode cap: ≤10 pages fetched, ≤1,000 **unique** conversations (UPDATED_AT_DESC), with truncation notice stating the unique count. |
| L3 | Coordinator conversations included in project cards, flagged, and counted — exactly once (RA7 normalization rule, architecture §6.1). |
| L4 | Project goal line = `description` when non-empty, else the line is omitted (no goal field exists). |
| L5 | Polling: 15 s default; selectable 5 s / 15 s / 60 s / off; pause while tab hidden; manual Refresh always available. |

## 2. Deliverable requirements (with acceptance criteria)

Requirement IDs (R-xx) trace to the user's build-brief acceptance criteria
(§6 of the brief) and to the reviewer's §4 carry-forward list.

### R-01 — Package & manifest conformance

The repo root is the app package: `canvas-extension.json` (schema_version 1,
name `agent-status`, entrypoint `extension.js`, icon `icon.svg`, one page
contribution `{id:"status", path:"/status", nav_label:"Agent status"}`),
`extension.js`, `icon.svg`, `README.md`, plus dev-only `package.json` /
`vitest.config.js` / `test/`.

**Acceptance:**
- `node /opt/agent-canvas/node_modules/@openhands/extensions/skills/canvas-extension-api/scripts/validate-extension.mjs <repo>` passes with zero errors.
- Manifest matches architecture §3 exactly (kebab-case ids, entrypoint inside package root, no `backend` key).
- `extension.js` is a single self-contained browser ESM: no imports, no external deps, no dynamic import(), no bare specifiers.
- `package.json` dependencies are dev-only (vitest, jsdom); nothing in `extension.js` references them (RA8: README states `npm install` is a contributor/QA step only; install-from-GitHub does not require it).

### R-02 — Canonical classifier (both modes, identical)

One pure `classify(row)` over raw `execution_status` + `{resolved, turn, ask}`,
per architecture §5.1 rules 1–11, applied in BOTH data modes. Server
`attention` is never used to compute buckets. Defensive `starting`/`init` →
Working before the catch-all; unknown/missing → Other.

**Acceptance:**
- Exhaustive unit test covers every `ConversationExecutionStatus` enum value, `starting`, `init`, unknown strings, null/undefined fields, and all resolved×turn combinations.
- `stuck` and `error` → Stalled (L1); `waiting_for_confirmation` and `paused` → Needs you; `deleting` → Other; `finished`+asking+unresolved → Needs you; `finished`+resolved → Resolved; remaining `finished` and `idle` → Idle.
- Rule order: resolved wins over asking (rule 8 before 7) — tested.
- Display order and labels exactly: Needs you · Stalled · Working · Idle · Resolved · Other.

### R-03 — Data layer: mode detection

Per refresh cycle: `GET /api/projects` → 200 = projects mode; 404 (projects
canonical signal) = fallback mode; other errors = error state. Mode re-probed
every cycle (RA3, accepted). Flag toggle picked up without remount.

**Acceptance:**
- 404-on-projects on first load → fallback mode renders, and is **NOT** an error state (RA4).
- First-load network failure (no prior snapshot) → page-level error panel with Retry (RA4).
- Any non-projects 404 (e.g. whole API absent) → error state, not fallback.
- Exact request shapes asserted in tests: root-relative paths, GET only, no origin construction.

### R-04 — Data layer: projects mode

`GET /api/projects/{id}/conversations` per project, parallel
`Promise.allSettled`. Row set per project = `[coordinator (flagged)] +
conversations[]`, each conversation **exactly once** (RA7 rule, architecture
§6.1 amended). Per-project failure degrades only that card.

**Acceptance:**
- Coordinator row flagged "Coordinator" in the card, counted in buckets (L3).
- Test: coordinator id present in both `coordinator` and `conversations[]` → counted exactly once (RA7 mandatory test).
- One project's request failing → that card shows an error row; other cards and the global bar still render.
- Goal line: `description` shown when non-empty, line omitted otherwise (L4).

### R-05 — Data layer: fallback mode (pagination, dedupe, tags)

`GET /api/conversations/search?limit=100&sort_order=UPDATED_AT_DESC`, follow
`next_page_id` until null/absent or cap. **Dedupe by conversation `id` across
pages with a `Set`** (B2 amendment — inclusive cursor). Cap: ≤10 pages, ≤1,000
unique conversations (L2). Group by `tags.project`; no-tag → "Unassigned"
pseudo-card. Field mapping: `resolved`←`tags.resolved`, `turn`←`tags.turn`,
**`ask`←`tags.ask`** (B1 amendment: non-empty string, length-capped ~200 chars
for display, empty→null). `broken_items` counted into Other (RA2).

**Acceptance:**
- Two-page fixture with one overlapping item → exact per-bucket counts, no double counting (B2 mandatory test).
- Truncation notice appears only on cap hit and states the **unique** count: "showing the N most recently updated conversations".
- A fallback Needs-you row (`turn=asking`, `tags.ask` set) **renders the question text** (B1 mandatory test; review §4.1).
- `ask` tag edge cases in `edge-cases.json`: missing, empty string, whitespace-only, >200 chars.
- `broken_items` non-empty → counted into Other; tooltip/notice wording says these are unparseable conversations, not "other activity" (RA2).
- Fallback mode: project cards titled by id (truncated, monospace); coordinators not flagged — both documented in the README mode-differences table (RA1).

### R-06 — UI: summary bar, project cards, agent tables

Per architecture §8: header (title, refresh button, poll select), global
summary bar (six chips, Needs you + Stalled emphasized), truncation notice,
flag-off hint (display-only text naming Settings → Experimental features →
Projects; app never PATCHes), project cards with per-card counts and expand/
collapse, member rows (title as `<a href="/conversations/{id}">`, bucket
chip, ask text on Needs-you rows, relative updated time), footer
(lastUpdated + mode indicator). Needs-you/stalled rows tinted.

**Acceptance:**
- textContent only for all data strings (no innerHTML with data).
- Deep links are real anchors to `/conversations/{id}` (same-origin, no origin construction).
- Raw execution status visible on each row alongside the bucket badge.
- Empty states: "No projects yet" (projects mode, zero projects); "No conversations found" (fallback, zero).
- Loading state: skeleton chips/cards on first paint; no flash of empty counts.

### R-07 — UI: refresh control, polling, settings persistence

Self-rescheduling `setTimeout` loop; single-flight; manual Refresh (disabled
while a refresh runs); poll select 5/15/60/off persisted to localStorage
under `agent-status::v1::{backend.id}`; default 15 s (L5); `document.hidden`
pause with immediate refresh on visible; "Updated HH:MM:SS · every Ns"
header.

**Acceptance:**
- Interval choice survives remount (read from namespaced localStorage key).
- `off` stops the loop but manual Refresh still works.
- Hidden tab → no scheduled ticks; visible → immediate refresh.
- Two refreshes never overlap (single pending timeout handle).

### R-08 — UI: error & stale states (RA4 — explicit)

Page-level error panel when a refresh fails and no prior good snapshot exists
(failed request kind + Retry button). Stale-on-error banner when a prior good
snapshot exists: keep old data, banner "last updated X ago — refresh failed".
Per-card degradation in projects mode (R-04).

**Acceptance:**
- First-load 404-on-projects → fallback, NOT an error.
- First-load network failure → error panel with Retry; Retry re-runs the probe.
- Refresh failure with existing snapshot → old data stays visible + banner; next successful refresh clears the banner.
- One project failing → only that card errors; page-level states unaffected.

### R-09 — Lifecycle & security hygiene

Per-mount generation counter + disposer chain (disposed flag → gen++ → clear
timeout → remove visibilitychange listener → remove `<style>` node →
`container.replaceChildren()`); zero module-level mutable state;
`activate` throws on `host.apiVersion !== "1"` and returns the registerPage
unregister.

**Acceptance:**
- Disable → re-enable twice: zero duplicate DOM nodes, zero surviving timers, zero surviving listeners (brief criterion; lifecycle test).
- Response resolving after dispose → no DOM writes (generation guard tested).
- No WebSockets, Workers, iframes, dynamic import, eval, or innerHTML-with-data.
- Validator passes (R-01).

### R-10 — Accessibility & phone usability

Per brief and architecture §8: phone layout (chips wrap, cards full-width,
tap targets ≥36px), full keyboard flow (expand/collapse are real
`<button aria-expanded>`, links real `<a href>`, focus-visible rings), no
live-region spam (summary bar is a labelled region, not `aria-live`).

**Acceptance:**
- All interactive elements reachable and operable by keyboard alone.
- Layout verified at phone width (~390px) and desktop width in the visual-review stage.
- aria-expanded toggles with card state; expanded state persisted per project id.

### R-11 — README (user-facing documentation)

Repo README carries: what the app shows; install/enable walkthrough for the
user's box (install from `github:TheJamLabs/openhands-dashboard`, no
`repo_path`, enable, reload, disable/remove); the §5.2 divergence explanation
(user-facing copy — why Needs you/Stalled counts differ from Canvas's own
grouping, L1); the mode-differences table (project names, coordinator flag —
**ask text is NOT a difference after B1 and must not appear in it**); the five
tag keys the app reads (`project`, `turn`, `resolved`, `ask` + unused
`resolvenote`/`prs`/`automationid`); `broken_items` wording (unparseable
conversations counted in Other, RA2); "tested against agent-server 1.64.1"
(RA5); `npm install` is contributor/QA only (RA8); read-only / no-mutations
statement; install/enable is performed by the user.

**Acceptance:** every bullet above present; a first-time user can install and
enable from the README alone; no step requires npm on the user's box.

### R-12 — Tests (unit + fixture-driven + host-double smoke)

Vitest + jsdom + behavior-oriented host double (architecture §10, D11).
`test/host-double.js`, fixtures copied from `.agents/research-fixtures/`
(redacted) + synthetic `edge-cases.json` (unknown statuses, empty arrays,
missing keys, two-page overlapping pagination, ask-tag cases, coordinator-in-
both-keys, broken_items).

**Acceptance:**
- `npm test` runs all three suites green in this environment (Node 24).
- Suites: `classifier.test.js` (R-02), `fetch.test.js` (R-03/R-04/R-05 incl. B1/B2/RA7 mandatory tests, malformed responses, exact request shapes), `lifecycle.test.js` (R-09 incl. apiVersion throw).
- Validator run recorded as a gate (necessary, not sufficient) before every report.
- No mocks of the app's own code; the host double replaces only `host`.

### R-13 — Install boundary & QA smoke (RA5, review §4.9)

The user performs the final install/enable on their tailnet box. The QA stage
installs the package locally on this environment's Agent Canvas stack
(1.64.1) and records the manual lifecycle: install → enable → routes →
reload → disable → re-enable, per the skill's acceptance-checklist.md.

**Acceptance:** QA notes record the manual lifecycle result; screenshots at
desktop + phone widths in loading/ready/empty/error states (visual-review
stage); README instructions match the procedure actually exercised.

## 3. User stories

| ID | Story | Acceptance (condensed; full criteria in R-xx) | Work items |
|---|---|---|---|
| US-1 | As the user, I see at a glance how many agents need me, are stalled, working, idle, resolved, or other — globally and per project — so I know where to look. | Global bar + per-card counts from one classifier; both modes agree. | WL-10, WL-11, WL-12, WL-13 |
| US-2 | As the user, when an agent has stopped on a question I see the question text on the row and can jump to the conversation. | Ask text on Needs-you rows in BOTH modes (B1); title deep-links to `/conversations/{id}`. | WL-10, WL-13, WL-14 |
| US-3 | As the user, I trust the numbers: conversations are never double-counted across pagination pages or coordinator/member lists. | Dedupe by id (B2); coordinator counted once (RA7); tests prove exact counts. | WL-10, WL-12 |
| US-4 | As the user, the board stays current without me refreshing, and I control the cadence (5/15/60/off, default 15 s) and it pauses when I'm not looking. | Poll loop per L5; persistence; manual Refresh; hidden-tab pause. | WL-13, WL-14 |
| US-5 | As the user, when the backend hiccups I still see my last good board with a clear "refresh failed" note, and a Retry when there is none. | Error panel vs stale banner per RA4; per-card degradation. | WL-12, WL-13 |
| US-6 | As the user, I can use the page on my phone and entirely from the keyboard. | R-10 criteria. | WL-13 |
| US-7 | As the user, I can install and enable the app on my own box from the README alone, and I know why my counts differ from Canvas's own groupings. | R-11 content; L1 divergence copy; mode-differences table. | WL-16 |
| US-8 | As the user, enabling/disabling the app repeatedly never leaves stray DOM, timers, or listeners behind. | R-09 lifecycle criteria. | WL-13, WL-15 |

## 4. Milestones

| Milestone | Scope | Work items | Gate |
|---|---|---|---|
| M1 — Scaffold & contract | Repo skeleton, package files, manifest, icon, test harness, host double, fixtures | WL-01 … WL-06 | Validator passes; `npm test` harness runs |
| M2 — Data core | Classifier + data layer (both modes, B1/B2/RA7) | WL-07 … WL-10 | classifier + fetch suites green incl. mandatory amendment tests |
| M3 — UI & lifecycle | Full page rendering, states, polling, accessibility, lifecycle | WL-11 … WL-15 | All suites green; validator passes |
| M4 — Docs & ship-readiness | README walkthrough, divergence/mode tables, version statement | WL-16 … WL-17 | README complete per R-11; QA smoke procedure ready |

Dependencies: M1 → M2 → M3 → M4 strictly (data core needs fixtures; UI needs
data core; docs need final behavior). Within milestones, work-list order is
the dependency order.

## 5. Risks (delivery-level)

| Risk | Likelihood/impact | Handling |
|---|---|---|
| User's agent-server version ≠ 1.64.1 (RA5) | med / low | Tolerant parsing (§6.4); README "tested against 1.64.1"; QA smoke here only |
| CSP blocks inline `<style>` on user's box (RA6) | low / low | Coder-level fallback: CSSOM `insertRule` if needed; QA notes record |
| Fallback mode is the everyday mode on flag-off boxes | — / med | B1/B2 fixes are hard requirements; mode-differences table keeps expectations honest (RA1) |
| Single ~700–900-line file reviewability (RA9) | — / low | Internal sectioning per architecture §4; pure functions isolated for tests |
| Partial coder pass | med / high | Work list is the contract; QA stage checks each WL item's acceptance criteria |

## 6. Work list (exhaustive — coder's contract)

One GitHub issue per item (github-workflow stage materialises them and records
issue numbers in §6.1). Order = dependency order.

### M1 — Scaffold & contract

**WL-01 — Repo skeleton & dev tooling.**
Create repo-root package files: `package.json` (private, `"type":"module"`,
devDependencies vitest + jsdom only, `test`/`test:watch` scripts),
`vitest.config.js` (`environment: "jsdom"`), `.gitignore` (node_modules,
coverage, OS cruft). No runtime dependencies.
*Acceptance:* `npm install` succeeds here; `npm test` runs (empty suite OK at
this item); `package.json` lists no `dependencies` block.

**WL-02 — Manifest `canvas-extension.json`.**
Exactly per architecture §3 (schema 1, name `agent-status`, display_name
"Agent status", version 0.1.0, description, icon `icon.svg`, entrypoint
`extension.js`, one page `{id:"status", title:"Agent status", path:"/status",
nav_label:"Agent status"}`).
*Acceptance:* validate-extension.mjs passes once an entrypoint exists (may
run with a placeholder `extension.js` at this item); no `backend` key.

**WL-03 — `icon.svg`.**
Simple SVG icon (status/pulse motif, dark-theme legible, no external refs,
no scripts).
*Acceptance:* valid standalone SVG; validator accepts the manifest icon path.

**WL-04 — Test fixtures.**
Copy redacted live samples from `.agents/research-fixtures/` into
`test/fixtures/` (`projects.json`, `project-conversations.json`,
`conversations-search.json`, `experimental.json`); author synthetic
`edge-cases.json` containing: unknown/missing execution statuses, empty
arrays, missing keys, **two-page pagination fixture with one overlapping
item** (B2), **`tags.ask` conversation with `turn=asking`** (B1), ask-tag
edge cases (missing/empty/whitespace/over-length), **coordinator id present
in both `coordinator` and `conversations[]`** (RA7), non-empty
`broken_items`.
*Acceptance:* every fixture is valid JSON with the shapes named; B1/B2/RA7
cases present; no secrets in any fixture.

**WL-05 — Host double.**
`test/host-double.js`: behavior-oriented double exposing `apiVersion`,
`registerPage`, and `agentServer.request` that replays fixture responses per
path (with programmable 404/network-failure/latency injection for lifecycle
and error tests).
*Acceptance:* double supports the exact request shapes the app sends (asserted
in WL-09); no mocking of app-internal code.

**WL-06 — `extension.js` skeleton.**
File with the §4 internal sectioning (constants / classify / normalize /
fetchData / createController / mountStatus / activate) as named stubs,
`activate` performing the apiVersion check and registerPage, returning the
unregister.
*Acceptance:* host can Blob-import it (no imports); validator passes;
`lifecycle.test.js` can mount/dispose the skeleton (apiVersion throw test
passes at this item).

### M2 — Data core

**WL-07 — Canonical classifier.**
Pure `classify(row)` implementing §5.1 rules 1–11 in order, defensive
`starting`/`init` → Working branch, catch-all Other. Plus `test/classifier.test.js`
exhaustive table (every enum value, unknown strings, null fields, all
resolved×turn combos, rule-order resolved-over-asking).
*Acceptance:* R-02 criteria; suite green.

**WL-08 — Tolerant normalizers.**
Pure parsing helpers per §6.4: `pickArray`-style list readers, field
existence/type checks, malformed-item drop-and-count, fallback tag mapping
(`resolved`, `turn`, **`ask` with non-empty validation + ~200-char display
cap** per B1), normalized row shape per §7.1, `broken_items` count into Other.
*Acceptance:* R-05 mapping criteria incl. ask edge cases; pure functions, no
DOM; unit-tested against `edge-cases.json`.

**WL-09 — Fetch layer: mode detection + projects mode.**
`fetchData`: probe `/api/projects` (200/404/error semantics per R-03),
per-project `Promise.allSettled` fan-out, **RA7 row-set normalization**
(`[coordinator flagged] + conversations[]`, coordinator deduped against
members), per-project error capture.
*Acceptance:* R-03 + R-04 criteria; fetch tests assert exact request shapes
(root-relative, GET, no origin) and the RA7 both-keys test.

**WL-10 — Fetch layer: fallback pagination.**
Sequential cursor paging (`limit=100`, `sort_order=UPDATED_AT_DESC`,
`page_id` follow), **`Set`-based dedupe by id across pages (B2)**, cap
≤10 pages / ≤1,000 unique (L2), `truncated` flag with unique-count for the
notice, `tags.project` grouping + Unassigned pseudo-project.
*Acceptance:* R-05 criteria; two-page overlapping fixture yields exact
per-bucket counts (B2 test); truncation notice value = unique count.

### M3 — UI & lifecycle

**WL-11 — Page shell, summary bar, cards, rows.**
Full render per §8: header, six-chip summary bar (Needs you/Stalled
emphasized), truncation notice, flag-off display-only hint, project cards
(name-or-id title, description line per L4, per-card counts, Coordinator
badge), member rows (anchor deep-link, bucket chip, raw execution status,
relative time, ask text on Needs-you rows, tinted needs-you/stalled rows),
footer (lastUpdated + mode indicator). Scoped `<style data-agent-status>`
injected per mount with Canvas token fallbacks (D13); textContent only.
*Acceptance:* R-06 criteria; empty + loading states present.

**WL-12 — States: loading / empty / error panel / stale banner.**
Loading skeletons; empty states; page-level error panel with Retry (kind +
message); stale-on-error banner over a retained snapshot; per-card error
degradation.
*Acceptance:* R-08 criteria incl. the three RA4 edge cases (404→fallback not
error; first-load network failure→panel; failure-with-snapshot→banner).

**WL-13 — Controller: poll loop, controls, persistence.**
Self-rescheduling setTimeout loop, single-flight, Refresh button (disabled
while running), poll select 5/15/60/off, hidden-tab pause + immediate refresh
on visible, localStorage persistence under `agent-status::v1::{backend.id}`
(poll interval + per-project expanded state), "Updated … · every …" header.
*Acceptance:* R-07 criteria; interval survives remount; `off` keeps manual
refresh.

**WL-14 — Accessibility pass.**
`<button aria-expanded>` toggles, real anchors, focus-visible styling, tap
targets ≥36px, phone layout (chips wrap, full-width cards), no aria-live on
polled content, labelled summary region.
*Acceptance:* R-10 criteria; keyboard-only operation verified in test/DOM
assertions.

**WL-15 — Lifecycle hardening + lifecycle tests.**
Generation counter, disposer chain in order (§9), zero module-level mutable
state; `test/lifecycle.test.js`: mount→DOM assertions, dispose→container
empty/style gone/timers cleared, dispose-then-resolve→no DOM writes,
double activate/mount/dispose→no duplicates, `apiVersion:"2"`→throws.
*Acceptance:* R-09 criteria; disable→re-enable twice clean (brief criterion).

### M4 — Docs & ship-readiness

**WL-16 — README.**
Per R-11: install/enable walkthrough (user-performed, from
`github:TheJamLabs/openhands-dashboard`, no repo_path), L1 divergence
explanation, mode-differences table (names, coordinator flag; ask text NOT
listed — B1), five tag keys read, broken_items wording (RA2), "tested against
agent-server 1.64.1" (RA5), npm-install-is-dev-only (RA8), read-only
statement.
*Acceptance:* every R-11 bullet present; install flow requires no npm.

**WL-17 — Ship-readiness gate.**
Run validator + full `npm test`; record results; confirm every WL item's
acceptance criteria are demonstrably met (checklist in
`.agents/implementation.md` at coder stage).
*Acceptance:* validator zero errors; all suites green; no TODO/stub remains
in `extension.js`.

### 6.1 Issue numbers (github-workflow records here)

Materialised 2026-12-06 by the github-workflow gate on
github.com/TheJamLabs/openhands-dashboard (private). Epics #1–#4 =
milestones M1–M4; tasks #5–#21 = WL-01…WL-17; stories #22–#29 =
US-1…US-8. Issue URL base:
`https://github.com/TheJamLabs/openhands-dashboard/issues/<n>`.

| Item | Issue |
|---|---|
| Epic M1 — Scaffold & contract | #1 |
| Epic M2 — Data core | #2 |
| Epic M3 — UI & lifecycle | #3 |
| Epic M4 — Docs & ship-readiness | #4 |
| WL-01 — Repo skeleton & dev tooling | #5 |
| WL-02 — Manifest `canvas-extension.json` | #6 |
| WL-03 — `icon.svg` | #7 |
| WL-04 — Test fixtures | #8 |
| WL-05 — Host double | #9 |
| WL-06 — `extension.js` skeleton | #10 |
| WL-07 — Canonical classifier | #11 |
| WL-08 — Tolerant normalizers | #12 |
| WL-09 — Fetch layer: mode detection + projects mode | #13 |
| WL-10 — Fetch layer: fallback pagination | #14 |
| WL-11 — Page shell, summary bar, cards, rows | #15 |
| WL-12 — States: loading / empty / error panel / stale banner | #16 |
| WL-13 — Controller: poll loop, controls, persistence | #17 |
| WL-14 — Accessibility pass | #18 |
| WL-15 — Lifecycle hardening + lifecycle tests | #19 |
| WL-16 — README | #20 |
| WL-17 — Ship-readiness gate | #21 |
| US-1 — Global + per-project bucket counts | #22 |
| US-2 — Question text + deep-link | #23 |
| US-3 — No double counting | #24 |
| US-4 — Cadence control + hidden-tab pause | #25 |
| US-5 — Error panel / stale banner | #26 |
| US-6 — Phone + keyboard usability | #27 |
| US-7 — Self-service install from README | #28 |
| US-8 — Clean enable/disable lifecycle | #29 |

## 7. Handoff notes

- **github-workflow**: create one epic per deliverable (the four milestones
  M1–M4 map naturally to epics), one issue per WL item labelled per the
  skill's schema, one issue per user story US-1…US-8 linking to its epic, and
  record issue numbers/URLs in §6.1. Check for duplicates first.
- **Coder**: the work list is the contract; WL order is dependency order. B1,
  B2 and RA7 are non-negotiable (architecture amendments + mandatory tests).
  Keep classifier/normalizers pure. Do not touch anything outside the repo
  root package + `.agents/`.
- **QA**: verify each WL item's acceptance criteria explicitly; run the
  R-13 manual lifecycle on this environment's stack; record the RA6 CSP note.
- **Designer**: R-06/R-10 are the constraints; chip color semantics per
  architecture §13; phone + keyboard are acceptance criteria, not niceties.