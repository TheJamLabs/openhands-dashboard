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

---

# QA Report — v0.3.0 post-delivery feature round (#34 filter bar)

Date: 2026-12-07 · Commit under review: `8fba450` (v0.3.0) · QA tests commit: `b545064`

## Verdict

**PASS — 0 Blocking.** The filter bar (status-bucket filter, title search, card
sort), filter indicator / Clear, auto-expand, and per-backend persistence all
behave per spec across projects mode, fallback mode, error projects, and the
Unassigned pseudo-project. 151/151 tests green (145 coder + 6 QA gap tests);
static validator passes.

## 1. Runs

| Check | Result |
|---|---|
| `npm test` (full suite) | **151 passed (151)**, 7 files, ~4.1s |
| `validate-extension.mjs .` | Canvas App validation passed |
| Pre-QA baseline at `8fba450` | 145 passed (145) |

## 2. Code-path review (extension.js, #34 additions)

- `filterSortRows` / `filterSortProjects` are pure, exported via `__test`;
  input arrays not mutated (test-verified). Severity-then-recency row sort
  handles missing/invalid `updatedAt` (sorts last within severity).
- Bucket + query combine with AND; query is trimmed, lowercased substring —
  regex metacharacters in the query are inert (no `RegExp` construction).
- `filterSortProjects`: error projects always stay visible; row-less projects
  survive only when no filter is active; name-match keeps a project even with
  zero row matches; Unassigned pseudo-project sorts last in every rule.
- Single source of truth: chip clicks and the status `<select>` both write
  `filterBucket` then `render()`, which re-syncs `dom.statusSelect.value` —
  no divergence path found.
- "Other" option is added/removed dynamically from the select as the Other
  bucket crosses zero; if the active filter is `other` and the bucket
  vanishes, it resets to `all` and persists (guard at render, test-verified).
- Late async response: `refresh()` guards with `isCurrent(gen)`; a filter
  change during an in-flight fetch does not clobber filter state (test with
  40ms-delayed routes verifies select value, indicator, and rendered rows).
- Summary chips stay truthful: `renderChips` counts over `allRowsOf(snapshot)`
  (all rows), while cards render `matchedRows` — counts never reflect the
  filter (code + test verified).
- Persistence: `agent-status::v1::<backendId>::{filter,search,sort}` keys,
  restore whitelist-validated (`FILTER_VALUES`, `CARD_SORT_CHOICES`) inside
  try/catch; junk values fall back to defaults without crashing (test).
- A11y: chips are `<button type="button">` with `aria-pressed` toggle state
  and `aria-label` carrying bucket + live count; both selects and the search
  input carry `aria-label`; global `:focus-visible` outline covers the new
  controls; tap targets ≥36px (`.as-filter-select`, `.as-search-input`,
  `.as-chip`, `.as-filter-clear` all `min-height: 36px`).

## 3. QA gap tests added (commit `b545064`, test-only)

Six tests in `test/filter-sort.test.js` ("#34 QA gaps" describe):

1. Junk localStorage values (invalid bucket, invalid sort, whitespace search)
   fall back to defaults without crashing; whitespace-only search does not
   activate filtering.
2. Whitespace-only search does not activate filtering (input event).
3. Summary chips toggle the bucket filter, set `aria-pressed`, sync the status
   select, and toggle back to `all` on second click.
4. Other option absent at zero, present when non-zero, and a vanished Other
   bucket resets the filter to `all`.
5. Late async response after a filter change does not clobber filter state
   (delayed routes; select value, indicator, and row set all obey the filter).
6. Fallback mode: filter works on the Unassigned card, empty-filter panel and
   its Clear button behave, Unassigned card restored after clear.

Suite 145 → **151 green**.

## 4. Findings (v0.3.0)

### Blocking
**None.**

### Risk-accepted (new)

| ID | Finding | Disposition |
|---|---|---|
| RA-Q20 | Dead code: `renderUnassignedCard` (extension.js:1969 at HEAD `c6021b5`; was :1143 pre-#36) is defined but never called — the Unassigned card now flows through `renderCard` via the pseudo-project in `render()`. Re-confirmed at this pass: `grep -c renderUnassignedCard extension.js` = 1 (the definition only), no test references it. | Harmless; removal is a production-code change outside QA scope. Flag for the next coder touch. |
| RA-Q21 | Search matches conversation titles and project names, but not project descriptions. | Matches the documented spec ("case-insensitive substring match on conversation titles" + name match); description search would be a scope increase. |
| RA-Q22 | `stalled_first` card sort breaks ties by needs-you count, then last-active — a project with more stalled rows but older activity still ranks above one with fewer stalled rows but newer activity. | Deterministic and documented as "Stalled first"; tie-break order is an implementation choice, not a spec violation. |
| RA-Q23 | Chip `aria-label` includes the live count ("Filter by Working (3)"), so screen-reader announcements change as counts change between refreshes. | Intentional: the count is the useful information; SR users hear updated totals on each render. No action. |

### Carry-forward
RA-Q1…RA-Q19 (v0.1.0/v0.2.0 passes) remain risk-accepted and unchanged; none
were invalidated by #34. RA-Q19 (anchor-in-button) now also applies to the
repo badge inside the card toggle, already covered.

## 5. Notes for downstream stages

- **visual-review**: new controls are `.as-filter-bar` (between summary and
  cards), `.as-filter-select` ×2, `.as-search-input`, `.as-filter-indicator`
  (+ `.as-filter-clear`), chip `aria-pressed` state (no new visual state class
  — pressed chips rely on the existing tint/emphasis), auto-expanded cards
  while filtering, and the `.as-empty-filter` panel. Screenshot
  `.agents/screenshots/19-filtered-working.png` shows the filtered state.
  Check: phone wrap at 390px (filter bar has 4 children + indicator),
  indicator text truncation with a long search query, focus rings on the new
  controls.
- **security**: already passed at `75b4248` (RA-S9); the QA test commit
  `b545064` adds test code only, no production surface change.
- **documentation**: `docs/user-guide.md` "Filter and sort" section already
  documents the feature accurately (verified against behaviour, including the
  Other-at-zero rule, name-match retention, Unassigned-last, and persistence).
  No doc changes required from this pass.

---

# QA Report — v0.4.0 + v0.5.0 recovery rounds (#35 resume/auto-recover, #36 workflow auto-kickoff)

Focused QA pass, 2026-12-07. Replacement for the stuck QA conversation; picked
up its uncommitted work (test/resume.test.js gap tests, screenshots 21–29) and
preserved it. Strict review because these rounds are the first to MUTATE
(server-side POSTs), not just read.

## Verdict

**PASS** — 0 Blocking. 2 new risk-accepted (RA-Q24, RA-Q25). Suite 188 → 197
tests (9 files); the single failure is the known RA-S12 pending-decision test,
kept uncommitted per the brief (see §5). Static validator passed.

**Post-fix update (2026-12-08, HEAD `c6021b5`):** RA-S12 resolved by the
coder — `autoRecoverSweep` now skips coordinators by role
(`if (row.isCoordinator) continue;`), the manual Resume path is untouched,
and the previously-uncommitted gap test is committed and passes. Suite is
now **197/197 green (9 files)** on the committed tree; validator passed.
RA-Q20 (dead `renderUnassignedCard`) re-confirmed at the new line number
(extension.js:1969). No new findings; verdict stands at PASS, 0 Blocking.

## 1. Runs

- Baseline (with the stuck QA's uncommitted resume.test.js): 191 tests,
  1 failed — the RA-S12 coordinator gap test, failing exactly as security
  predicted (sweep POSTs `/run` on the stopped coordinator).
- After this pass: **197 tests, 1 failed** (RA-S12 only), 196 passed.
- After the RA-S12 fix (commit `c6021b5`): **197/197 green** on the
  committed tree (the gap test now passes as written).
- `validate-extension.mjs`: passed at every checkpoint.
- No production code changed in this pass (test + docs only); the RA-S12
  fix is a one-line production change made by the coder, re-verified here.

## 2. Code-path review

### #35 resume / auto-recover (6855ff6)

- Request shape verified: `POST /api/conversations/<encodeURIComponent(id)>/run`
  with body `{}`; root-relative; pure-shape tests assert both.
- State targeting: `resumeConversation` re-checks `row.executionStatus ===
  "stopped"` at call time (not just at render), so RUNNING/PAUSED/FINISHED/
  resolved rows can never be targeted even with a stale closure. The Resume
  button renders only on stopped rows.
- Guardrails verified: one in-flight POST per conversation (`resumeInFlight`
  Set, double-click test), 1.5 s per-conversation failure cooldown
  (`resumeCooldown`, retry-after-debounce test), silent failure (no error UI,
  test), auto path gated by `autoRecover` (default off, strict `"1"` restore,
  per-backend key) and capped at `RESUME_MAX_PER_TICK = 5` per sweep.
- Sweep cap is per tick and resets each refresh (new QA test proves 5+5 over
  two sweeps with unchanged server state).
- Coordinator exclusion is **status-based only** — see RA-S12/§5.

### #36 workflow auto-kickoff (19aff7a)

- Kickoff shape verified: `POST /api/conversations` with minimal
  StartConversationRequest — `workspace` LocalWorkspace, `initial_message`
  `{role:"user", content:[text], run:true}`, `agent_profile_id` resolved from
  `GET /api/agent-profiles` (omitted, and the 422 surfaced visibly, when
  resolution fails). No project tag (server refuses client-created members —
  documented limitation). No secrets traverse the app (profile id only).
- Transition detection: `stageConversation` looks the recorded
  `currentConversationId` up across the WHOLE board (kickoff conversations
  land Unassigned); `stageComplete` = Resolved bucket (finished + resolved).
  Running/asking/needs-you stage conversations never advance (test).
- Duplicate prevention: stage index advances once; `currentConversationId`
  recorded after success blocks re-kickoff (later-refresh test);
  `kickoffInFlight` per project blocks double-clicks (test); per-project
  5 s failure back-off with inline error (test); auto cap
  `KICKOFF_MAX_PER_TICK = 2` per sweep.
- Edge cases exercised by new QA tests: late kickoff response after dispose
  is dropped (no stage advance, no id persisted, no re-render); workflow
  deleted mid-stage stops all future kickoffs; a resolved LAST stage completes
  the workflow with zero POSTs, ever; cap semantics across 3 projects (below).
- localStorage junk: `parseWorkflow` rejects non-JSON/wrong-shape/partial
  stages, clamps out-of-range `current`, normalizes missing
  `currentConversationId` (existing tests + code read).

## 3. QA gap tests added (this pass, test-only)

`test/workflow.test.js` — new `#36 QA gaps` describe (4 tests):

1. Late kickoff response after dispose is dropped — no stage advance, no
   `currentConversationId` persisted, no re-render.
2. Auto-kickoff cap across projects: 3 eligible projects → at most 2 POSTs in
   the first sweep; all 3 advance; a later refresh (tick reset) starts the
   deferred project(s).
3. Deleting the workflow mid-stage (remove all stages → key deleted) stops
   the sweep — no kickoff on later refreshes.
4. A resolved LAST stage completes the workflow (`current == length`) with no
   kickoff POST, on first sweep or later refreshes.

`test/resume.test.js` — two more tests appended to the stuck QA's block:

5. A late resume FAILURE after dispose neither throws nor re-renders (the
   existing dispose test only covered a late success).
6. Auto-recover fires at most `RESUME_MAX_PER_TICK` POSTs per refresh sweep —
   5 on the first sweep (toggle restored from storage) and 5 more on a second
   refresh with unchanged (stopped) server state.

The stuck QA's three uncommitted tests (manual Resume while auto is off; cap
applies to auto only, not manual clicks; the RA-S12 coordinator test) were
kept as-is; a trailing-newline fix was applied to the file.

## 4. Findings (v0.4.0 + v0.5.0)

### Blocking

**None.**

### Risk-accepted (new)

| ID | Finding | Disposition |
|---|---|---|
| RA-Q24 | The sweep cap bounds POSTs per tick, but `workflowSweep` advances the stage index for EVERY eligible project in one sweep (unbounded localStorage writes); over-cap projects are left advanced-but-not-started until the next sweep's tick reset. | Deterministic, self-healing (next refresh starts them — new test proves it), and the write volume is trivial. Accepted; noted for the next coder touch if a cap-on-advance is ever wanted. |
| RA-Q25 | docs/user-guide.md said auto-recover resumes stopped conversations "most recently updated first" and "never touches coordinators"; the sweep iterates `allRowsOf` order (no recency sort) and does NOT exclude coordinators by role (RA-S12). | **Fixed in this pass** (docs-only): the user-guide now claims only the verified behaviour (≤5 per tick, never touches running conversations) and drops the coordinator claim pending the RA-S12 product decision. |

### Carry-forward

RA-Q1…RA-Q23 remain risk-accepted; none invalidated by #35/#36. RA-S12
(security) is tracked in §5 below.

## 5. RA-S12 — coordinator exclusion (RESOLVED 2026-12-08)

The product owner approved excluding coordinators from the automatic sweep
(manual Resume button unchanged — it can still resume a stopped coordinator).
Implemented in `autoRecoverSweep` (extension.js): `if (row.isCoordinator)
continue;` — automatic sweep skips coordinators by role; the manual Resume
path is untouched. The previously-uncommitted gap test "a stopped coordinator
is never restarted by auto-recover (guardrail: never coordinators)" is now
committed with its KNOWN-FAILING annotation removed and passes as written
(one fixture fix: the member row needed `execution_status: "stopped"` so the
sweep had a restartable row, matching the test's intent). docs/user-guide.md
now states auto-recover skips coordinators. Suite: 197/197 green.

## 6. Notes for downstream stages

- **visual-review**: screenshots 21–29 exist (21–26 modified, 27–29 new, all
  uncommitted from the stuck QA's session); verify they match the current UI
  before use. New DOM: `.as-resume` (row button, "Resuming…"/disabled/
  aria-busy pending), `.as-auto-recover` (toolbar checkbox + tooltip "max 5
  per refresh"), `.as-wf*` (workflow section: status line, `.as-wf-primary`
  "Starting stage…"/disabled pending, `.as-wf-error` inline, `.as-wf-auto`
  per-project toggle, editor rows).
- **documentation**: RA-Q25 was fixed in this pass (docs-only): the
  user-guide's auto-recover bullets now match verified behaviour. Everything
  else in the Resuming/Multi-stage sections matches verified behaviour,
  including the honest limitations (mounted-only, Unassigned landings,
  localStorage-only definitions).
- **coder** (only if the user decides role-exclusion): the fix is a
  `row.isCoordinator` skip in `autoRecoverSweep` (the flag is already
  normalized); the pending test then passes as written.

---

# QA Report — v0.6.0 auto-recover intervention log (#37, commit 529ea61)

Focused QA pass, 2026-12-08. Test-only + docs pass; no production code
touched.

## Verdict

**PASS** — 0 Blocking. 2 new risk-accepted (RA-Q26, RA-Q27). Suite 211 → 214
tests (9 files), all green. Static validator passed.

## 1. Runs

- Baseline at 529ea61: 211/211 green; validator passed.
- After this pass: **214/214 green** (3 QA gap tests added); validator passed.

## 2. Code-path review

### Log write path

- Guard conditions verified in `resumeConversation`: the log write happens
  only inside `if (auto && !disposed && gen === generation)` after the POST
  resolves — manual presses (`auto:false`) never log (test), failures never
  log (test), and a late response after dispose is dropped (test).
- Dedupe: `appendIntervention` filters the same `conversationId` before
  prepending, so a re-restart refreshes the entry instead of duplicating
  (pure test). Bounded: `slice(0, max)` drops oldest past 50 (pure test).
- Restore whitelist: `readInterventions` → `parseInterventions` drops
  non-objects, missing/empty/non-string fields, unparseable `at`, and
  duplicate ids; caps at 50 (pure + remount tests). Non-array or malformed
  JSON → `[]` (try/catch + Array check).
- 24h TTL: lazy cleanup in `freshInterventions`, applied on restore AND on
  every `activeInterventions()` read; when entries are dropped the pruned
  log is persisted immediately (test proves the key becomes `[]`).
- Per-backend namespacing: key is `${STORAGE_PREFIX}${backendId}::interventions`
  inside `createController` (same pattern as poll/expanded/auto-recover);
  isolation test proves a second backend starts empty.

### Rendering

- Row badge: built per row from `interventionFor(row.id)`; since `render()`
  re-runs `activeInterventions()` each time, the badge clears naturally on
  age-out (new gap test with a Date-only fake clock). ISO timestamp on
  `title` (test).
- Per-project count: `interventionCountFor(project.name ?? project.id)`
  matches by NAME because projects-mode rows carry no projectId; the sweep
  resolves the name by scanning each project's coordinator+member row sets
  and logs "Unassigned" for unassigned rows. Misattribution check (new gap
  test): an entry naming a project absent from the board counts only in the
  global line, never on a card. Two residual name-collision risks recorded
  as RA-Q26/RA-Q27.
- Global line: hidden entirely at zero (test); "↻ Auto-resumed: N (last: …)"
  with `aria-expanded` + aria-label; expand toggle re-renders and shows the
  compact list (title/project/relative time, ISO on hover) (test).

## 3. QA gap tests added (this pass, test-only)

`test/resume.test.js` — 3 tests appended to the #37 describe:

1. An entry for a project the board no longer has counts in the global line
   but attaches to no card (no misattribution).
2. Restore caps a >50-entry persisted log at `INTERVENTION_LOG_MAX`.
3. An entry that ages out live (Date-only fake clock) clears the row badge,
   the card count and the line, and the pruned log is persisted as `[]`.
   Note: with auto-recover left on, the double's static board makes the
   sweep re-log the entry with the current fake Date on every refresh —
   the test turns auto-recover off before the final age-out; this is a test
   artefact, not app behaviour (a real backend would show the conversation
   running again).

## 4. Verification of the 14 coder tests

All meaningful, none tautological: pure-helper tests assert concrete
whitelist/dedupe/cap/TTL behaviour with junk inputs; the mount tests assert
persisted log contents (ids, project name, parseable ISO), NOT-logged cases
for manual and failed resumes, restore with junk, aged-out restore, badge
text + ISO title, card count text, global line + expand/aria, backend
isolation, and the dispose guard with a delayed response.

## 5. Findings (v0.6.0)

### Blocking

**None.**

### Risk-accepted (new)

| ID | Finding | Disposition |
|---|---|---|
| RA-Q26 | Project attribution matches by NAME. Two projects with identical names would share counts; a project renamed after a restart leaves the entry counted under the old name (visible in the global line, attached to no card). | Cosmetic, self-heals with the 24h TTL; the log is a visibility aid, not an audit record. Accepted; a stable project-id field in the entry would fix it if ever needed. |
| RA-Q27 | `interventionsExpanded` is component state, not persisted — the list collapses on every re-render/remount. | Deliberate-looking (unlike card expansion, which persists); harmless UX nit. Accepted. |

### Carry-forward

RA-Q1…RA-Q25, RA-S12 (resolved: auto-recover now skips coordinators by role,
71a0ccf/f12adb0) unchanged.

## 6. Notes for downstream stages

- **security**: the log stores conversation titles + project names in
  localStorage — same sensitivity class as the existing expanded/filter
  keys; no new external calls; write path is the already-reviewed `/run`
  POST guarded by auto && !disposed && generation.
- **visual-review**: new DOM — `.as-interventions` (line container),
  `.as-interventions-toggle` (button, aria-expanded), `.as-interventions-list`
  (ul, hidden until expanded), `.as-interventions-item/-title/-project/-time`,
  `.as-row-autoresumed` (row badge), `.as-card-autoresumed` (card count).
  Harness state for a populated log: seed
  `agent-status::v1::<backendId>::interventions` before mount.
- **docs**: user-guide "Seeing when the app stepped in" matches verified
  behaviour including the honest limitations (per-backend localStorage,
  50-entry cap, 24h TTL, manual Resume not logged). No doc change needed.

---

# QA Report — v0.7.0 PR-review waiting flag (#38, commits 446a028 + 5286a10)

Focused QA pass, 2026-12-08. Test-only + docs pass; no production code
touched. Validator note: the static validator lives at the skill path
(`/opt/agent-canvas/node_modules/@openhands/extensions/skills/canvas-extension-api/scripts/validate-extension.mjs`),
not `scripts/validate-extension.mjs` — the coder's note is correct.

## Verdict

**PASS** — 0 Blocking. 2 new risk-accepted (RA-Q28, RA-Q29). Suite 227 → 231
tests (10 files), all green. Static validator passed.

## 1. Runs

- Baseline at 5286a10: 227/227 green; validator passed.
- After this pass: **231/231 green** (4 QA gap tests added); validator passed.

## 2. Code-path review

### Scan machinery

- Bound: `prScanSweep` holds a per-tick `budget = PR_SCAN_MAX_PER_TICK (10)`;
  each dispatched scan decrements it; already-flagged and fresh-cache rows
  are skipped WITHOUT consuming budget (coder test proves ≤10 fetches/tick).
- Cache: in-memory `prCache` keyed by conversationId, `{checkedAt, updatedAt,
  links}`; `prScanDue` invalidates on `updated_at` change (coder test) and
  on the 60s interval. Errors leave NO cache entry (`links = null` → no
  set), so failures retry next tick (new gap test) — correct: silent
  degradation must not become a 60s blind spot.
- One in-flight fetch per conversation: `prScanInFlight` Set guards both the
  sweep and the cache write.
- Dispose guard: `prScanConversation` returns before touching cache/render
  when `disposed` (coder test disposes mid-flight, removes the container,
  and nothing throws). The generation counter is not re-checked here, but
  the sweep only runs inside `refresh()` after the generation guard, and a
  post-dispose `render()` is a no-op on a cleared container — acceptable.
- Shape tolerance: `scanEventsForPr` handles `{items}`, `{events}`, bare
  array, junk (`items: "junk"` → []), recurses to depth 6, caps 3 links
  (pure tests).
- Fallback (search) mode: sweep and recompute both gate on
  `snapshot.mode === "projects"` — no scans, no flags (new gap test).

### Heuristic + rendering

- `extractPrLinks`: stateless global regex, dedupes, caps 3, ignores
  issues/ URLs and non-strings (pure tests). `PR_URL_RE` has no anchors —
  a link embedded in longer text still matches (intended tolerance).
- Association: only `idle`/`finished` rows are candidates (`prScanCandidates`,
  pure test); a running conversation is never fetched (coder test).
- Additive semantics: `prWaiting` is a separate Map; bucket counts, chips
  and sorting are untouched — verified by reading the render path and by
  the existing suite staying green.
- Global chip: `.as-chip.as-pr-waiting` sits OUTSIDE the `.as-summary`
  region (root.append order confirmed), hidden at zero, counts PROJECTS
  not conversations (coder test), aria-label set.
- Card badge `.as-card-pr-waiting` with per-conversation links in the title
  tooltip; row marker `.as-row-pr` "⏳ PR posted" with the link as title.
  New gap test proves marker and badge pair on the same project card.
- Flag decay: `recomputePrWaiting` re-filters by CURRENT row status, so a
  flagged conversation that restarts (running) loses its flag even with a
  warm cache (new gap test).

## 3. QA gap tests added (this pass, test-only)

`test/pr-waiting.test.js` — 4 tests appended:

1. A flag clears when the conversation is no longer idle/finished (cache
   stays warm; recompute drops it).
2. A failing scan is not cached — the conversation is retried next tick.
3. Fallback (search) mode never scans or flags (404 projects-flavoured
   detail → fallback; zero events/search requests).
4. Row marker and card badge pair up on the same project card.

Harness gotcha re-confirmed (matches AGENTS.md note): the search route must
match by REGEX (`/^\/api\/conversations\/search/`) — the request carries a
query string, so an exact-path string matcher never hits.

## 4. Verification of the 13 coder tests

All meaningful, none tautological: pure-helper tests assert concrete regex
behaviour (dedupe, cap 3, non-PR URLs, junk), shape tolerance across
items/events/bare-array, and candidate filtering; mount tests assert chip
visibility/count, card badge text + tooltip, row marker title, running-row
exclusion via request inspection, the ≤10/tick bound, silent 404
degradation with the page still healthy, no-double-fetch within the cache
window, updated_at invalidation, project-level (not conversation-level)
counting, and the dispose guard.

## 5. Findings (v0.7.0)

### Blocking

**None.**

### Risk-accepted (new)

| ID | Finding | Disposition |
|---|---|---|
| RA-Q28 | The flag is a heuristic: it cannot tell an open PR from a merged one (over-count) and misses PRs whose link never appears in the last 50 events (under-count); large boards scan a rotating subset so the flag can lag. | User-approved simple-by-design (documented in user-guide "Honest limitations" and, as of this pass, in docs/limitations.md). Revisit only if a PR-state signal exists server-side. |
| RA-Q29 | `limit=50` fetches only the FIRST page of events (`next_page_id` is never followed) — a conversation whose PR link sits in older events is missed. | Consistent with the bounded-scan design and the documented under-count limitation; following pages would multiply the fan-out cost. Accepted. |

### Carry-forward

RA-Q1…RA-Q27, RA-S1…RA-S12 unchanged.

## 6. Notes for downstream stages

- **security**: read-only feature — GET `/api/conversations/{id}/events/search?limit=50`
  only; no new mutation surface, no localStorage writes, no secrets. Event
  text is regex-matched in-page and only PR URLs (github.com pull links) are
  ever rendered; the link goes into a `title` tooltip, not an href — no
  javascript:/data: URL injection path.
- **visual-review**: new DOM — `.as-chip.as-pr-waiting` (global chip,
  outside `.as-summary`, hidden at zero), `.as-card-pr-waiting` (card badge,
  ⏳ emoji — verify via DOM textContent per the no-emoji-font rule),
  `.as-row-pr` (row marker "⏳ PR posted", link in title). Harness states
  `pr-waiting` / `pr-waiting-expanded` exist; screenshots 33–35 committed.
- **docs**: user-guide "PR-review flag" section matches verified behaviour
  (bounded scan, cache, silent degradation, additive flag, honest
  limitations). docs/limitations.md was MISSING the v0.7.0 row — added in
  this pass (RA-Q28/Q29 row).

---

# QA Report — v0.8.0 default workflow template (#39, commits 4372c13 + 73cd942)

Focused QA pass, 2026-12-08. Test-only + docs pass; no production code
touched. Validator: `node .github/scripts/validate-extension.mjs .` (the
repo now carries its own copy — the coder's path is correct).

## Verdict

**PASS (conditional)** — 0 Blocking, 2 risk-accepted (RA-Q30, RA-Q31 — both
genuine behavioural gaps in the new saved-vs-draft bookkeeping; neither
loses data or mutates the server, and both are documented by committed
behaviour tests). Suite 238 → 242 tests (10 files), all green. Validator
passed.

## 1. Runs

- Baseline at 73cd942: 238/238 green; validator passed.
- After this pass: **242/242 green** (4 QA gap tests added); validator passed.

## 2. Code-path review

### Template lifecycle

- Pre-population only for unsaved projects: the setup branch seeds
  `defaultWorkflowDraft()` only when `!wfTemplateDismissed.has(id) &&
  !readWorkflow(id)` — a project with a stored blob never sees the template
  on first open (verified by the remount gap test).
- `defaultWorkflowDraft()` returns fresh mutable state per call (pure test
  proves mutation isolation); stage ids `tpl0…tpl7` are stable per position
  so a draft survives render() rebuilds.
- Use default: re-ids every `tpl*` stage via `newStageId()`, persists,
  closes the editor (coder test asserts no tpl ids in the blob). Done on a
  pure tpl draft does the same (new gap test: 8 unique fresh ids, no tpl
  leak).
- Start from scratch: clears stages, records the dismissal in
  `wfTemplateDismissed` (per-mount Set), editor stays open blank; nothing
  is stored (coder test).
- Close-discards: both setup-branch close handlers delete the cached draft
  when it is empty or all-tpl (unconfirmed); an edited (non-tpl) draft
  stays cached for Done. Coder test covers the tpl case.
- Reset to default (existing workflow): swaps the cached definition for a
  fresh tpl draft, carries `autoKickoff` over, resets progress (`current:
  0`, `currentConversationId: null`), keeps the editor open; the STORED
  blob is untouched until Done (coder test asserts the old 2-stage blob
  survives the reset click). Closing the unconfirmed reset draft leaves the
  stored definition untouched (new gap test).
- autoKickoff carry-over through reset: asserted by the coder test
  (`stored.autoKickoff === true` after Done).
- Progress-reset semantics: `current = 0` on both Use default and Done;
  the sweep treats a tpl draft like any other definition, but kickoff only
  fires on a transition, and a fresh draft has no conversation — no stray
  POSTs (the suite's kickoff-call assertions stay at zero throughout).

### The wfSavedThisMount fix — TWO GAPS FOUND (RA-Q30, RA-Q31)

The fix's intent is right (a blob found in storage at first read is a saved
workflow; a draft built in this mount is still being set up), but the
bookkeeping is incomplete:

- **RA-Q30**: `wfSavedThisMount` is populated ONLY by `readWorkflow()` when
  it finds a persisted blob; `persistWorkflow()` never adds to it. So a
  draft built from scratch and saved in THIS mount re-opens in the setup
  view (Done / Add stage), not the edit view (Reset to default / Delete
  workflow). No data loss — the stored definition survives — but the
  action set is wrong until remount. The coder's own CRUD test had to click
  "Start from scratch" to reach the from-scratch path, which is the same
  bookkeeping the fix was meant to settle.
- **RA-Q31**: `wfTemplateDismissed` is never cleared by `deleteWorkflow()`
  or by the close-discard path. After "Start from scratch" → close →
  reopen, the editor stays BLANK instead of re-offering the template,
  contradicting the documented per-mount dismissal ("not re-offered this
  mount" implies a fresh mount re-offers; within a mount, a discarded
  draft should arguably re-offer too).

Both are committed as behaviour-documenting tests (they assert the ACTUAL
behaviour, with KNOWN GAP comments) so they pass today and will flag the
change when a fix lands. Suggested one-line fixes for the coder:
`persistWorkflow()` → `wfSavedThisMount.add(projectId)`; the close-discard
path → `wfTemplateDismissed.delete(projectId)` alongside
`deleteWorkflow(projectId)`.

**RESOLVED (coder fix round, 2026-12-08, commit see pipeline.md):**
- RA-Q30: the suggested one-liner was NOT taken verbatim — marking saved in
  `persistWorkflow()` would also fire on mid-setup persists (Add stage),
  flipping the editor to the edit view before Done. Instead the confirmed
  save handlers (Done, Use default) add to `wfSavedThisMount`; mid-setup
  persists deliberately do not. The behaviour test now asserts the FIXED
  behaviour (edit action set after a saved-then-reopened draft).
- RA-Q31: `deleteWorkflow()` clears `wfTemplateDismissed`, so a discarded
  draft's dismissal goes with it and a reopened editor re-offers the
  template. The behaviour test now asserts the FIXED behaviour (8 tpl rows
  + hint + Use default on reopen).

## 3. QA gap tests added (this pass, test-only)

`test/workflow.test.js` — 4 tests appended (inside "#36 QA gaps"):

1. From-scratch draft saved then edited shows the setup action set —
   documents RA-Q30 (Done present, Reset to default absent; stored
   definition survives).
2. Start-from-scratch then close discards; reopening stays blank —
   documents RA-Q31 (0 rows, no hint, Add stage offered).
3. A confirmed template stays confirmed across remount — no tpl re-offer,
   edit action set offered (the positive path works).
4. Closing a reset-to-default draft leaves the stored definition untouched
   (2 stages, current 1 survive).
5. A confirmed template never leaks tpl ids into the stored blob (Done on a
   pure tpl draft: 8 unique fresh ids).

Harness gotcha re-confirmed: render() rebuilds the card DOM on every click
— buttons must be re-queried from the live card; a stale node's click does
nothing silently.

## 4. Verification of the 7 new coder tests

All meaningful, none tautological: the pure tests assert the exact 8-stage
title list and draft mutation-isolation/parse-round-trip; the mount tests
assert pre-population with nothing stored, Use-default re-ids + view flip,
scratch dismissal without storage, close-discard, and reset-then-Done with
autoKickoff carry-over and progress reset. The two updated CRUD tests
correctly adapt to the template pre-population (dismiss-then-build).

## 5. Findings (v0.8.0)

### Blocking

**None.** (RA-Q30/RA-Q31 are UX/bookkeeping gaps with no data loss and no
server mutation; the feature's core lifecycle — pre-populate, confirm,
discard, reset — is correct. Classified risk-accepted with committed
behaviour tests; the coder can flip them to fixed cheaply.)

### Risk-accepted (new)

| ID | Finding | Disposition |
|---|---|---|
| RA-Q30 | `wfSavedThisMount` not populated by `persistWorkflow()` — a draft saved in this mount re-opens in the setup view instead of the edit view until remount. | **RESOLVED** — confirmed-save handlers (Done / Use default) mark saved; behaviour test flipped to assert the fixed action set. |
| RA-Q31 | `wfTemplateDismissed` not cleared on discard/close — a dismissed template is not re-offered after the draft is discarded within the same mount. | **RESOLVED** — `deleteWorkflow()` clears the dismissal; behaviour test flipped to assert the template is re-offered. |

### Carry-forward

RA-Q1…RA-Q29, RA-S1…RA-S12 unchanged.

## 6. Notes for downstream stages

- **security**: no new mutation surface — the template is a constant in the
  bundle; the only writes remain the already-reviewed workflow localStorage
  key and the kickoff POST. tpl ids never reach storage after confirmation
  (gap test 5). No secrets.
- **visual-review**: new/changed DOM — `.as-wf-template-hint` ("Default
  template — edit before saving."), `.as-wf-mini.as-wf-primary` "Use
  default", "Start from scratch", "Reset to default" buttons; the setup
  editor now opens pre-populated (8 rows). Harness workflow-editor state
  should be re-checked against the pre-populated default.
- **docs**: user-guide "Setting one up" matches verified behaviour
  (pre-populated 8-stage template, Use default / Start from scratch / Done,
  close-discards-unconfirmed, Reset to default unconfirmed until Done,
  auto-kickoff checkbox in the same section). The two RA-Q30/RA-Q31 gaps
  are cosmetic and not doc-worthy until fixed.
