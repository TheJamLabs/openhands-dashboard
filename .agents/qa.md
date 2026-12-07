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
---

# QA Report — v0.2.0 post-delivery feature round (#32, #33)

Date: 2026-12-06 (pass 2) · Pass type: **focused pass on commit `1a0d74c`** (v0.1.0 baseline already PASSed above; findings RA-Q1…RA-Q14 above remain in force and unchanged).
Scope: review of the two new features' code paths, verification of the 18 new tests, full-suite + validator re-run, docs/design-token check. Read-only on production code; only `test/` files and `.agents/` artifacts touched.

## Verdict

**PASS — 0 Blocking findings.** 5 new risk-accepted observations (RA-Q15…RA-Q19). Suite now **120 tests green** (119 from the coder + 1 QA regression guard added in commit `43cb8b6`); validator passes.

## 1. Runs

| Run | Result |
|---|---|
| `npm test` at `1a0d74c` (coder's suite) | 119/119 passed |
| `npm test` after QA regression guard (`43cb8b6`) | **120/120 passed** |
| `validate-extension.mjs .` | **passed** (version 0.2.0 in manifest + package.json consistent) |

## 2. Code-path review (extension.js diff v0.1.0..1a0d74c)

**#32 `lastActivityIso`** — correct and tolerant:
- Non-string, empty, missing, and unparseable (`Date.parse` → NaN) timestamps are skipped; `null` rows skipped; returns `null` for empty input → card shows "No activity" with no `title`.
- `time <= latestTime` tie-break keeps the first-seen ISO; deterministic.
- Rendered via `el()` text (textContent path) — no injection surface; ISO on hover via `.title`.

**#33 `projectRepo`** — correct and tolerant:
- Skips non-plain-object PR entries, empty/missing owner or repo (`str()` returns null for non-strings); returns `null` when nothing well-formed exists → badge hidden.
- **Per-project computation in `fetchProjectsMode`** (`repo: projectRepo([coordinator, ...members].filter(Boolean))`) — this is the badge-leak fix: repo can only come from the project's own rows. Render fallback `project.repo ?? projectRepo(rows)` is per-card `rows` (coordinator + that project's members), so no cross-card leak is possible even in fallback mode (where `pullRequests` is always `[]` → badge hidden, matching the documented mode difference).
- href built with `encodeURIComponent` on owner and repo → no URL injection from server data; `target="_blank"` + `rel="noopener noreferrer"`; `click` handler `stopPropagation()` prevents card-toggle. All three asserted in tests.
- Mixed repos per project: first well-formed entry wins (coordinator's rows first, then members) — deterministic, documented in code comment.

**#33 `agentProgress`** — correct: `null` for empty projects (bar hidden); settled = resolved + idle share; bar hidden on errored cards (`!project.error`). ARIA progressbar semantics complete (role, valuemin/valuemax/valuenow, aria-label) plus a human-readable `.title`.

**Normalization** — `pullRequests` added to both normalizers; fallback (`normalizeSearchItem`) hardcodes `[]` with an accurate comment (search items carry no `pull_requests` on 1.64.1).

## 3. New-test verification (18 coder tests + 1 QA guard)

- `normalizers.test.js` (+12): `lastActivityIso` (max pick, empty, junk mix, single row), `projectRepo` (first well-formed, none, junk skip, empty), `agentProgress` (share, empty→null, all/none settled). Assertions match the claimed behaviours; junk cases genuinely exercise the tolerance paths.
- `ui.test.js` (+6): Last-active max + ISO title; "No activity" on junk (title falsy); badge render (tagName, text, exact href, target, rel, **click does not change aria-expanded**); badge hidden when no PRs; progress bar (role, valuenow=50 for 2-of-4, fill width 50%, aria-label); bar hidden for empty project. All assert real DOM state, not mocks.
- **Badge-leak fix**: the coder's fix is real (per-project `repo` in `fetchProjectsMode`), but the coder's tests did NOT include a two-card leak scenario — the harness change only made the badge *visually* differ. **QA added the regression guard** (`43cb8b6`): two projects, only one with `pull_requests` → exactly one badge, on the repo-bearing card ("Leak A"). Passes.
- Harness (`test/harness.html`): `pull_requests` injected only for the first project — consistent with the per-project fix; screenshots 17/18 added for visual-reviewer.

## 4. Docs & design tokens

- README updated (intro paragraph names all three additions). ✅
- `docs/user-guide.md` card-anatomy section does **not yet mention** the last-active indicator, repo badge, or progress bar (documentation stage pre-dates this round) — see RA-Q18.
- All new CSS uses existing design tokens only (`--as-surface-raised`, `--as-text-dim`, `--as-text-secondary`, `--as-border`, `--as-bucket-resolved` via `color-mix`) — dark-theme safe, no hardcoded colors. ✅
- Phone layout: `.as-card-toggle` is `flex-wrap: wrap` with `gap: 8px 16px`, and the new spans have `white-space: nowrap` — they wrap to their own line on narrow viewports rather than overflowing. ✅ (pixel confirmation belongs to visual-reviewer; screenshots 17/18 available.)

## 5. Findings (v0.2.0)

### Blocking
**None.**

### Risk-accepted (new)

| ID | Finding | Disposition |
|---|---|---|
| RA-Q15 | Repo badge is derived from `pull_requests`, so it is absent until an agent opens a PR — the common case early on. | Documented in code comment + README ("when the project's agents have opened pull requests"); no API field exists on 1.64.1. |
| RA-Q16 | Mixed repos per project: first well-formed entry wins (coordinator rows first). A project spanning two repos shows one badge. | Deterministic and acceptable at expected scale; noted in code comment. |
| RA-Q17 | Progress bar counts `idle` as settled — a conversation idle-but-not-resolved counts toward progress. | Matches the feature spec ("settled (resolved+idle) share"); ARIA label says "settled" explicitly. |
| RA-Q18 | `docs/user-guide.md` card anatomy not yet updated for the three new elements (docs stage predates the round). | Documentation stage should fold in; non-blocking, README already covers it. |
| RA-Q19 | Badge inside the card-toggle `<button>`: an `<a>` inside a `<button>` is technically invalid HTML; works in all target browsers because the click `stopPropagation` + native anchor activation prevent the toggle. | Risk accepted: alternative (moving the badge outside the toggle button) would change the visual contract; behaviour verified by test (click does not toggle). Flag for visual-reviewer to confirm no focus-trap oddity in real browsers. |

## 6. Notes for downstream stages

- **visual-review**: new elements are `.as-card-last-active` (span in toggle), `.as-card-repo` (anchor pill in toggle), `.as-card-progress` + `.as-card-progress-fill` (div between toggle and body). Screenshots `.agents/screenshots/17-last-active-repo-progress.png` and `18-card-closeup.png` show the badge on the first project only (harness injects PRs for project 0). Check: badge focus ring inside the toggle button (RA-Q19), phone wrap at 390px, progress fill color legibility on dark theme.
- **security**: new external surface is one `https://github.com/<owner>/<repo>/issues` link per card, owner/repo `encodeURIComponent`-escaped, `rel="noopener noreferrer"`, `target="_blank"`. No new fetches, no mutation verbs, still textContent rendering for all server-derived strings. Repo name is server-derived but only lands in an href path segment (encoded) and textContent — no injection.
- **documentation**: fold the three new card elements into `docs/user-guide.md` card anatomy (RA-Q18).
