# Known limitations & risk-accepted debt

Everything below was reviewed and **risk-accepted** during QA, security,
visual review, and devops (0 Blocking findings at each gate). None requires
action now; each lists the trigger that would justify revisiting it.
Consolidated from `.agents/qa.md` (RA-Q1…RA-Q14), `.agents/security.md`
(RA-S1…RA-S6), `.agents/visual-review.md` (RA-V1…RA-V6), and
`.agents/ops.md` §6.

## Product & data limitations

| Limitation | Detail | Revisit if… |
|---|---|---|
| **Fallback cap: 1,000 conversations** | With the Projects flag off, the app reads at most 10 pages × 100 (`UPDATED_AT_DESC`) and caps at 1,000 unique conversations; a truncation notice appears when the cap binds. User-approved decision. | Your conversation volume makes the cap bind often — the fix is enabling the Projects flag, not code. |
| **No coordinator flagging in fallback mode** | The tag-based source does not identify coordinator conversations, so fallback cards show no Coordinator badge. | Projects flag adoption stalls and coordinators matter in fallback mode. |
| **`broken_items` counted, not classified** | Conversations the server itself cannot parse have no execution status; they land in **Other** purely to keep totals honest. They are not "other activity" and don't appear in tables. | The server stops reporting `broken_items`, or users misread the Other count. |
| **Fallback cards titled by raw project id** | The tag-based source has no project names; cards show monospace, truncated ids. | Same trigger as the coordinator row. |
| **Repo badge derived from PR data** (RA-Q15/Q16) | The local API has no repo field on 1.64.1, so the GitHub badge is hidden until an agent opens a pull request; a project spanning two repos shows only the first well-formed owner/repo found. | The API grows a repo field, or multi-repo projects become common. |
| **Progress bar counts idle as settled** (RA-Q17) | The bar shows the settled share = resolved + idle of the project's conversations — an idle-but-not-resolved conversation counts toward progress. Matches the feature spec; the ARIA label says "settled" explicitly. | Users read the bar as pure resolution progress. |
| **Badge anchor nested in the card-toggle button** (RA-Q19/RA-9R) | An `<a>` inside a `<button>` is technically invalid HTML5; behaviour verified correct in target browsers (badge click/Enter opens the link without toggling; toggle still works). | A browser-compat report, or a refactor that restructures the card header. |
| **No `goal` field exists** | The project goal line uses the API's `description` when non-empty, else is hidden (user-approved decision; the field is empty for all live projects at build time). | The API grows a real goal field. |
| **Counts deliberately diverge from Canvas groupings** | `stuck`/`error` → Stalled here, folded into `needs_you` by the server. Explained in the [user guide](user-guide.md) ("Why my counts differ from Canvas's own groupings"). | Never — this is a locked product decision; the README/guide exist so it isn't confusing. |
| **Resume/Auto-recover acts on live conversations** (v0.4.0) | Two of the app's write paths: Resume (manual) and the off-by-default Auto-recover toggle POST the server's run endpoint, restarting stopped conversations. Guarded (stopped rows only, one in-flight request per conversation, 1.5 s failure debounce, cap 5 per tick). The **automatic sweep skips coordinators** (RA-S12 fix), but the **manual Resume button can resume any stopped conversation, including coordinators**. It does change server state — and a resumed conversation's history continues in the same conversation. | The server grows a proper "restart as new conversation" endpoint, or users expect resume to fork history. |
| **Workflow kickoff creates new conversations** (v0.5.0) | The second write path: stage advancement (manual "Start next stage" or the off-by-default per-project auto-kickoff) POSTs `/api/conversations` to create a conversation carrying the stage's prompt. Guarded (one kickoff per stage transition, cap 2 per refresh sweep, 5 s per-project back-off after failure). Server-side rule: project-member conversations can only be started by the project's coordinator, so kickoffs land in **Unassigned**, not on the project card. | The server grows a client-reachable member-conversation endpoint, or users expect kickoff conversations on the project card. |
| **PR-review flag is a heuristic event scan** (v0.7.0, RA-Q28/Q29) | The ⏳ PR review flag reads the recent events (≤50) of a project's idle/finished conversations (≤10 event pages per refresh tick, 60 s per-conversation cache) and regex-matches a GitHub PR link. It cannot ask GitHub whether the PR is open or unapproved: merged PRs still flag (over-count), links never posted in events are missed (under-count), and large boards scan a rotating subset so the flag may lag. Projects-mode only; read-only (GET only). | GitHub/agent-server grows a PR-state signal, or users misread the flag as "PR awaiting approval". |
| **Tested against agent-server 1.64.1 only** | Responses are parsed tolerantly (unknown statuses → Other, missing fields tolerated), but behaviour on other server versions is not guaranteed. | You run a different agent-server version — re-run the test fixtures against it. |
| **12-project smoke is not a load test** | The render smoke covers correctness/performance at expected scale (dozens of projects), not load. | Your project count grows well past dozens. |

## Platform & security (risk-accepted)

| Item | Detail | Revisit if… |
|---|---|---|
| **Host API 1 same-realm trust model** (RA-S2) | Enabled Canvas apps run as trusted same-realm JavaScript with ambient session authority — no sandbox exists. Platform-inherent; no app-side fix. Mitigations: private repo, explicit user trust step, single auditable dependency-free file. | The platform ships a sandboxed host API. |
| **Private repo** (RA-Q11) | Install requires backend GitHub access or vendoring the three files (Path B in the [install guide](install.md)). | The repo goes public, or a deploy target lacks GitHub auth. |
| **Fixtures carry real (non-secret) metadata** (RA-S5) | `test/fixtures/` and `.agents/research-fixtures/` contain conversation UUIDs, project names, and build-container paths — no credentials or PII. Safe while the repo is private. | The repo ever becomes public — scrub both fixture directories first. |
| **localStorage persistence** (RA-S6) | Poll interval + expanded card ids persist browser-locally, namespaced `agent-status::v1::<backend-id>`. No secrets; malformed values fall back to defaults. | Never — user-clearable by design. |
| **Polling load, bounded** (RA-S3) | Up to ~10 requests per tick in fallback mode; single-flight, hidden-tab pause, selectable 5/15/60/off. Approved product decision. | Chronic stale banners on the user's box — check server load first (RA-Q1). |

## Dev & test-harness debt

| Item | Detail | Revisit if… |
|---|---|---|
| **Dev-only npm deps** | vitest + jsdom are the only npm deps; the shipped app has zero runtime deps. Dev advisories were fixed (vitest 5.1.2, `npm audit` 0). | Any proposal to add a runtime dep is an architecture rework, not an ops change. Re-run `npm audit` when bumping vitest. |
| **No emoji font in headless chromium** | The visual-review capture environment has no colour emoji font, so emoji dots are verified via DOM textContent, not screenshot pixels. On the user's real machine, colour emoji render normally. | A future visual pass — verify emoji via DOM, not pixels (recorded in AGENTS.md). |
| **Greyscale chip luminance** (RA-V1) | Needs vs Stalled chips differ by Δ32/255 luminance in greyscale — modest, but chips are distinguishable by label text, and real machines render the colour emoji. | A colour-blindness report from the user. |
| **Repo badge tap target** (RA-7R) | The badge is 23px tall, 1px under the WCAG 2.5.8 AA 24px minimum; it sits inside the ≥36px card-toggle row and is a secondary convenience link. | An accessibility audit of the card header. |
| **Last-active line contrast** (RA-8R) | The dim token gives 4.39:1 contrast, marginally under AA 4.5:1 for 12px text; it is the standing design-system token used throughout v0.1.0. | A design-token change that lifts the token globally. |
| **Phone poll select width** (RA-V3) | The interval select is 91px on phones, not full-width as the design brief sketched. All checkable acceptance criteria pass; polish-level deviation. | A design-fidelity pass cares. |
| **Ask-row height** (RA-V4) | Needs-you rows with question text are taller (59px vs 40px base) — the question is a deliberate second full-width line. | Never — intended design. |

## Where the full records live

`.agents/qa.md`, `.agents/security.md`, `.agents/visual-review.md`, and
`.agents/ops.md` in the repository hold the complete finding tables with
evidence and dispositions.