# Implementation ledger — agent-status (coder stage)

Contract: `.agents/requirements.md` §6.1 (WL-01…WL-17 = issues #5–#21).
Visual contract: `.agents/design.md` + `DESIGN.md`.

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| WL-01 | #5 | done | package.json, vitest.config.js, .gitignore | npm install clean; vitest runs |
| WL-02 | #6 | done | canvas-extension.json | validator pending (WL-15) |
| WL-03 | #7 | done | icon.svg | renders standalone |
| WL-04 | #8 | done | test/fixtures/*.json | JSON parse; live redacted + synthetic edge cases |
| WL-05 | #9 | done | test/host-double.js | used by all suites |
| WL-06 | #10 | done | extension.js, test/lifecycle.test.js, test/skeleton.test.js | 5 lifecycle tests green |
| WL-07 | #11 | done | extension.js classify(), test/classifier.test.js | 12 classifier tests green |
| WL-08 | #12 | done | extension.js normalizers, test/normalizers.test.js | normalizers suite green |
| WL-09 | #13 | done | extension.js fetchData projects mode, test/fetch.test.js | 12 tests green (RA7 mandatory included) |
| WL-10 | #14 | done | extension.js fetchFallbackMode, test/fetch.test.js | 10 tests green (B1/B2 mandatory included) |
| WL-11 | #15 | done | extension.js (page shell, summary bar, cards, rows) | ui.test.js green; issue closed |
| WL-12 | #16 | done | extension.js (loading/empty/error/stale/truncated states) | ui.test.js green; issue closed |
| WL-13 | #17 | done | extension.js (poll loop, interval selector, persistence) | ui.test.js green; issue closed |
| WL-14 | #18 | done | extension.js (ARIA, keyboard, focus) | ui.test.js green; issue closed |
| WL-15 | #19 | done | extension.js (generation counter, disposer chain), test/lifecycle.test.js | lifecycle tests green; issue closed |
| WL-16 | #20 | done | README.md | commit 843fa0f; issue closed |
| WL-17 | #21 | done | test/harness.html, .agents/screenshots/ (15 PNGs), README QA note | 85 tests green; validator passed; screenshots captured for visual-reviewer |
## Fix-pass round 1 (visual review VB-1 / VB-2)

| Finding | Issue | Fix | Files | Validation |
|---|---|---|---|---|
| VB-1 — summary chips missing emoji dot (design.md §4.2 / C2) | #30 | `renderChips` now prepends `BUCKET_META[bucket].emoji` span; order dot → bold label → count | extension.js (~653), CSS block | unit test `VB-1` in test/ui.test.js green; screenshot 16 |
| VB-2 — tint fill on Working/Idle/Resolved chips (design.md §4.1 / C1) | #31 | `as-tinted` class scoped to needs-you/stalled buckets with count > 0 | extension.js (renderChips), test/ui.test.js | unit test `VB-2` in test/ui.test.js green |

- Full suite: 101 tests green (6 files). Validator: passed.
- Screenshot: `.agents/screenshots/16-vb-fix-summary-chips.png` (ready-projects-expanded, 1440px, after fix).
- Harness: `ready-projects-expanded` now waits for `.as-card` before clicking toggles (was clicking empty shell).
- Commit `353c8d8` on main (pushed); issues #30/#31 closed; board items Done.

## Post-delivery round (user feedback #32 / #33)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Per-project last-activity indicator | #32 | done | extension.js (`lastActivityIso`, `formatRelative`, `.as-card-last-active` in renderCard + CSS), test/normalizers.test.js, test/ui.test.js | unit + UI tests green; verified in browser (Last active: 17h ago, title=ISO timestamp; "No activity" on junk timestamps) |
| GitHub repo badge + agent progress bar | #33 | done | extension.js (`projectRepo`, `agentProgress`, `pullRequests` normalization, per-project `repo` in fetchProjectsMode, badge + progressbar in renderCard + CSS), test/normalizers.test.js, test/ui.test.js | unit + UI tests green; badge deep-links github.com/<owner>/<repo>/issues (target=_blank, noopener, click does not toggle card); progressbar ARIA valuenow = settled share; hidden per-card when no rows carry pull_requests |

- Suite: 119 tests green (6 files; was 101). Validator: passed.
- Harness: project-conversations route now injects `pull_requests` only for the first project so the badge visibly differs per card.
- Fix during this round: repo badge was derived from all rows at render time, which leaked the base fixture's coordinator PR repo onto every harness card; now `repo` is computed per project in `fetchProjectsMode` (fallback: `projectRepo(rows)` at render).
- Version bumped 0.1.0 → 0.2.0 (canvas-extension.json, package.json); README intro updated.
- Screenshots: `.agents/screenshots/17-last-active-repo-progress.png` (full board), `18-card-closeup.png` (first card close-up).

## Post-delivery round 3 (user feedback #34 — filter / search / sort)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Filter bar: status-bucket filter, title search, card sort | #34 | done | extension.js (`filterSortRows`, `filterSortProjects`, `CARD_SORT_CHOICES`, `DEFAULT_CARD_SORT`, `FILTER_VALUES`, filter-bar DOM + handlers, indicator/clear, auto-expand while filtering, per-backend localStorage keys `${backendId}::filter|search|sort`), test/filter-sort.test.js (new), test/ui.test.js (card lookup by name — cards are now sorted), test/harness.html (`filtered` state) | 12 new tests green (pure helpers: name-match keeps project, sort rules, error/row-less projects under filter; UI: filter+search+indicator+clear, persistence per backend across remount); full suite 145 green (7 files) |

- Fix during this round: `statusSelect` change handler validated `statusSelect.value` against `FILTER_VALUES` before assigning `filterBucket` — the "Other" option is appended conditionally, so a stale persisted value previously crashed render (`BUCKET_META[undefined].label`).
- Summary chips stay unfiltered (counts always reflect all conversations); indicator text `Filtered — status: <label>` / `search: "<q>"`; Clear resets status+search+sort to defaults.
- Validator: passed. Screenshot: `.agents/screenshots/19-filtered-working.png` (harness `state=filtered`, Working filter applied).
- Version bumped 0.2.0 → 0.3.0 (canvas-extension.json, package.json); docs/user-guide.md gained a "Filter and sort" section; docs/runbook.md test counts updated (7 suites, 145 tests).
- Issue #34 created, board item on "agent-status delivery" set Done, issue closed with implementation comment.

## Post-delivery round 4 (user feedback #35 — resume/restart + auto-recover)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Resume button on stopped rows + opt-in per-backend Auto-recover | #35 | done | extension.js (`RESUME_DEBOUNCE_MS=1500`, `RESUME_MAX_PER_TICK=5`, `requestResume`, `resumeConversation`, `autoRecoverSweep`, `resumeInFlight`/`resumeCooldown` maps, `.as-resume`/`.as-auto-recover` DOM + CSS, per-backend localStorage `autoRecover`), test/resume.test.js (new), test/harness.html (`resume`/`resume-fail`/`resume-slow` states), test/host-double.js (POST /run support), docs (README, user-guide, install, limitations, runbook) | 20 new tests green (pure: requestResume POST shape, debounce/cooldown, in-flight guard, max-per-tick, coordinator exclusion; UI: button only on stopped rows, pending aria-busy+disabled, auto-recover toggle persistence + sweep); full suite 165 green (8 files); validator passed |

- Guardrails verified: stopped rows only (`executionStatus !== "stopped"` early-return), one in-flight POST per conversation (`resumeInFlight` Set), 1.5 s per-conversation failure debounce (`resumeCooldown`), silent failure (no error UI — row simply stays stopped), never coordinators (sweep skips rows with `parent_conversation_id`/coordinator flag), auto cap 5 per tick.
- Auto-recover toggle: opt-in, default off, persisted per backend (`${backendId}::autoRecover`), sweep runs after every successful refresh while on.
- Version bumped 0.3.0 → 0.4.0 (canvas-extension.json, package.json); docs re-worded away from absolute "read-only" (README intro, user-guide, install step 6, limitations row, runbook data-safety note).
- Screenshots: `.agents/screenshots/21-resume-button.png`, `22-auto-recover-on.png`, `23-resume-pending.png` (harness `resume-slow` state delays the POST so the "Resuming…" disabled/aria-busy state is captured), `24-resume-phone.png`.
- Issue #35 created (label kind/feature), board item on "Meridian — Standards gap closure" (PVT_kwHOABMxus4Bupv0) set In Progress → Done, issue closed with implementation comment.

## Board-hygiene addendum (2026-12-07, verification pass)

- Issue #35 was closed but missing from the "agent-status delivery" board (PVT_kwHOABMxus4Bu3Uz); added via `addProjectV2ItemById` and set Status=Done. Board now 35/35 items Done.
- Verification re-run at HEAD 6855ff6: `npx vitest run` → 165 tests green (8 files); `validate-extension.mjs` → passed; working tree clean; origin/main in sync.

## Post-delivery round 5 (user feedback #36 — multi-stage workflow auto-kickoff)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Per-project workflow definitions + stage editor + manual/auto kickoff | #36 | done | extension.js (`parseWorkflow`/`serializeWorkflow`/`isStage`/`stageComplete`/`buildKickoffBody`/`requestKickoff`, `readWorkflow`/`persistWorkflow`/`deleteWorkflow` + lazy `workflows` Map, `wfEditorOpen` Set, `renderWorkflow`/`renderWorkflowEditor`, `stageConversation`/`advanceStage`/`startStageKickoff`/`workflowSweep`, `KICKOFF_MAX_PER_TICK=2`/`KICKOFF_DEBOUNCE_MS=5000`, `kickoffInFlight`/`kickoffCooldown`/`kickoffErrors`/`kickoffTick`, `.as-wf-*` DOM + CSS, per-project localStorage `${backendId}::workflow::${projectId}`), test/workflow.test.js (new, 23 tests), docs/user-guide.md ("Multi-stage workflows" section) | 23 new tests green; full suite 188 green (9 files); validator passed |

- Endpoint discovery (evidence-first): conversation creation is `POST /api/conversations` with a minimal viable StartConversationRequest body — `workspace: {kind: "LocalWorkspace", working_dir}`, `agent_profile_id`, and `initial_message: {role: "user", content: [{type: "text", text}], run: true}`. Project/workspace membership is NOT settable at creation (only a project's coordinator can add members; the extension stays read-only w.r.t. membership) — the created conversation lands in Unassigned and the stage context rides in the prompt text. Documented as an honest limitation in user-guide.md.
- Guardrails: exactly one kickoff per transition (stage index advances once; `currentConversationId` recorded on success so a stage is never re-kicked-off); one in-flight POST per project (`kickoffInFlight`); max 2 auto-kickoffs per refresh sweep (`KICKOFF_MAX_PER_TICK`); 5 s per-project back-off after failure (`KICKOFF_DEBOUNCE_MS`) with inline `.as-wf-error` (board itself unaffected); transient disabled "Starting stage…" button state; mounted-only (sweep runs inside `refresh()` — no background service).
- Auto-advance detection: sweep after every successful refresh; a stage's assigned conversation in the Resolved bucket (finished + resolved) triggers `advanceStage`; manual mode shows "Start next stage: <name>" + "Mark stage done" buttons instead.
- Persistence: workflow blob `{stages: [{id, title, prompt}], current, autoKickoff, currentConversationId}` under `agent-status::v1::<backendId>::workflow::<projectId>`; tolerant parse (`parseWorkflow` drops malformed stages, clamps `current`).
- Fixes during this round: (1) `workflowSweep` short-circuited on `workflows.size === 0`, but the Map is populated lazily by `readWorkflow` — on the first refresh after mount nothing had read the stored definitions yet, so auto-kickoff never fired until a manual refresh; removed the short-circuit. (2) The pending-kickoff state hid the Start button entirely (`stageUnderWay` included `pending`); now the button stays visible in its disabled "Starting stage…" state. (3) Editor branch: while the setup editor is open the section always renders the editor (with Done), even once a draft has stages — otherwise the first Add flipped the card into the existing-workflow view mid-setup and lost the Done button.
- Version bumped 0.4.0 → 0.5.0 (canvas-extension.json, package.json). Issue #36 created (labels feature, kind/feature), linked with "Closes #36" in the implementation commit.
- Screenshots: `.agents/screenshots/25-workflow-editor.png`, `26-workflow-active.png` (harness states `workflow-editor` / `workflow-active`).

## Post-delivery round 6 (user feedback #37 — auto-recover intervention log)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Indication when the app's auto-recover stepped in and restarted an agent | #37 | done | extension.js (`isIntervention`/`parseInterventions`/`appendIntervention`/`freshInterventions`, `INTERVENTION_LOG_MAX=50`/`INTERVENTION_TTL_MS=24h`, `interventionsKey` `${backendId}::interventions`, `readInterventions`/`persistInterventions`/`logIntervention`/`activeInterventions`/`interventionFor`/`interventionCountFor`, `logIntervention` call in `resumeConversation` auto-success path, `renderInterventions`, `.as-row-autoresumed`/`.as-card-autoresumed`/`.as-interventions*` DOM + CSS), test/resume.test.js (+14 tests), test/harness.html (`auto-resume`/`auto-resume-expanded` states), docs/user-guide.md ("Seeing when the app stepped in" subsection) | 14 new tests green; full suite 197→211 green (9 files); validator passed |

- Logging: only **automatic** sweep successes are recorded (`auto && !disposed && gen === generation` guard in `resumeConversation`); manual Resume presses are deliberately NOT logged (the user's own action). Entry shape `{conversationId, title, project, at}`; project resolved by scanning each project's row set (projects-mode rows carry no projectId), unassigned rows log as "Unassigned".
- Persistence: `agent-status::v1::<backendId>::interventions`, newest-first, capped at 50 (`appendIntervention` dedupes by conversationId and drops oldest past max); restore is whitelist-validated (`parseInterventions` drops junk/dupes) and aged-out entries (>24h, `freshInterventions`) are dropped on restore and lazily during render.
- UI: row badge "↻ auto-resumed <relative>" (full ISO timestamp in title); project-card "N auto-resume(s)" count next to Last active (matched by project NAME); global line under the summary bar "↻ Auto-resumed: N (last: Xm ago)" with an `aria-expanded` toggle revealing a compact list (title, project, relative time, full timestamp on hover). All hidden when the log is empty.
- Version bumped 0.5.0 → 0.6.0 (canvas-extension.json, package.json). Issue #37 created (label kind/feature), to be linked with "Closes #37".
- Screenshots: `.agents/screenshots/30-auto-resume.png`, `31-auto-resume-expanded.png`, `32-auto-resume-phone.png` (harness states `auto-resume`/`auto-resume-expanded` seed the log with two fresh entries; auto-recover left OFF so the seeded log is not polluted by a live sweep).

## Post-delivery round 7 (user feedback #38 — PR-review waiting flag)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Flag projects waiting for PR review (additive chip + card badge + row marker) | #38 | done | extension.js (`extractPrLinks` zero-width-lookahead global regex, `scanEventsForPr` shape-tolerant `{items}`/`{events}`/bare-array, `prCache` Map + `prScanDue` TTL/updatedAt-invalidation, `prScanConversation`, `recomputePrWaiting`, `prScanSweep`, `prScanCandidates`, `PR_SCAN_MAX_PER_TICK=10`/`PR_SCAN_INTERVAL_MS=60s`/`PR_SCAN_LIMIT=50`, `prScanInFlight`, `renderPrChip` + call in `render()` + sweep in the poll tick, `.as-pr-waiting`/`.as-pr-flag`/`.as-row-pr` DOM + CSS), test/pr-waiting.test.js (new, 13 tests), test/ui.test.js (eventsRoute last + extraRoutes-first ordering, count-tolerant assertions), test/harness.html (`pr-waiting`/`pr-waiting-expanded` states + events/search route), docs/user-guide.md ("PR-review flag" section + events-read note) | 13 new tests green; full suite 214→227 green (10 files); validator passed |

- Endpoint discovery (evidence-first): events are read via `GET /api/conversations/{id}/events/search?limit=50` (agent-server route confirmed in the installed source; response shape `{items, next_page_id}` — normalizer-tolerant to `{events}` and bare arrays). Read-only; no mutation surface added.
- Detection: after each successful refresh, `prScanSweep()` scans a bounded set (≤10 event pages/tick) of the project's conversations that have **stopped working** (idle/finished — `prScanCandidates`); a GitHub PR link (`https://github.com/<owner>/<repo>/pull/<n>`) in any scanned event flags the project. Global chip line counts flagged **projects** (hidden at zero), kept OUT of the `.as-summary` region so bucket chips remain its only children; card shows ⏳ PR review badge; the posting conversation's row gets a "PR posted" marker (link in title tooltip).
- Guardrails: read-only (GET only); per-conversation cache keyed by row id with `checkedAt` + `updatedAt` (re-fetch only after the 60s TTL or when the conversation's `updated_at` changes); one in-flight fetch per conversation (`prScanInFlight`); silent degradation on 4xx/5xx/network (no flag, no error UI); mounted-only (sweep runs inside the refresh tick — no background service).
- Test-infra fixes during this round: (1) host-double route `match` predicates receive `request.path` WITHOUT the query string — event-route matchers now use `request.pathname` (`endsWith("/events/search")` on `path` silently never matched and every scan 404'd); (2) `boardHost`'s `conversationsFn` was invoked once at setup (frozen body) — now passed as the respond function so tests can mutate fixtures between refreshes; (3) `extractPrLinks` rewritten to a zero-width-lookahead global regex (no shared `lastIndex` state → no stalled scan loop).
- Version bumped 0.6.0 → 0.7.0 (canvas-extension.json, package.json). Issue #38 created (labels feature, kind/feature), to be linked with "Closes #38".
- Screenshots: `.agents/screenshots/33-pr-waiting.png`, `34-pr-waiting-expanded.png`, `35-pr-waiting-phone.png` (harness states `pr-waiting`/`pr-waiting-expanded` seed a PR-link event on the first project's finished conversation).

## Post-delivery round 8 (user feedback #39 — default workflow template)

| Item | Issue | Status | Files | Validation |
|---|---|---|---|---|
| Workflow editor pre-populated with the standard OpenHands delivery pipeline instead of starting empty | #39 | done | extension.js (`DEFAULT_WORKFLOW_STAGES` 8-stage template constant, `defaultWorkflowDraft()` factory, `wfTemplateDismissed`/`wfSavedThisMount` sets, template seeding in the new-workflow branch, "Use default"/"Start from scratch" pair in the setup editor, "Reset to default" in the existing-workflow editor, tpl-id confirm/discard semantics, `.as-wf-template-hint` CSS), test/workflow.test.js (+7 tests), test/harness.html (`workflow-template` state), docs/user-guide.md ("Setting one up" rewritten) | 7 new tests green; full suite 227→238 green (10 files); validator passed |

- Template: the standard OpenHands delivery pipeline grouped into 8 stages — Research, Architect & review, Product plan, Design, Implement, Verify, Ship, Report — each with a ready-to-run prompt referencing the `.agents/` artefacts of that stage. A constant in the bundle; never persisted on its own.
- Seeding: a project with no saved workflow opens the editor pre-populated from the template (hint "Default template — edit before saving."). The user confirms with **Use default** (saves with fresh stage ids) or clears it with **Start from scratch** (blank editor, template not re-offered for this mount). Closing the editor with the toggle discards an unconfirmed template draft (nothing was stored).
- Reset: an existing workflow's editor gains **Reset to default**, which swaps the cached draft for the template (tpl ids mark it unconfirmed; the editor stays open with the hint) — nothing is stored until **Done** persists the user's version. `autoKickoff` carries over; stage progress resets to 0 (the stage list was replaced).
- Saved-vs-draft distinction: `wfSavedThisMount` records projectIds whose workflow blob was found in storage at first read (a saved workflow) vs drafts built in this mount (still in setup view with Done). This keeps the from-scratch flow (Add stage → Done) working after the template seeding changed the first-render path.
- Version bumped 0.7.0 → 0.8.0 (canvas-extension.json, package.json). Issue #39 to be created and linked with "Closes #39".
- Screenshots: `.agents/screenshots/36-workflow-template.png`, `37-workflow-template-phone.png` (harness state `workflow-template` expands the first card and opens the editor).
