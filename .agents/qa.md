# QA Report — agent-status (kickoff-project pipeline, qa stage)

Date: 2026-12-06 · Pass type: **initial full pass** (no prior `.agents/qa.md`, no prior Blocking findings)
Scope: functional testing against R-01…R-13 acceptance criteria (`.agents/requirements.md`), fixture fidelity, coverage-gap tests, static validation. Read-only on production code; only `test/` files and `.agents/` artifacts touched.

## Verdict

**PASS — 0 Blocking findings.** 14 risk-accepted observations (RA-Q1…RA-Q14), none requiring rework. Test suite grew from 85 to **99 tests, all green**; Canvas App static validation passes.

## 1. Test suite & validation runs

| Run | Result |
|---|---|
| `npm test` (vitest 5.1.2, 6 suites) before QA additions | 85/85 passed |
| `npm test` after QA gap tests (commit `af0cc6e`) | **99/99 passed** (6 files: skeleton 1, classifier 12, lifecycle 4, normalizers 20, fetch 33, ui 32) |
| `validate-extension.mjs .` | **passed** |
| `git push origin main` | `af0cc6e` pushed (test-only changes) |

## 2. Fixture fidelity vs the live agent-server 1.64.1

Verified against the **running** agent-server 1.64.1 in this environment (port 18000, behind the :8000 proxy) on 2026-12-06 — not just the recorded research fixtures:

- `test/fixtures/projects.json`, `project-conversations.json`, `conversations-search.json`, `experimental.json` are **byte-identical** to `.agents/research-fixtures/` counterparts (diffed with Python json equality).
- **Live `/api/projects`**: returns `{projects:[{id,name,description,coordinator_conversation_id,worker_agent_profile_id,created_at,updated_at}]}` — matches fixture field-for-field.
- **Live `/api/projects/{id}/conversations`**: returns `{project_id, coordinator, conversations[]}`; coordinator and members carry `conversation_id,title,execution_status,attention,resolved,resolve_note,turn,ask,pull_requests,automation_id,parent_conversation_id,created_at,updated_at` — matches fixtures.
- **Live `/api/conversations/search`**: returns `{items,next_page_id,broken_items}`; item `tags` observed with `project` key; matches fixtures.
- **Source-level confirmation** (`projects_router.py` in the installed 1.64.1 package): the server **moves the coordinator out of the members list** (`if stored.id == project.coordinator_conversation_id: coordinator = conversation else: conversations.append(...)`), so the realistic shape has the coordinator ONLY under `coordinator`. The app's dedupe (coordinator id excluded from member ids) is correct and safe against the duplicate-id variant.
- **`PROJECTS_OFF_DETAIL = "Projects are turned off"`** (`sdk/conversation/types.py:33`) — the exact 404 detail the app's mode-detection matches; confirmed present in the installed package.

Edge-case coverage confirmed present in fixtures/tests: empty projects list, empty conversations, missing fields, unknown statuses, `broken_items`, pagination overlap, ask-tag presence/absence.

## 3. B1 / B2 / RA7 mandatory tests — verified present and passing

| Amendment | Test(s) | Status |
|---|---|---|
| **B1** — ask tag in fallback mode | fetch: fallback `ask` tag mapping; ui: "ask text renders on needs-you rows (B1 display path)"; QA addition: live coordinator shape with `ask` → `needs_you` bucket + ask text | ✅ pass |
| **B2** — pagination dedupe (inclusive cursor) | fetch: two-page overlapping fixture yields exact unique count; coordinator-in-both-sides fixture | ✅ pass |
| **RA7** — coordinator normalization | normalizers: coordinator flagged exactly once, counted once; ui: "summary counts match the classifier over all rows (coordinator counted once)"; QA addition: live-shape test asserts coordinator appears exactly once with `isCoordinator: true` | ✅ pass |

## 4. Acceptance-criteria mapping (R-01…R-13)

- **R-01** Package/manifest: validator passes; `canvas-extension.json` schema 1, entrypoint `extension.js`, single page contribution `status`; `skeleton.test.js` confirms zero runtime deps. ✅
- **R-02** Classifier: 12 tests cover all 8 `ConversationExecutionStatus` values + unknown/defensive values; Stalled bucket divergence documented in README table. ✅
- **R-03** Mode detection: 200→projects, 404-with-detail→fallback, non-404→error panel; QA added the exact server detail `"Projects are turned off"`, no-body 404, and non-string-detail 404 variants — all select fallback (tolerant). ✅
- **R-04** Projects mode: per-project fan-out, per-card degradation ("one project failing degrades only that card"), URL-encoding of project ids (QA-added `proj with spaces/../etc` test — path contains no traversal). ✅
- **R-05** Fallback mode: pagination (10 pages × 100, `UPDATED_AT_DESC`), dedupe, unique cap 1,000 with truncation flag. QA-added: **unique-cap-before-page-cap** test (11 pages × 100 → truncated at exactly 10 requests, uniqueCount 1000), broken_items accumulation across pages (1+2=3), id-less/junk/null search items dropped, non-string `next_page_id` terminates pagination. ✅
- **R-06** UI: header, six-chip summary, cards, deep links (`/conversations/<id>`), coordinator badges, description-only-when-non-empty, empty states. ✅
- **R-07** Refresh/polling/persistence: self-reschedule, single-flight on overlapping clicks, hidden-tab pause, poll select persists to namespaced localStorage and survives remount, `off` stops loop but manual Refresh works. QA-added: `off`→re-arm to 5000ms resumes polling (initial failure was a test bug — select values are `"0"`/`"5000"`, not `"off"`/`"5"`; production code correct). ✅
- **R-08** Error & stale states: first-load failure → error panel + Retry re-runs probe; 404→fallback not error; refresh failure with snapshot → stale banner cleared by next success. ✅
- **R-09** Lifecycle: apiVersion !== "1" throws, missing host throws, unregister idempotent, dispose empties DOM/removes style/clears timers+listeners, post-dispose response writes no DOM, disable→re-enable ×2 leaves zero duplicates, disposed stale timer never fetches. ✅
- **R-10** Accessibility/phone: labelled summary region, native focusable controls, aria-expanded toggles, labelled poll select. (Pixel-level pass belongs to visual-reviewer.) ✅
- **R-11** README: install steps, divergence table (Needs you/Stalled vs server), mode-differences table, broken_items explanation ("unparseable conversations… not other activity"), 1.64.1 compatibility statement, private-repo note. ✅
- **R-12** Tests: 6 suites as specified; B1/B2/RA7 mandatory tests present (§3). ✅
- **R-13** Install boundary/QA smoke: README-only install path documented; QA smoke procedure exercised in this pass (validator + suite + live-shape checks). ✅

## 5. QA gap tests added (commit `af0cc6e`, test-only)

`test/fetch.test.js` (+10): exact server 404 detail; 404 with no body; 404 with non-string detail; live coordinator shape (never duplicated in `conversations[]`); duplicate ids within `conversations[]` deduped; id-less/junk/null search items dropped; broken_items accumulate across pages; non-string `next_page_id`; 1,000-unique cap truncation before page cap; URL-unsafe project id encoding.
`test/ui.test.js` (+4): row deep-link href shape; poll `off`→re-arm; future timestamp renders without NaN/undefined; 12-project render smoke (12 cards, unique titles).

## 6. Findings

### Blocking
**None.**

### Risk-accepted

| ID | Finding | Disposition |
|---|---|---|
| RA-Q1 | Live `/api/conversations/search?limit=100` timed out at 30s in this container (server busy at 65% CPU); `limit=3` answered in 12.5s. | Environment artifact of the build container, not the app. The app's 15s poll + single-flight + stale banner degrade gracefully; user's target box is a different machine. No rework. |
| RA-Q2 | `:8001` in this container is a code-server, not the agent-server (real backend :18000). | Matches the note in project memory; host handles origin/auth. No app impact. |
| RA-Q3 | Fallback-mode project cards are titled by raw project id (monospace) because the tag-based source has no names. | Documented in README mode-differences table; design-accepted. |
| RA-Q4 | `broken_items` counted into Other bucket. | Documented in README; matches requirements decision. |
| RA-Q5 | Coordinator `ask` text renders identically in both modes; fallback members carry tags but server `attention` grouping is not used for buckets. | Per locked decision #1; README explains divergence. |
| RA-Q6 | Non-string `detail` on 404 selects fallback (tolerant match on HTTP status). | Deliberate tolerance; error panel still catches non-404 failures. |
| RA-Q7 | `formatRelative` with future timestamps renders a non-negative label without crashing (QA test added). | Cosmetic edge; no crash path. |
| RA-Q8 | Poll interval values are ms strings (`"0"`, `"5000"`, `"15000"`, `"60000"`); a hand-edited localStorage value outside the choice list falls back to 15000 default. | Defensive default verified in code path (POLL_CHOICES membership check). |
| RA-Q9 | Per-card fan-out uses `Promise.allSettled`; a slow project delays its own card only. | Verified by "one project failing degrades only that card" test. |
| RA-Q10 | No `goal` field exists in the API; goal line uses `description` (empty for all 12 live projects → line hidden). | Locked decision #4; verified live. |
| RA-Q11 | README documents repo as private; install requires backend GitHub access or vendoring. | Documented; user installs themselves. |
| RA-Q12 | jsdom cannot verify real keyboard Enter-activation of anchors (browser default behavior). | Anchor semantics are native; href shape tested. Visual-reviewer can confirm focus rings in pixels. |
| RA-Q13 | Hindsight bank `coding-agent::openhands-dashboard` still absent. | Deferred to hindsight stage per pipeline. |
| RA-Q14 | 12-project render smoke is a correctness/perf smoke, not a load test. | Adequate for a read-only board at expected scale (dozens of projects). |

## 7. Notes for downstream stages

- **security**: no `innerHTML`/`eval`/`new Function`/`document.write`/`WebSocket`/`Worker`/`import()` anywhere in `extension.js`; all host interaction via `host.agentServer` GET only (single `method: "GET"`); titles/asks rendered via `textContent` (markup-injection test exists); conversation links use `encodeURIComponent`. Security stage's audit (RA-S1…RA-S6) stands.
- **visual-review**: poll select values are ms strings; `.as-card-name` is the card title class (`.as-mono` in fallback); rows are `div.as-row` inside `.as-card-body`; ask text renders only on needs-you rows.
- **devops/documentation**: test count is now 99; suite runtime ~3.5s.