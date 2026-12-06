# Architecture — agent-status (Agent Canvas App)

Stage: architect (kickoff-project pipeline). Date: 2026-12-06.
**Amended 2026-12-06 per review Blockings B1/B2 and risk RA7 (spec amendments
only, no redesign; see review.md §3): §5.1 ask mapping, §6.1 coordinator
normalization rule, §6.2 pagination dedup + cap accounting, §6.3 ask-tag
mapping. Amendment marks appear inline.**
Inputs: `.agents/research.md` (findings, R1–R7, Q1–Q6), `.agents/research-fixtures/`,
`.agents/review.md` (verdict PROCEED; amendments B1/B2, RA1–RA9),
canvas-extension-api skill (v1-contract, packaging-recipes, backend-safety,
acceptance-checklist, testing-and-installation, native-design).
No production code written. Hindsight bank `coding-agent::openhands-dashboard`
does not exist yet (search_pages → bank-not-found); no prior architecture
decisions to honour; first retain happens at hindsight stage.

Objective: a justified target-state architecture for the `agent-status` Canvas
Extension — a read-only sidebar page showing which agents need attention, with
a global summary bar and per-project expandable cards — meeting the brief's
hard constraints and resolving research open questions Q1–Q5 (Q6 is the
testing venue, answered in §10).

---

## 1. Architecture decision summary

| # | Decision | Choice | Rationale |
|---|---|---|---|
| D1 | Implementation path | Dependency-free hand-written browser ESM, no build step | Brief mandates no external deps, no build step; UI is simple DOM rendering; skill says "keep the first implementation small and dependency-free unless the requested UI clearly benefits from a framework" |
| D2 | Classification | ONE app-side canonical classifier from raw `execution_status` + tags, applied identically in both data modes (Q1) | Kills R1 taxonomy drift; server `attention` becomes a cross-check signal only |
| D3 | Data modes | Projects mode when `/api/projects` answers; fallback mode on 404 (projects flag off) | Verified live: router returns 404 when flag off; brief names this trigger |
| D4 | Fallback pagination | Cursor paging on `/api/conversations/search`, `limit=100`, `sort_order=UPDATED_AT_DESC`, page cap, client-side grouping by `tags.project` | No tags filter exists on the endpoint (verified); UPDATED_AT_DESC bounds staleness risk within the cap |
| D5 | Live updates | Polling only (no WS in host API 1): default 15 s, selectable 5/15/60/off, pause on `document.hidden`, single-flight refresh | Host API has no WebSocket; brief mandates the selectable set |
| D6 | Lifecycle | Per-mount generation counter + disposer chain; all state in closures, nothing module-level mutable | Host repeatedly mounts/disposes; module-level state would leak across activations (R5) |
| D7 | Project goal line | `description` when non-empty, else omit the line (Q2) | No `goal` field exists; coordinator-title derivation rejected as speculative |
| D8 | Coordinator rows | Included in project cards, flagged "Coordinator", counted in buckets (Q3) | Coordinator is a real agent with its own state; hiding it would undercount |
| D9 | Status mapping | `waiting_for_confirmation`→Needs you; `deleting`→Other (Q4) | Matches server's own mapping for the former; `deleting` is transient lifecycle noise |
| D10 | Projects-flag hint | Display-only text naming the toggle; app never PATCHes (Q5) | Read-only dashboard is a stated non-goal for mutations |
| D11 | Testing | Vitest + jsdom + host double per skill, fixtures from research | Skill's prescribed shape; Node 24 + npm 12 available here; DOM tests needed for lifecycle acceptance |
| D12 | Deep links | `<a href="/conversations/{id}">` plain anchors | Verified frontend route template; same-origin navigation, no origin construction |
| D13 | Styling | One scoped CSS string injected per mount, Canvas `--oh-*` tokens with literal fallbacks | native-design.md path for dependency-free apps; survives outside-Canvas rendering |
| D14 | Persistence | None. Poll interval + collapsed/expanded state in `localStorage`, namespaced `agent-status::v1::{backend.id}` | backend-safety.md namespacing rule; no backend writes at all |

## 2. System context

```
┌──────────────────────────── Agent Canvas frontend (host) ────────────────────────────┐
│  Canvas Extensions runtime                                                            │
│   • fetches extension.js text from owning backend, Blob-imports it as ESM             │
│   • calls activate(host); admits registerPage("status", mount)                        │
│   • mounts page at /extensions/agent-status/status; owns <main> landmark + scroll     │
│                                                                                       │
│  ┌─────────────────────────── agent-status app (this design) ─────────────────────┐   │
│  │ extension.js (single self-contained browser ESM)                               │   │
│  │   activate(host) ──► registerPage("status", mountStatus)                       │   │
│  │   mountStatus({container}) ──► controller (poll loop, state, render, cleanup)  │   │
│  │        │                                                                        │   │
│  │        └── host.agentServer.request({method:"GET", path:"/api/..."})           │   │
│  └────────────────────────────────────────────────────────────────────────────────┘   │
└───────────────────────────────────────────────────────────────────────────────────────┘
                    │ host.agentServer.request (host supplies origin + auth)
                    ▼
┌──────────── Agent Server (agent-server, e.g. 1.64.1 on user's tailnet box) ───────────┐
│  GET /api/projects                    → 200 {projects:[…]}  (projects flag ON)        │
│                                       → 404            (projects flag OFF)            │
│  GET /api/projects/{id}/conversations → {project_id, coordinator, conversations:[…]}  │
│  GET /api/conversations/search        → {items:[…], next_page_id}  (fallback mode)    │
│  GET /api/settings/experimental       → [{key:"projects", enabled:…}] (hint only)     │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

Trust model: enabled app code is trusted same-realm JS (v1-contract). The app
holds no credentials; every request goes through `host.agentServer.request`
with root-relative paths. The app performs **GET-only** requests — no
mutations anywhere (read-only dashboard).

## 3. Package layout and manifest

App package at the repository root (repo is dedicated to this one app; install
from `github:TheJamLabs/openhands-dashboard` with no `repo_path`):

```
openhands-dashboard/
├── canvas-extension.json      # manifest, schema_version 1
├── extension.js               # THE app: single self-contained browser ESM (checked in)
├── icon.svg                   # manifest icon (server-supported, SVG only)
├── README.md                  # install/enable instructions for the user
├── package.json               # dev-only: vitest + jsdom devDependencies, npm scripts
├── vitest.config.js           # environment: "jsdom"
├── test/
│   ├── host-double.js         # small behavior-oriented host double (per skill recipe)
│   ├── fixtures/              # copies of research fixtures + synthetic edge cases
│   │   ├── projects.json
│   │   ├── project-conversations.json
│   │   ├── conversations-search.json
│   │   ├── experimental.json
│   │   └── edge-cases.json    # malformed/empty/unknown-status variants
│   ├── classifier.test.js     # canonical classifier table, exhaustive
│   ├── fetch.test.js          # tolerant parsing, pagination, mode selection, errors
│   └── lifecycle.test.js      # mount/cleanup/remount/late-response/unsupported host
└── .agents/                   # pipeline artifacts (research, architecture, …)
```

`canvas-extension.json` (exact shape per brief + v1-contract):

```json
{
  "schema_version": 1,
  "name": "agent-status",
  "display_name": "Agent status",
  "version": "0.1.0",
  "description": "Read-only dashboard: which agents need your attention, globally and per project.",
  "icon": "icon.svg",
  "entrypoint": "extension.js",
  "contributes": {
    "pages": [
      { "id": "status", "title": "Agent status", "path": "/status", "nav_label": "Agent status" }
    ]
  }
}
```

Constraints honoured: name/ids/path kebab-case; entrypoint inside package root;
no `backend` key (browser-only); one page contribution; `icon` is `.svg`
(non-svg silently dropped per research §2.1).

## 4. Internal structure of `extension.js`

One file, but internally layered. No module-level mutable state — everything a
mount owns lives in closures created inside `mountStatus`, so two concurrent
activations (impossible in practice but defensive) and repeated mount/dispose
cycles cannot interfere.

```
extension.js
├── constants            BUCKETS, STATUS enums, POLL_INTERVALS, TAG keys, CSS string
├── classify(row)        canonical classifier (pure)                    §5
├── normalize            tolerant response parsing (pure)               §6
├── fetchData(host, opts)  mode detection + paging + assembly (async)   §6
├── createController(host, root)  state + poll loop + render + dispose  §7–§9
├── mountStatus({container})  build DOM skeleton, inject <style>, start controller
└── activate(host)       apiVersion check, registerPage, return disposer
```

Rationale for one file despite the layering: the host Blob-imports the
entrypoint, so relative imports cannot resolve to sibling files; the brief
forbids external chunks. Internal sectioning keeps it reviewable (~700–900
lines estimated).

## 5. Canonical state classifier (resolves Q1, Q4; mitigates R1)

**Decision D2.** The server's `attention` enum (`needs_you|asking|working|idle|
resolved`) maps `stuck`→`needs_you` and `error`→`needs_you`, while the brief
wants **Stalled** as its own bucket. Showing server groups in projects mode and
raw-derived groups in fallback mode would make the same server show different
numbers in the two modes (research R1). Therefore:

> **One app-side classifier, applied to raw `execution_status` (+ tag fields)
> in BOTH modes. Server `attention` is never used to compute buckets.** It is
> used only as a dev-mode cross-check and, for `ask` text enrichment of Needs
> you rows (the ask question text is shown verbatim on the row).

### 5.1 Classifier spec

Input: a normalized row `{ executionStatus, resolved, turn, ask }` where
`resolved ∈ {"user","auto",null}` (projects mode: field; fallback mode:
`tags.resolved`), `turn ∈ {"asking","finished",null}` (projects mode: field;
fallback: `tags.turn`), `ask ∈ {string|null}` (projects mode: field; fallback:
`tags.ask` — **Amended per review B1**: the `ask` tag exists in the SDK
(`sdk/conversation/types.py:51`, `ASK_TAG_KEY = "ask"`) and is returned by
`/api/conversations/search` in `stored.tags`; mapping in §6.3. Research §3.3
missed it because the live fixture happened to carry no `ask` tag; the server
source is authoritative).

Evaluation order is strict; first match wins:

| # | Condition (raw `execution_status` first) | Bucket | Rationale |
|---|---|---|---|
| 1 | `deleting` | **Other** | Transient lifecycle state; conversation is being removed (Q4 decision: not hidden, counted in Other so totals reconcile) |
| 2 | `running` | **Working** | Actively executing. (`starting`/`init` do not exist in 1.64.1; if a future version adds them, they map here defensively — see §5.3) |
| 3 | `stuck` | **Stalled** | Stuck detector fired; needs human look. Diverges from server (`needs_you`) by design — brief is authoritative. Server comment (event_service.py:2136) notes stuck is a heuristic that often fires mid-legitimate-work, which is exactly why it deserves its own bucket rather than merging into Needs you |
| 4 | `error` | **Stalled** | Run failed; needs human look. Same divergence-from-server note as `stuck` |
| 5 | `waiting_for_confirmation` | **Needs you** | Matches server mapping (Q4 decision) |
| 6 | `paused` | **Needs you** | Matches server. Server does not distinguish mid-task vs complete pause (research §3.2); all paused → Needs you |
| 7 | `finished` AND `turn === "asking"` AND `resolved` is null | **Needs you** | Agent asked a question and nobody answered; `ask` text shown on the row. (Server splits asking/resolved differently — see 5.2) |
| 8 | `finished` AND `resolved` ∈ {`user`,`auto`} | **Resolved** | Resolved tag set (tag removed when a new user message starts, per server comment) |
| 9 | `finished` (remaining: no `resolved`, no `turn==="asking"`) | **Idle** | Nothing ran to a question and nothing is resolved. Mirrors server: resolved (rule 8) wins over asking, asking (rule 7) wins over plain idle; what is left of `finished` is idle. The server's separate `asking` group is merged into Needs you by rule 7 (brief's taxonomy has no Asking bucket) |
| 10 | `idle` | **Idle** | Nothing runs, nothing waits |
| 11 | anything else (unknown status string, missing field, `starting`, `init`, …) | **Other** | Defensive catch-all; never crash on unknown enum values (R2) |

Bucket set: `needs_you`, `stalled`, `working`, `idle`, `resolved`, `other`.
Display order and labels (brief): **Needs you · Stalled · Working · Idle ·
Resolved · Other**.

### 5.2 Deliberate divergences from server `attention` (for reviewer)

| Case | Server attention | App bucket | Why |
|---|---|---|---|
| `stuck` | needs_you | **Stalled** | Brief wants Stalled distinct; stuck is heuristic-noisy, mixing it into Needs you buries real confirmations |
| `error` | needs_you | **Stalled** | Same rationale; error is a failure state, not a user-input request |
| `finished`+`turn=asking`+`resolved=auto/user` | resolved | **Resolved** | App follows server here (resolved wins) — rule 8 before 7 |
| `finished`+`turn=asking`+unresolved | asking | **Needs you** | App merges asking into Needs you (brief's 5-bucket taxonomy has no Asking bucket); `ask` text displayed |

Consequence the reviewer must weigh: the app's Needs you count will differ
from the server's `needs_you` count whenever stuck/error conversations exist.
This is intended (brief is the display spec) but must be stated in the README
so the user is not confused by the discrepancy.

### 5.3 Unknown/defensive statuses

`starting`, `init` (brief mentions them; absent from 1.64.1 enum): mapped to
**Working** via an explicit defensive branch placed before rule 11, so a future
agent-server that adds them degrades gracefully instead of inflating Other.
Any other unrecognized value → Other (rule 11). The classifier is a pure
function with an exhaustive unit test (every enum value + unknown strings +
null/undefined fields).

## 6. Data-fetch layer (tolerant parsing, pagination, mode selection)

### 6.1 Mode detection (per refresh cycle)

1. `GET /api/projects`
   - **200** → projects mode. Parse `{projects: [...]}` tolerantly: accept the
     array under `projects` (current) or, defensively, top-level array or
     `items` (R2). Each project: `{id, name, description,
     coordinator_conversation_id}`.
   - **404** → fallback mode (projects flag off; router raises 404 by design,
     research §3.5). Also treat 404 with a body mentioning projects as the
     canonical signal; any other 404 (e.g. Apps support missing → whole API
     absent) surfaces as an error state, not fallback mode.
   - other errors → error state (§8), retry on next poll.
2. Projects mode: for each project, `GET /api/projects/{id}/conversations`
   (parallel, `Promise.allSettled`; per-project failure degrades that card to
   an error row, not the whole page).
   **Amended per review RA7 — coordinator normalization rule:** the row set for
   a project is exactly `[coordinator (flagged isCoordinator=true)] +
   conversations[]`, each conversation counted exactly once. The coordinator is
   included only if its `id` is not already present in `conversations[]`
   (defensive: 1.64.1 returns it under `coordinator` alone, but a future server
   version that also lists it in `conversations[]` must not double-count).
   Mandatory test: coordinator id present in both keys → counted once.
3. Fallback mode: `GET /api/conversations/search` paged (§6.2), then group
   client-side by `tags.project` (§6.3).

Mode is re-probed every refresh cycle (cheap: one request) so turning the flag
on/off is picked up without remount; mode switch rebuilds the view.

### 6.2 Fallback pagination (resolves R3)

- `GET /api/conversations/search?limit=100&sort_order=UPDATED_AT_DESC`
  (limit max is 100 per openapi fixture; UPDATED_AT_DESC so the most-recently
  active conversations — the ones that matter for a status board — arrive
  first).
- Follow `next_page_id` cursor: `?limit=100&sort_order=UPDATED_AT_DESC&page_id=<next_page_id>`
  until `next_page_id` is null/absent **or** a page cap is reached.
- **Amended per review B2 — inclusive-cursor deduplication:** `page_id` is an
  *inclusive* cursor (`conversation_service.py:1346-1358`: the server resumes
  *at* the record whose hex equals `page_id`), so page N+1 re-includes the last
  item of page N. The fetch loop **dedupes by conversation `id` across pages
  with a `Set`** (reviewer-recommended option (b): simpler, and immune to
  future server-side semantics drift). Duplicate ids are dropped before
  classification and counting; a conversation must never be counted twice per
  page boundary.
- **Page cap (amended per review B2 accounting): ≤10 pages fetched, ≤1,000
  unique conversations** per refresh. On cap hit, set `truncated: true` in
  state and show a non-blocking notice ("showing the N most recently updated
  conversations", where **N is the unique count actually displayed** — not the
  raw fetched item count). This bounds worst-case polling cost (10
  requests/tick) while covering any realistic personal deployment; the live
  sample here has ~100 conversations total.
- Requests within one refresh are sequential (cursor depends on previous
  page); refreshes themselves are single-flight (§7.3).
- Tolerant item parsing: accept the list under `items` (current) or
  `conversations` (defensive); ignore `broken_items` except to count them into
  Other when non-empty (they are server-side parse failures; showing a count
  keeps totals honest).

### 6.3 Fallback grouping

- Group key: `tags.project` (hex project id). Conversations without a
  `project` tag → an "Unassigned" pseudo-project card (still classified and
  counted; the brief's global bar includes them).
- Project names in fallback mode: the projects API is unavailable by
  definition, so cards are titled by project id (truncated, monospace) —
  acceptable degradation; README notes that names require the flag.
- Coordinator detection in fallback mode: a conversation whose id matches
  another's `parent_conversation_id` chain is not reliably derivable; instead
  use the rule the server itself uses — the conversation tagged with the
  project whose `parent_conversation_id` is null and which has children, or
  simply: in fallback mode, **do not flag coordinators** (flagging is a
  projects-mode-only enrichment). Documented as a mode difference.
- Field mapping fallback→classifier: `resolved` ← `tags.resolved` (validated
  against `user|auto`), `turn` ← `tags.turn` (validated against
  `asking|finished`), `ask` ← `tags.ask` (**Amended per review B1**: string,
  validated non-empty, defensively length-capped for display, e.g. truncated
  with an ellipsis beyond ~200 chars; empty/whitespace → null). Tag keys the
  app reads: `project`, `turn`, `resolved`, `ask` (README lists all four plus
  the ignored `resolvenote`/`prs`/`automationid` as unused). Research §3.3's
  claim that `ask` is absent is corrected here — see §5.1 note.

### 6.4 Tolerant parsing rules (applies to every response; mitigates R2)

- Never trust one shape: every list is read via `pickArray(obj, ["projects"],
  fallback ["items"])`-style helpers; every field via existence+type checks.
- Unknown/missing `execution_status` → classifier rule 11 (Other), never throw.
- Responses are validated shallowly (arrays of objects with expected key
  types); malformed items are dropped and counted, not fatal.
- All parsing is pure functions over JSON — unit-testable without DOM.

## 7. State model and controller

### 7.1 State shape (one plain object per mount, in closure)

```js
{
  mode: "projects" | "fallback" | null,   // null until first probe
  status: "loading" | "ready" | "error",  // page-level
  error: { message, kind } | null,        // kind: "network"|"http"|"parse"
  projects: [ {                            // projects mode
    id, name, description,
    coordinator: row|null,
    members: [row],
    error: string|null                     // per-card degradation
  } ],
  unassigned: [row],                       // fallback mode: no project tag
  truncated: false,                        // fallback page cap hit
  lastUpdated: timestamp|null,
  pollMs: 15000,                           // user-selectable: 5000|15000|60000|0
  generation: 0                            // late-response guard (§9)
}
```

Row shape (normalized, both modes): `{ id, title, executionStatus, resolved,
turn, ask, bucket, updatedAt, isCoordinator, projectId }` — `bucket` computed
once by `classify()` at normalize time; render never re-classifies.

### 7.2 Derived view data

- Global bar: counts per bucket across all rows (all projects + unassigned).
- Per-project card: same counts for that project's rows; rows sorted by
  bucket priority (Needs you, Stalled, Working, Idle, Resolved, Other) then
  `updatedAt` desc.
- Counts are recomputed in one pass per refresh (O(n), n ≤ ~1,000) — no
  incremental aggregation needed at this scale.

### 7.3 Refresh loop

- `setTimeout`-based self-rescheduling loop (not `setInterval`): each tick
  awaits the full refresh, then schedules the next tick `pollMs` later. This
  makes overlap impossible without a flag and keeps cleanup trivial (one
  pending timeout handle).
- **Single-flight**: a refresh in progress suppresses the next tick (it
  reschedules instead of stacking). Manual "Refresh now" button reuses the
  same path; if a refresh is running, the button is disabled.
- **Hidden-tab pause**: `document.visibilitychange` listener — when hidden,
  the loop stops scheduling; when visible again, refresh immediately. Listener
  removed on dispose. (Research §4.6 optional item, adopted: it is cheap and
  cuts load on the user's tailnet box.)
- Poll interval select (5s/15s/60s/off) persisted to localStorage under
  `agent-status::v1::{backend.id}` (namespaced per backend-safety.md);
  default 15s. `off` stops the loop but keeps the manual Refresh button.
- `lastUpdated` shown in the header ("Updated 12:04:31 · every 15s").

## 8. Rendering strategy

Plain DOM, no framework, no `innerHTML` for data (textContent only —
backend-safety/native-design rule; titles and ask text are user/agent-authored
strings).

Structure per mount (Canvas owns the outer `<main>`; app adds no nested main,
no `h-screen`, no global background):

```
div.agent-status-root            (scoped root; all CSS under this class)
├── header: h1 "Agent status" + subtitle + controls
│     ├── refresh button
│     └── poll-interval <select> (5s/15s/60s/off)
├── global summary bar: six bucket chips (count + label), Needs you and
│     Stalled visually emphasized (danger/warning token colors)
├── [fallback mode] truncation notice (if capped)
├── [flag-off hint] when mode===fallback: display-only note naming
│     "Settings → Experimental features → Projects" and the API toggle
│     (PATCH /api/settings/experimental/projects {"enabled": true}) as text
│     only — the app never calls it (Q5/D10)
├── project cards (one per project, expandable <details>-like via button
│     + aria-expanded; expanded state in localStorage per project id)
│     ├── card header: name, description line (if non-empty, Q2/D7),
│     │     per-card bucket counts, coordinator badge
│     └── member list (when expanded): row = title (link to
│         /conversations/{id}), bucket chip, ask text (Needs you rows),
│         updated-at relative time
└── footer: lastUpdated + mode indicator ("projects API" / "fallback: tags")
```

State rendering:

- **Loading**: skeleton chips/cards, no flash of empty counts; first paint
  shows loading until first successful probe.
- **Empty**: projects mode with zero projects → "No projects yet" card;
  fallback with zero conversations → "No conversations found".
- **Error**: page-level error panel with the failed request kind + Retry
  button; per-project card errors degrade just that card.
- **Stale-on-error**: if a refresh fails but a previous good snapshot exists,
  keep showing the old data with a "last updated X ago — refresh failed"
  banner rather than blanking the page (personal dashboard; continuity beats
  strictness).
- Accessibility: bucket chips are `role="status"`-adjacent static text (not
  live regions — polling updates would spam screen readers; instead the
  summary bar is a labelled region the user can re-read); expand/collapse
  buttons are real `<button aria-expanded>`; links are real `<a href>`;
  focus-visible rings from host tokens; all interactive elements reachable
  by keyboard; phone layout: chips wrap, cards full-width, tap targets ≥36px.

Styling (D13): one CSS string constant, injected as `<style data-agent-status>`
per mount, removed on dispose. All selectors scoped under `.agent-status-root`.
Colors via Canvas tokens with literal fallbacks from native-design.md's token
map (`--oh-color-base`/#0B0E14, `--oh-surface-raised`/#2C313F,
`--oh-contrast`/#FFFFFF, `--oh-danger`/#E76A5E, `--oh-success`/#A5E75E, etc.).
Dark-theme-native (host is dark; fallbacks are dark values so the page is
legible even if tokens are absent). No gradients/glass; restrained density per
native-design.md.

## 9. Lifecycle and cleanup (resolves R5; acceptance-critical)

Per-mount ownership, nothing shared across mounts:

- `mountStatus({container})` creates a **generation counter** `gen` and a
  controller closure. Every async response handler checks
  `if (gen !== controller.generation || disposed) return;` before touching
  DOM or state — late responses after dispose/unmount are dropped (brief's
  airtight-lifecycle requirement; host may invoke the disposer immediately
  for async mounts resolving after disposal).
- Disposer chain (returned from mount, invoked by host on unmount/disable/
  backend-switch):
  1. `disposed = true`; `gen++` (invalidates all in-flight handlers).
  2. Clear the pending refresh timeout; remove visibilitychange listener.
  3. Remove injected `<style data-agent-status>` node.
  4. `container.replaceChildren()` (removes all app DOM; container itself is
     host-owned and reused).
- `activate(host)`:
  - `if (host.apiVersion !== "1") throw new Error("agent-status requires host API 1")`
    (clear unsupported state; loader surfaces it).
  - `const unregister = host.registerPage("status", mountStatus)`; return
    `unregister` (single contribution).
- Repeated activate/mount/dispose is therefore side-effect-free: no module
  state, no global listeners, no timers survive a dispose. Acceptance test:
  disable→re-enable twice with zero duplicate DOM nodes and zero surviving
  timers (brief criterion; tested in lifecycle.test.js with fake-timer
  justification recorded in-test).
- No WebSockets, no Workers, no iframes, no dynamic import(), no bare
  imports — validator-clean by construction.

## 10. Testing strategy (resolves Q6)

**Decision D11: Vitest + jsdom + host double**, per the skill's
testing-and-installation.md recipe. Justification over plain-node tests:
the acceptance criteria are DOM lifecycle behaviors (cleanup, remount, late
responses, unsupported host) that need a DOM and the real entrypoint; the
skill prescribes exactly this shape; Node 24 + npm 12 are present here so
`npm i -D vitest jsdom` works in this environment. Dev-only dependencies —
the shipped app remains dependency-free (they are not imported by
extension.js and never bundled).

Layers:

1. **Classifier unit tests** (`test/classifier.test.js`): exhaustive table —
   every `ConversationExecutionStatus` enum value, defensive `starting`/`init`,
   unknown strings, null fields, all resolved/turn combinations. Pure
   functions, no DOM.
2. **Fetch/parse tests** (`test/fetch.test.js`): host double whose `request`
   replays the research fixtures — projects mode happy path; 404→fallback
   switch; `items` vs `conversations` key tolerance; pagination loop with a
   two-page fixture and cap-hit truncation; malformed/empty responses;
   per-project allSettled degradation; exact request shapes asserted
   (root-relative paths, GET, limit=100, sort_order, page_id cursor).
3. **Lifecycle tests** (`test/lifecycle.test.js`): mount → assert DOM;
   dispose → assert container empty, style node gone, timers cleared
   (real timers where fast, fake timers with in-test justification);
   dispose-then-resolve → assert no DOM writes; double activate/mount/dispose
   → no duplicates; `apiVersion: "2"` host → activate throws.
4. **Static gate**: `node .../validate-extension.mjs <repo>` before every
   report (necessary, not sufficient).
5. **Browser smoke + screenshots** (QA/visual stages, per brief): install the
   package locally on this environment's Agent Canvas (1.64.1 has the Apps
   API + frontend runtime — research §1.2), enable, screenshot the page in
   loading/ready/empty/error states at desktop and phone widths; leave the
   user's tailnet install to the user.

Fixtures: trimmed live samples from `.agents/research-fixtures/` copied into
`test/fixtures/` (secrets already redacted) plus a synthetic
`edge-cases.json` (unknown statuses, empty arrays, missing keys, two-page
pagination).

**Amendments per review (mandatory test cases):**

- **B1**: `edge-cases.json` gains a conversation carrying `tags.ask` with
  `tags.turn="asking"` in fallback mode; a fetch test asserts the normalized
  row carries the ask text and a Needs-you row renders the question text in
  fallback mode.
- **B2**: a two-page pagination fixture whose pages overlap by exactly one
  item (inclusive-cursor semantics); a unit test asserts exact per-bucket
  counts with no double counting, and that the truncation notice reports the
  *unique* count.
- **RA7**: a fixture case where the coordinator id appears in both
  `coordinator` and `conversations[]`; test asserts it is counted exactly once.

## 11. Risks (updated) and mitigations

| Risk | Status after this design | Mitigation |
|---|---|---|
| R1 taxonomy drift | **Resolved by D2** — one classifier both modes; divergence from server documented in README (§5.2) | Reviewer/PM sign-off on the divergence table |
| R2 API shape variance | Mitigated — tolerant parsing (§6.4), defensive enum branches (§5.3), mode re-probe each cycle | Fixtures include malformed shapes; parse errors counted not fatal |
| R3 fallback pagination cost | Mitigated — UPDATED_AT_DESC + 10-page cap + truncation notice (§6.2); single-flight + hidden-pause cut tick cost | Cap is a named constant; reviewer may tune |
| R4 host API drift | Mitigated — strict apiVersion check with clear throw (§9) | Lifecycle test covers it |
| R5 lifecycle leaks | Mitigated — generation counter + disposer chain + zero module state (§9) | Dedicated lifecycle tests; acceptance criterion tested |
| R6 CSP/iframe on user's box | Unchanged (capture gap) — app uses only DOM APIs, inline style, fetch via host; no CSP-sensitive constructs expected | Manual install test on user's box is the verification; recorded as user-side step |
| R7 stuck semantics | Incorporated — stuck is heuristic-noisy (server's own comment), reinforcing its own Stalled bucket | §5.1 rule 3 rationale |
| New: user's agent-server version unknown | Field shapes assumed ≈1.64.1; tolerant parsing covers minor drift | README states tested-against version; fallback mode degrades gracefully |
| New: Needs-you count differs from server UI | Intended consequence of D2 | README explains; reviewer challenge point |

## 12. Alternatives considered (and why rejected)

1. **Show server `attention` groups verbatim in projects mode** (research Q1
   option A). Rejected: same server would show different numbers per mode
   (R1); loses the brief's Stalled bucket entirely.
2. **Hybrid: server attention when present, raw otherwise.** Rejected: worst
   of both — inconsistent counts, two code paths to test.
3. **Vite/TypeScript bundled build** (packaging-recipes path). Rejected:
   brief mandates no build step and no external deps; the UI is plain DOM
   rendering that does not benefit from a framework; hand-written ESM keeps
   the package auditable and the install trivial. If the UI grows
   substantially later, the bundler path is documented in the skill and the
   internal layering of extension.js maps cleanly onto modules.
4. **`setInterval` polling.** Rejected for self-rescheduling `setTimeout`
   loop: overlap impossible without flags, single pending handle to clear.
5. **Hiding `deleting` conversations entirely.** Rejected for Other-bucket
   counting: hidden rows make global totals not reconcile with the
   conversation list; Other is the honest home (Q4).
6. **Deriving project "goal" from coordinator conversation title** (Q2
   option B). Rejected: speculative — titles are auto-generated and often
   equal the project name; `description` is the field that exists for this
   purpose, and omitting an empty line is cleaner than showing a duplicate.
7. **Excluding coordinator conversations** (Q3 option B). Rejected: the
   coordinator is an agent with its own execution state; a stalled
   coordinator is exactly the kind of thing this dashboard exists to surface.
   Flagged, not hidden.
8. **App PATCHing the projects flag when it detects 404** (Q5 option B).
   Rejected: violates the read-only non-goal and the brief's hint-only
   requirement; also a mutation the trusted-code consent model should not
   encourage.
9. **WebSocket/SSE live updates.** Not available in host API 1 (v1-contract);
   polling is the only mechanism. Rejected any direct WS to the agent-server
   (backend-safety.md forbids it under host API 1).
10. **IndexedDB/OPFS caching of last snapshot.** Rejected for v1: adds
    persistence surface for no stated requirement; stale-on-error continuity
    (§8) covers the useful case in-memory. localStorage is used only for the
    two small user preferences (poll interval, expanded cards).

## 13. Handoff notes for reviewer / PM / designer

**User sign-off (2026-12-06):** the five product decisions below were put to
the user and confirmed as recommended — (1) Stalled stays separate from Needs
you (divergence table §5.2 approved, README must explain the count
difference); (2) fallback cap 1,000 conversations approved; (3) coordinators
included and counted, approved; (4) description-only goal line approved;
(5) polling 15s default with 5/15/60/off options and hidden-tab pause
approved. Reviewer may still challenge implementation, but these are settled
product decisions.

- **Reviewer challenge points**: (a) §5.2 divergence table — product call
  user-approved; review the implementation, not the decision. (b) 10-page
  fallback cap and UPDATED_AT_DESC ordering — cap value user-approved; review
  the paging implementation. (c) coordinator inclusion — user-approved; review
  counting correctness.
- **PM**: Q2 (description-only goal line) and Q3 (coordinator flagged) are
  user-confirmed; treat as requirements, not open questions.
- **Designer**: §8 structure + native-design.md token map are the constraints;
  bucket chip color semantics (Needs you = danger, Stalled = warning/danger-
  adjacent, Working = primary, Idle = muted, Resolved = success, Other = dim)
  need a visual pass; phone layout and keyboard flow are acceptance criteria.
- **Coder**: extension.js must stay dependency-free and validator-clean; the
  classifier and parsers are pure functions — keep them so; generation-counter
  pattern is non-negotiable.