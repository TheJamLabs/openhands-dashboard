# Review — agent-status architecture

Stage: reviewer (kickoff-project pipeline). Date: 2026-12-06.
Inputs: `.agents/research.md`, `.agents/architecture.md`, `.agents/research-fixtures/`,
canvas-extension-api skill (v1-contract, backend-safety, acceptance-checklist,
testing-and-installation, native-design, packaging-recipes), and the installed
agent-server 1.64.1 source (`conversation_router.py`, `conversation_service.py`,
`projects_router.py`, `models.py`, `sdk/conversation/types.py`).
Read-only stage: this file is the only artifact written.

---

## 1. Verdict

**PROCEED to product-manager, with two Blocking amendments to architecture.md
before the coder starts, and a set of carry-forward requirements below.**

The design is fundamentally sound. The brief's hard constraints (single
self-contained ESM, no deps, no build step, GET-only, polling-only, airtight
lifecycle, dark theme, phone-usable) are all honoured, the manifest conforms to
schema 1 / host API 1 as verified against the skill contract, and the
classification divergence (§5.2) is a user-approved product decision whose
*decision* I do not reopen. However, the fallback path — which is the mode the
app will actually run in most of the time on a personal deployment — contains
one factual error about the data it will receive and one pagination bug that
would silently undercount. Both are cheap to fix in the spec now and expensive
to discover in the field.

## 2. What I checked and found correct (no action needed)

- **Manifest & contract conformance.** `canvas-extension.json` in §3 matches
  v1-contract.md exactly: required fields present, kebab-case name/id/path,
  entrypoint inside package root, no `backend` key, one page contribution.
  `icon` is not in the skill's TS interface but is server-supported
  (research §2.1, `manifest.py:253-292`) — safe. `activate` returning the
  `registerPage` unregister matches the contract's single-contribution pattern.
- **Request hygiene.** All paths root-relative with exactly one `/`, GET-only,
  no origin construction, no credentials touched, no direct WebSocket —
  backend-safety.md compliant. The flag hint is display-only text (D10),
  correctly refusing the PATCH the brief says to avoid.
- **Lifecycle design (D6/§9).** Per-mount generation counter, disposer chain
  (disposed flag → gen++ → clear timeout → remove listener → remove style →
  replaceChildren), zero module-level mutable state, apiVersion throw. This
  matches the contract's "guard asynchronous requests against late state
  updates; clear intervals, listeners, DOM/style nodes" and the brief's
  disable→re-enable-twice acceptance criterion. The async-mount-resolves-after-
  disposal case is covered by the same gen check.
- **Poll loop (D5/§7.3).** Self-rescheduling `setTimeout` with await-before-
  schedule makes overlap structurally impossible; single pending handle makes
  dispose trivial; visibility pause + immediate refresh on visible is cheap and
  right for a tailnet box. localStorage namespaced by app+backend id per
  backend-safety.md.
- **Classifier internals (§5.1).** I traced the rule order against the server's
  own `_attention()` (`projects_router.py:460-476`): rule 7 (finished+asking+
  unresolved→Needs you) before rule 8 (finished+resolved→Resolved) is
  consistent with the server's resolved-wins-over-asking precedence for the
  *resolved* case, and the §5.2 divergence table accurately states where the
  app differs (stuck/error→Stalled vs server needs_you; asking merged into
  Needs you). The defensive `starting`/`init`→Working branch before the
  catch-all is a reasonable, tested degradation. `deleting`→Other keeps totals
  reconciling (rejected alternative #5 is the right call).
- **Testing plan (D11/§10).** Vitest+jsdom+host-double is the skill's
  prescribed shape; the three test files map to the acceptance checklist items
  (registrations, unsupported API, cleanup, stale-response suppression, exact
  request shape, malformed responses). Validator-as-gate-not-replacement is
  stated. Real-timers-preferred with in-test justification matches the recipe.
- **Alternatives section (§12)** shows real rejection reasoning, not
  strawmen. No overengineering detected: no framework, no bundler, no
  persistence layer beyond two preferences, no IndexedDB. Complexity budget is
  proportionate to a personal dashboard.

## 3. Findings

### Blocking

**B1 — Fallback mode: the `ask` tag EXISTS and the architecture says it doesn't;
classifier rule 7 is unreachable in fallback mode as specified.**
Evidence: §6.3 states "Tag keys per research §3.3 (`project`, `turn`,
`resolved`; `resolvenote`/`prs`/`automationid` unused)" and §5.1 maps
`ask ← absent (null)` in fallback mode. But the installed SDK defines
`ASK_TAG_KEY = "ask"` (`sdk/conversation/types.py:51`) — "Tag holding the
question a conversation's agent stopped on, in one short line, while `turn` is
`asking`" — and `projects_router.py:_conversation` reads it from the same
`stored.tags` dict that `/api/conversations/search` returns verbatim. Research
§3.3 simply missed it (its tag list came from a grep of projects_router
constants). Consequence: in fallback mode — the mode that runs whenever the
projects flag is off — the single most important row type (agent stopped on a
question) would render with no question text, and §8's "ask text (Needs you
rows)" promise silently fails. The live fixture happens not to show an `ask`
tag, which is why research missed it; the server source is authoritative.
**Required amendment:** add `ask` ← `tags.ask` (string, validated non-empty,
defensively length-capped for display) to the §6.3 field mapping; the
classifier is unchanged (it already consumes `ask`); add an `ask`-tag case to
`edge-cases.json` and a fetch test asserting the row renders the question text
in fallback mode. README should list all five tag keys the app reads.

**B2 — Fallback pagination: `page_id` is an inclusive cursor; the spec's
"follow next_page_id until null" double-counts one conversation per page.**
Evidence: `conversation_service.py:1346-1358` — the server resumes *at* the
record whose hex equals `page_id` (`start_index = i`, then iterates
`records[start_index:]`), and sets `next_page_id` to the conversation_id at
which the page filled. So page N+1 re-includes the last item of page N. The
architecture's §6.2 loop ("follow next_page_id until null/absent or cap")
would classify and count that conversation twice per page boundary — up to 9
duplicates at the 10-page cap — inflating Working/Idle/Resolved counts, which
is precisely the thing this dashboard exists to get right. (The fixture's
`next_page_id` "c1bd9532…" is not any item's id, consistent with inclusive
semantics: it is the first *unseen* record's id.)
**Required amendment:** §6.2 must specify deduplication — either (a) skip the
first item when `page_id` was sent (inclusive-cursor handling), or (b) dedupe
by `id` across pages with a `Set` (simpler, also immune to future
server-side semantics drift; recommended). Add a two-page fixture whose pages
overlap by one item and a unit test asserting exact per-bucket counts with no
double counting. The cap accounting (items vs pages) should be stated as
"≤10 pages fetched, ≤1,000 unique conversations".

### Risk-accepted (record, do not re-open)

**RA1 — Fallback mode shows project ids, not names, and never flags
coordinators.** Two user-visible degradations in one mode. Names: the projects
API is 404 by definition in fallback mode, so no name source exists; id-titled
cards with a README note is the honest minimum. Coordinators: §6.3's decision
to not flag them is defensible, but note the derivable rule the spec dismisses
as "not reliably derivable": search items carry both `parent_conversation_id`
and `sub_conversation_ids` (fixture confirms), so "tagged with project AND has
≥1 sub_conversation_id AND parent_conversation_id is null" identifies the
coordinator in nearly all real topologies. Risk-accepted for v1 (mode
difference is documented); PM should keep the README's mode-differences table
honest about it. If the user ever runs flag-off, this is the first upgrade.

**RA2 — `broken_items` counted into Other.** §6.2 counts them into Other "to
keep totals honest". Verified shape (`models.py:410-416`): broken items have
`id`, `tags`, `reason` but **no `execution_status`** — they cannot be
classified, only counted. That is acceptable and matches rule 11, but the
notice/tooltip should say these are unparseable conversations, not "other
activity", so the user doesn't hunt for them. One-line README addition.

**RA3 — Mode re-probe every cycle = 1 extra request per tick even in projects
mode.** At 5s that's 12 req/min of pure probing. Cheap on a local box, and the
re-probe buys flag toggling without remount. Accepted; if load ever matters,
the probe can back off to every Nth tick — a named constant, not a redesign.

**RA4 — Stale-on-error banner vs error panel.** §8 specifies both (page-level
error panel when no prior snapshot; stale banner when one exists). The
transition rules are fine but the PM must write the acceptance criteria for
both states explicitly (including: first-load 404-on-projects → fallback is
NOT an error; first-load network failure → error panel with Retry).

**RA5 — User's deployment version unknown (research capture gap, carried).**
Tolerant parsing covers minor drift; README must state "tested against
agent-server 1.64.1". The user's box is :4180 behind their own stack; the QA
stage's live smoke runs against this environment's 1.64.1 stack only. Accepted
per brief (user does final install themselves).

**RA6 — R6 CSP on the user's box remains a capture gap.** The app uses no
CSP-sensitive constructs (inline `<style>` node, textContent, no eval, no
dynamic import). If the user's deployment turns out to block inline styles,
the fix is a `<link>`-free CSSOM `insertRule` path — a coder-level fallback,
not an architecture change. Accepted; record in QA notes.

**RA7 — Coordinator double-count semantics.** D8 counts the coordinator in
buckets. In projects mode the coordinator is returned separately by the server
and also appears in `conversations`? — verified it does NOT: the fixture shows
coordinator returned once, under `coordinator`, and members under
`conversations` without it. The architecture must therefore state the
normalization rule explicitly: **row set = [coordinator (flagged)] +
conversations[]**, exactly once each. If the coder naively concatenates and a
future server version includes the coordinator in both keys, counts inflate.
One line in §6.1 + one test (coordinator id present in both keys → counted
once). This borders on Blocking but is a one-line spec clarification with an
obvious fix; classified risk-accepted with a mandatory test.

**RA8 — Vitest dev-dependency in a "no external deps" repo.** The brief's
no-deps constraint is about the shipped artifact; devDependencies in
package.json are standard and the skill's own recipe uses them. The
validator, Blob import, and runtime never see them. Accepted, but README must
state that `npm install` is a contributor/QA step only, and the install-from-
GitHub flow must not require it (it doesn't — install fetches only the
entrypoint + manifest).

**RA9 — Estimated 700–900-line single file.** Acceptable per the Blob-import
constraint (relative imports cannot resolve); the internal sectioning in §4 is
the right mitigation. No action.

## 4. Requirements the product-manager must not miss

Carried from research/architecture as settled, plus what this review adds:

1. **B1 fix is a requirement, not a nicety**: fallback rows must read and
   display `tags.ask` when `turn=asking`; acceptance criterion: a Needs-you row
   in fallback mode shows the question text.
2. **B2 fix is a requirement**: pagination dedup with a test proving exact
   bucket counts on overlapping pages; truncation notice wording "showing the
   N most recently updated conversations" where N is the *unique* count.
3. The five-bucket display taxonomy + Other, display order, and the §5.2
   divergence explanation in README (user-approved; PM writes the user-facing
   copy, not the rationale archaeology).
4. Both error states (RA4) with explicit acceptance criteria; per-card
   degradation in projects mode.
5. Mode-differences table for README (names, coordinator flag, ask text —
   ask text is NOT a difference after B1; remove it from any such table).
6. Coordinator counted exactly once (RA7) as an acceptance criterion.
7. Poll controls: 5/15/60/off, default 15s, hidden-tab pause, manual refresh,
   `lastUpdated` display — all user-approved (architecture §13).
8. Phone layout, keyboard flow, tap targets ≥36px, no live-region spam
   (accessibility notes in §8) are acceptance criteria per the brief.
9. Install/enable is done by the user; QA stage installs locally on this
   environment's stack and records the manual lifecycle (install→enable→
   routes→reload→disable→re-enable) per acceptance-checklist.md; the repo's
   README must carry the same instructions for the user's box.
10. `broken_items` wording (RA2) and "tested against 1.64.1" (RA5) in README.

## 5. Handoff

- **Lead**: the two Blockings are spec amendments to `.agents/architecture.md`
  (§6.2, §6.3, §5.1 input note) plus two new test cases. They do not require a
  full architect→reviewer re-run; a targeted amendment pass is sufficient. If
  the lead prefers process purity, rerun architect with this file as input —
  the amendments are fully specified above.
- **Hindsight**: bank `coding-agent::openhands-dashboard` does not exist yet
  (confirmed by research/architecture stages); first retain happens at the
  hindsight stage per the pipeline. No prior review findings to reconcile.