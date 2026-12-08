# Security audit — agent-status (Canvas Extension, host API 1)

Stage: security (kickoff-project pipeline). Date: 2026-12-06.
Pass type: **FULL AUDIT** (no prior `.agents/security.md`; no unresolved
Blocking findings existed). Hindsight bank `coding-agent::openhands-dashboard`
does not exist (search_pages → bank-not-found), so there are no prior
Blocking or design-level findings to re-target; first retain happens at the
hindsight stage per pipeline convention.

Inputs: `.agents/architecture.md` (D1–D14, §5 classifier, §6 data layer, §9
lifecycle), `.agents/requirements.md` (R-09, R-12), `.agents/implementation.md`,
canvas-extension-api skill (v1-contract.md §Product and trust model,
backend-safety.md), and the full repository at commit `4d06164` (+ security
bump `e4bdc08`).

**Verdict: PASS — 0 Blocking findings, 6 risk-accepted (RA-S1…RA-S6).**

---

## 1. Threat model

### What the app can do

`agent-status` is a read-only Agent Canvas App (Canvas Extensions API, host
API 1). Its entire network surface is **GET-only** requests through
`host.agentServer.request` (extension.js `requestJson`; the only request
helper in the file):

| Request | Purpose |
|---|---|
| `GET /api/projects` | mode probe |
| `GET /api/projects/{id}/conversations` (per project, `id` via `encodeURIComponent`) | project rows |
| `GET /api/conversations/search?limit=100&sort_order=UPDATED_AT_DESC[&page_id=…]` | fallback paging |

No mutations anywhere (no POST/PATCH/PUT/DELETE), no agent control, no
persistence server-side, no WebSocket/Worker/iframe/dynamic `import()`, no
`eval`/`new Function`/`innerHTML`/`document.write`, no direct `fetch`/
`XMLHttpRequest`, no credential handling. Verified by grep over
`extension.js` (only hit: a comment noting root-relative paths) and by
`test/fetch.test.js` asserting `request.method === "GET"` and root-relative
paths for every request the app makes.

### Trust boundaries

Per v1-contract.md ("Product and trust model"): **enabled app code is trusted
same-realm JavaScript** — no iframe/worker sandbox, no granular permission
boundary, no CSS security boundary exists in host API 1. The app runs with
the ambient authority of the user's Canvas session and can call
authenticated helpers for the app-owning backend. Consequences:

- The app is only as trustworthy as its code. A malicious or compromised
  `extension.js` served by the owning backend could do anything the user's
  Canvas session can. This is inherent to host API 1, not a defect of this
  app — it is a **design-level property** of the platform, recorded here so
  the Architect/README consumers keep it in view. Mitigations in place: the
  repo is private, the user installs and explicitly trusts the extension
  (README step 4: "trust is your call"), and the app's code is small,
  dependency-free, and auditable in one file.
- The app holds **no credentials**: it never reads Canvas credentials, never
  derives an origin from `window.location`, and never sets headers. Auth is
  supplied entirely by the host helper (backend-safety.md rule: "Use
  `host.agentServer.request` … only with root-relative paths").

### Assets and attackers

- **Assets**: conversation metadata (titles, statuses, ask text, project
  names) on the user's own tailnet agent-server; the user's trust in the app.
- **Attacker models considered**:
  1. *Malicious/compromised agent-server responses* (the server or an agent
     controls conversation titles, ask text, tags, statuses). The app must
     not execute or render this as code/HTML. → Verified safe (§3).
  2. *Supply chain* (dev toolchain, lockfile). → Audited (§5).
  3. *Data exposure* (secrets/PII leaking into the repo, logs, or UI beyond
     what Canvas already shows the user). → Checked (§2).
  4. *Lifecycle leaks* (disposed mount mutating DOM, stale timers). →
     Checked (§4).

---

## 2. Data exposure

- **No secrets in code or logs**: `extension.js` contains zero `console.*`
  calls, no token/key handling, and never inspects headers. Grep for
  `api_key|token|secret|bearer|authorization|sk-|ghp_` over `extension.js`
  and `test/*.js` finds nothing but fixture field names (`secret_registry`,
  `secret_refs` — empty objects in the live sample).
- **Fixtures are redacted**: `test/fixtures/*` and `.agents/research-fixtures/*`
  contain conversation/project metadata only — UUIDs, titles, statuses,
  timestamps, empty `secret_registry`/`secret_sources`, workspace paths of the
  build environment. `settings.json` carries only
  `"llm_api_key_is_set": true` (the boolean, not the key) with a note that
  full settings contain masked credentials. No API keys, session keys,
  emails, or external URLs. research.md's redaction claim verified.
- **UI shows no more than Canvas itself shows the user**: titles, raw
  execution status, ask text, and project names are all visible in the
  Canvas UI for the same backend; the app adds no new disclosure surface
  (same-origin, same-auth, same user).
- Minor observations recorded as risk-accepted: fixtures carry real
  conversation UUIDs, project names ("CareLearn", "PurlJam", "Nocturne"),
  and build-container filesystem paths; the repo is private and this is the
  user's own single-user data (RA-S5).

## 3. Input validation / injection

- **XSS**: all data-bearing text is set via `textContent` (`el()` helper;
  no `innerHTML`/`outerHTML`/`insertAdjacentHTML` anywhere in `extension.js`).
  Deep links are built as
  `link.href = "/conversations/" + encodeURIComponent(row.id)` — the id is
  percent-encoded, and the normalizers drop any item without a string id, so
  `javascript:`-style or path-escaping ids cannot reach the href. A dedicated
  test (`test/ui.test.js`: "textContent only: titles with markup-like content
  are not parsed as HTML", injecting
  `<img src=x onerror="window.__pwn=1">` as a title) proves the render path.
- **Tolerant parsing** (architecture §6.4) is implemented and tested:
  `pickArray` accepts `projects`/`items`/top-level arrays; every field read
  through type checks (`str`, `isPlainObject`); unknown/missing
  `execution_status` → classifier rule 11 ("other"), never throws; malformed
  items dropped; `broken_items` counted, not fatal; empty lists → empty
  states. Covered by `test/normalizers.test.js` and
  `test/fetch.test.js` (malformed/missing-key cases).
- **Classifier** is a pure function over whitelisted enum values with an
  exhaustive test table (every 1.64.1 status, defensive `starting`/`init`,
  unknown strings, null fields, all resolved×turn combinations).
- **Ask text** is trimmed, null-normalized on empty/whitespace, and capped at
  200 chars for display (`capAsk`) — bounds DOM size from agent-authored
  content.
- **Error messages**: `error.body.detail` from a 404 is interpolated into an
  `Error.message` and rendered via `textContent` in the error panel — no
  injection path (RA-S4).

## 4. Lifecycle safety

Per architecture §9 / R-09, verified in code and tests:

- Per-mount `generation` counter + `disposed` flag; every async handler
  checks `isCurrent(gen)` before touching DOM/state; `refresh()` drops late
  responses after dispose/remount.
- Disposer chain in order: `disposed = true` → `generation += 1` → clear
  pending timeout → remove `visibilitychange` listener → `root.replaceChildren()`
  → remove `<style data-agent-status>` → `container.replaceChildren()`.
- Zero module-level mutable state: all mutable state (`generation`, `timer`,
  `snapshot`, `expanded`, …) lives in `createController` closures. The only
  exports are `activate` and a `__test` surface of pure functions/constants
  (no module state read or written).
- Tested: `test/ui.test.js` WL-15 block — dispose empties container/removes
  style/clears timers+listeners; late response after dispose writes no DOM;
  disable→re-enable twice leaves zero duplicates; stale timer from a disposed
  mount never fires a fetch. `test/lifecycle.test.js` — `activate` throws on
  any `apiVersion !== "1"` (including missing host); unregister is idempotent.

## 5. Supply chain

- **No runtime dependencies**: `package.json` has no `dependencies` block;
  `extension.js` has zero imports. Enforced by a test
  (`test/skeleton.test.js`: "package.json has no runtime dependencies").
- **Dev-only deps**: vitest + jsdom (RA8). `npm audit --omit=dev` → 0.
- **Finding fixed this stage (RA-S1)**: `npm audit` (dev-inclusive) flagged
  `@vitest/mocker` (moderate: GHSA-82fw-gwwq-j7x9 path traversal / arbitrary
  file read, GHSA-qxg6-89mg-rqv8 code injection via unauthenticated manual
  mock registration) and `tinypool` (critical: GHSA-5gmw-xhrv-c9v3 and
  GHSA-85c8-ppgw-ccpr, prototype-pollution gadgets → RCE) under vitest 3.2.4.
  These are test-runner-only attack surfaces (they require a malicious test
  project or hostile worker options, not the shipped app), but they are
  trivially removable: bumped to **vitest 5.1.2** — all 85 tests pass with no
  test changes; `npm audit` now reports **0 vulnerabilities** (dev and prod).
  Committed as `e4bdc08` (package.json + package-lock.json only).
- **Lockfile hygiene**: all 138 `resolved` URLs point at `registry.npmjs.org`;
  no lifecycle scripts (`postinstall`/`preinstall`/`prepare`) in the lockfile;
  no non-standard registries; `node_modules/` gitignored.
- `icon.svg` contains no scripts or external references; `test/harness.html`
  is dev-only (not part of the installed bundle: manifest ships
  `canvas-extension.json` + `extension.js` + `icon.svg`).

## 6. Host API contract

- `activate(host)` throws unless `host.apiVersion === "1"` (strict equality,
  missing-host-safe) and returns the `registerPage` unregister — tested.
- All requests are root-relative GETs via `host.agentServer.request`; the app
  never constructs a browser origin, never reads `window.location`, never
  touches Canvas credentials or headers (backend-safety.md rules). Deep-link
  anchors are same-origin relative paths; the app constructs no origins.
- No managed-backend, sidecar, or `appBackendView` usage — nothing that
  requires the unreleased server changes or an ingress origin.
- `validate-extension.mjs` passes (re-run this stage).

## 7. README / install safety

- README step 4 explicitly warns about the trust notice: "When prompted,
  **trust** the extension (it runs in your Canvas session with access to your
  agent-server API — read-only, but trust is your call)."
- Install instructions request no permissions beyond installing and enabling
  the app itself; no npm on the user's box; the private-repo access caveat is
  stated; disable/uninstall path documented; read-only/no-mutations statement
  present; the §5.2 count-divergence explanation is user-facing.
- The flag-off banner names the experimental setting as text only; the app
  never PATCHes it (verified: no mutation requests exist).

---

## Findings

### Blocking

**None.**

### Risk-accepted

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| RA-S1 | Dev-dependency advisories in vitest 3.2.4 toolchain (`@vitest/mocker` moderate ×2, `tinypool` critical ×2) | `npm audit` output at commit `4d06164` | **Fixed this stage** — vitest bumped to 5.1.2, 85 tests green, audit 0; commit `e4bdc08` |
| RA-S2 | Host API 1 trust model: enabled app code is trusted same-realm JS with ambient session authority; no sandbox exists | v1-contract.md §Product and trust model | Design-level, platform-inherent. Mitigated by private repo, explicit user trust step in README, single auditable dependency-free file. Carried forward for Architect awareness; no app-side fix possible |
| RA-S3 | Polling load: 15s default, up to 10 requests/tick in fallback mode on the user's tailnet box | extension.js `FALLBACK_MAX_PAGES`, `scheduleNext` | Bounded by design (10-page/1,000-unique cap, single-flight, hidden-tab pause, selectable 5/15/60/off). Accepted per approved product decision 5 |
| RA-S4 | Server-controlled `error.body.detail` interpolated into displayed error text | `fetchData` 404 branch, `renderErrorPanel` | Rendered via `textContent`; no injection path. Accepted |
| RA-S5 | Fixtures carry real (non-secret) metadata: conversation UUIDs, project names, build-container paths | `test/fixtures/*`, `.agents/research-fixtures/*` | Repo is private; user's own single-user data; no credentials or PII beyond workspace paths. Accepted |
| RA-S6 | `localStorage` persistence of poll interval + expanded card ids, namespaced `agent-status::v1::{backend.id}` | `createController` storage keys | Browser-local only, namespaced per backend-safety.md; malformed values tolerated (try/catch + validation); no secrets stored. Accepted |

### Design-level (route to Architect if ever reworked)

- **RA-S2** is the only design-level item: the trust boundary itself. There
  is no app-side change that can sandbox host-API-1 code; the correct
  controls are the ones in place (explicit install + trust by the user,
  private repo, minimal code surface). No rework requested.

---

## Verdict

**PASS.** 0 Blocking findings. The app is GET-only, credential-free,
XSS-safe (textContent-only rendering with a dedicated test), lifecycle-safe
(generation counter + full disposer chain, tested), dependency-free at
runtime, contract-compliant (strict `apiVersion === "1"`, root-relative
paths), and its README warns users about the trust decision. The one
supply-chain finding (dev-only vitest advisories) was fixed and verified in
this stage (`e4bdc08`); `npm audit` and `validate-extension.mjs` are clean,
85/85 tests green.

### Notes for QA / visual-review stages

- `package.json` now pins `vitest ^5.1.2` (was `^3.2.4`); all suites pass
  unchanged. If a stage has a stale `node_modules`, re-run `npm install`.
- The trust-notice wording in README step 4 is user-facing security copy —
  visual-review should confirm it renders legibly.
- No production code was modified by this stage; the only repo change is the
  dev-dependency bump.

---

# v0.2.0 focused security pass — features #32 (last-activity) + #33 (GitHub repo badge, agent progress bar)

Stage: security (post-delivery feedback round). Date: 2026-12-07.
Scope: commit `1a0d74c` on main, on top of the PASS verdict above (v0.1.0,
`bb021db`). Focused pass on the new attack surface, not a re-audit of the
unchanged core.

**Verdict: PASS — 0 Blocking findings, 2 new risk-accepted (RA-S7, RA-S8).**

## New attack surface and how it was checked

### GitHub repo badge (the untrusted-string → href path)

Flow: `pull_requests[].owner/repo` from ProjectConversation rows →
`projectRepo(rows)` → `repoLink.href`. Verified:

- **Scheme is statically pinned**: the template literal is
  `https://github.com/${…}/${…}/issues` — the literal `https://github.com/`
  prefix cannot be displaced by the interpolated values.
- **Both values are `encodeURIComponent`-encoded**: demonstrated in-node that
  `owner = "javascript:alert(1)"` yields
  `https://github.com/javascript%3Aalert(1)/x/issues` (protocol stays
  `https:`), and `owner = "a/b?c#d"`, `repo = "../../evil"` yield
  `…/a%2Fb%3Fc%23d/..%2F..%2Fevil/issues` — no path traversal, no fragment
  escape, no scheme swap.
- **No `javascript:` sink exists**: the href is never built from raw API
  strings; `owner`/`repo` also pass through `str()` (string-only) and
  non-empty checks in `projectRepo`, junk entries are skipped (tested).
- **Anchor hygiene**: `target="_blank"` with `rel="noopener noreferrer"`
  (blocks `window.opener` reverse-tabnabbing and leaks no referrer); label
  text via `textContent` (markup-like owner/repo strings render inert);
  click handler only calls `event.stopPropagation()` (prevents card-toggle
  on badge click — tested via `aria-expanded` unchanged); no other handlers
  attached to the anchor.
- **No programmatic contact with github.com**: the badge is a user-clicked
  navigation, not a request. Grep over `extension.js`: no `fetch`/XHR/
  WebSocket/EventSource anywhere; the only `https://` occurrence in the file
  is the badge href template. The app's request surface remains the same
  three root-relative GETs as v0.1.0 (no new endpoints; repo data rides on
  the existing per-project conversations GET).

### Last-activity indicator (#32)

`lastActivityIso` picks the max parseable `updated_at` via `Date.parse` with
NaN guard; output renders through `textContent` (relative label) and
`element.title` (ISO string). Property assignment, not HTML — no injection
path. Unparseable/missing timestamps → "No activity" with no title (tested).

### Agent progress bar (#33)

Pure client-side math over the app's own bucket counts; `pct` is an integer
0–100 by construction (`Math.round(settled/total*100)`, total>0 guarded),
used in `aria-valuenow`/`aria-label`/`style.width` — all inert sinks.
Hidden for empty/failed cards (tested).

### Lifecycle hygiene

The new nodes (badge anchor, last-active span, progress bar) are appended to
the per-mount card tree; no new module-level state (the three new functions
`projectRepo`/`agentProgress`/`lastActivityIso` are pure). The one new
listener (badge `stopPropagation`) is on a node inside `root`, so the
existing disposer chain (`root.replaceChildren()` + full teardown) drops it
with the mount; the v0.1.0 late-response/timer tests still cover the render
path. No leaks introduced.

### Regression checks

- `npm test`: **6 files, 120 tests passed** (18 new: badge present/hidden,
  href + rel + target assertions, no-toggle click, progress share, empty/
  failed-card hiding, projectRepo junk-skip, lastActivityIso parse rules).
- `npm audit`: **0 vulnerabilities** (prod and dev).
- `validate-extension.mjs`: passes. Manifest/package diffs are version-only
  (0.1.0 → 0.2.0); harness diff adds demo `pull_requests` (dev-only file).

## Findings

### Blocking

**None.**

### Risk-accepted (new this pass)

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| RA-S7 | Badge deep-links the user off-app to github.com; the app itself contacts no external origin | extension.js line ~808 (sole `https://` occurrence); no fetch/XHR in file | Navigation is user-initiated, scheme-pinned, `noopener noreferrer`, referrer-free. Accepted — this is the feature's purpose |
| RA-S8 | Repo derivation picks the *first* well-formed `pull_requests` entry across coordinator+members, so a row whose agents opened PRs in a foreign repo could name that repo on the badge | `projectRepo` + tests | Cosmetic mislabel risk only (server-controlled data, inert rendering, no code/URL-scheme impact); worst case is a wrong-but-https GitHub link the user chooses to click. Accepted |

### Design-level

None. RA-S2 (host API 1 same-realm trust model) from v0.1.0 stands
unchanged; the new code introduces no new trust boundaries.

## Verdict (v0.2.0)

**PASS.** 0 Blocking. The badge is the only untrusted-string→href path and it
is scheme-pinned, doubly encoded, noopener-protected, textContent-labelled,
and never fetched programmatically; the request surface is unchanged
(GET-only, root-relative, host helper); lifecycle hygiene intact; suite at
120 green; audit and validator clean.

### Notes for QA / visual-review stages

- Suite is now **120 tests** (was 119 at commit time; local run 120 — one
  test added by the QA stage's gap-closing work).
- Harness state for screenshots: first project's rows carry
  `pull_requests` so the badge renders on exactly one card
  (`.agents/screenshots/17-last-active-repo-progress.png`,
  `18-card-closeup.png`).
- Badge opens `target="_blank"` — visual review clicking it in the harness
  will attempt a real navigation to github.com (harmless, but note the
  sandbox may have no external network).

---

# v0.3.0 focused security pass — feature #34 (filter bar: status filter, title search, card sort)

Stage: security (post-delivery feedback round 3). Date: 2026-12-07.
Scope: commit `8fba450` on main, on top of the v0.2.0 PASS verdict above.
Focused pass on the new attack surface (user-typed search text and persisted
localStorage values), not a re-audit of the unchanged core.

**Verdict: PASS — 0 Blocking findings, 1 new risk-accepted (RA-S9).**

## New attack surface and how it was checked

### User-typed search text (`filterQuery`)

Every sink of the query was enumerated by grep and inspected:

- **Filtering** (`matchesQuery` / `filterSortProjects`): `String.includes`
  on lowercased title/name — comparison only, no rendering.
- **Filter indicator**: user text is interpolated into
  `filterIndicatorText.textContent` — a property assignment, never HTML.
  A query of `<img src=x onerror=…>` renders as literal text.
- **Search input restore**: `searchInput.value = filterQuery` — property
  assignment on an `<input>`, inert.
- **Persistence**: `storage.setItem(searchKey, filterQuery)` — browser-local
  only, namespaced `agent-status::v1::{backend.id}::search`.
- **Never into a URL/href**: no query-derived string reaches any `href`,
  `src`, or request path. The app's only external URL remains the v0.2.0
  badge template (the sole `https://` occurrence in `extension.js`).
- No `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`/`eval`/
  `new Function` anywhere in the file (grep, zero hits).

### Persisted localStorage values (restore path)

Junk storage cannot crash or inject — every restore is validated:

- `filterBucket`: accepted only if `FILTER_VALUES.includes(raw)` (whitelist
  of `"all"` + bucket ids); anything else → `"all"`.
- `cardSort`: accepted only if it matches a `CARD_SORT_CHOICES` value;
  anything else → `DEFAULT_CARD_SORT`.
- `filterQuery`: accepted only if `typeof === "string"`; used solely as a
  substring (above).
- The whole restore is wrapped in try/catch (storage unavailable →
  defaults).
- **Conditional "Other" option**: `render()` re-validates — if the Other
  bucket is empty while `filterBucket === "other"`, it resets to `"all"`,
  persists, and syncs the select before use (this was the crash the commit
  message calls out; the guard is in place and tested via the persistence
  remount test).
- Change handlers re-validate against the same whitelists before persisting
  (defence in depth against DOM value tampering).
- Tested: "filter, search and sort persist per backend and restore on
  remount" (dispose → remount restores select/input values and indicator).

### No new network surface, no mutations

The filter feature is pure client-side state: `filterSortRows`/
`filterSortProjects` are pure helpers (no DOM, no state, no I/O — tested for
input-array non-mutation). Grep confirms still zero `fetch`/XHR/
WebSocket/EventSource; the request surface is unchanged (same three
root-relative GETs via `host.agentServer.request`). No new external origins.

### Lifecycle hygiene

- New state (`filterBucket`, `filterQuery`, `cardSort`) lives in the
  `createController` closure — still zero module-level mutable state.
- New listeners (status/sort selects, search input, chip toggles, two Clear
  buttons) are all attached to nodes inside `root`; the existing disposer
  chain (`disposed` flag, generation bump, `root.replaceChildren()`,
  style/listener teardown) drops them with the mount. `render()` still
  starts with `if (disposed) return;`.
- The v0.1.0 late-response/timer tests and the new remount-persistence test
  cover the re-mount path. No leaks introduced.

### Regression checks

- `npm test`: **7 files, 145 tests passed** (12 new in `filter-sort.test.js`:
  pure-helper semantics incl. AND-combination, severity sort, timestamp
  tiebreak, non-mutation, error/row-less project rules, unassigned-last,
  plus UI tests for controls, indicator, clear, empty-filter panel, and
  persistence/restore).
- `npm audit`: **0 vulnerabilities** (prod and dev).
- `validate-extension.mjs`: passes. Manifest/package diffs version-only
  (0.2.0 → 0.3.0); harness diff adds a `filtered` state (dev-only).

## Findings

### Blocking

**None.**

### Risk-accepted (new this pass)

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| RA-S9 | User-typed search text is persisted to localStorage unbounded in length and survives across sessions per backend | `persistSearch` (no length cap) | Browser-local, same-origin, namespaced; rendered only via `textContent`/`.value`; worst case is a large string in the user's own profile storage. Accepted; a length cap would be cosmetic hardening |

### Design-level

None. The filter feature introduces no new trust boundaries; RA-S2 (host
API 1 same-realm trust model) stands unchanged.

## Verdict (v0.3.0)

**PASS.** 0 Blocking. User-typed and persisted values flow only into
whitelist-validated state, substring comparisons, and inert sinks
(textContent/`.value`/localStorage) — never into HTML or URLs. The request
surface is unchanged (GET-only, root-relative, host helper); lifecycle
hygiene intact; 145 tests green; audit and validator clean.

### Notes for QA / visual-review stages

- Suite is now **145 tests across 7 files** (new `test/filter-sort.test.js`).
- Harness has a `filtered` state and screenshot 19
  (`.agents/screenshots/19-filtered-working.png`).
- Summary chips are now `<button>`s with `aria-pressed` (filter toggles) —
  visual review should confirm the pressed state is visibly distinct and
  that chip focus rings still render (they changed tag from `span`).
- The filter indicator shows user-typed search text in curly quotes —
  verify it doesn't overflow the bar with long input (layout, not security).
---

# Focused pass — v0.4.0 (#35 Resume/Auto-recover) + v0.5.0 (#36 multi-stage workflows)

Stage: security (recovery round). Date: 2026-12-06. Commits audited:
`6855ff6` (#35) and `19aff7a` (#36) on `main` (HEAD `773bf06`).
Pass type: **FOCUSED** — first audit of the app's **mutation surface**
(write/POST verbs); prior rounds were GET-only.

**Verdict: PASS — 0 Blocking findings, 3 new risk-accepted (RA-S10…RA-S12).**

## New attack surface and how it was checked

The app's first write paths. Both go exclusively through the host helper
`host.agentServer.request` (root-relative paths; the host resolves origin
and auth — the app never touches `window.location`, credentials, or fetch
directly; grep for `fetch(|XMLHttpRequest|WebSocket|EventSource` returns
nothing, and the only `https://` literal remains the v0.2.0 repo-badge href).

### 1. Resume/restart (#35) — `POST /api/conversations/{id}/run`

- **Request shape**: `requestResume` (extension.js ~567) sends an **empty
  body `{}`** to a root-relative path with `encodeURIComponent(conversationId)`
  — no user-controlled string reaches the URL beyond the encoded id; no
  headers, no query params.
- **State-machine guard**: the Resume button is rendered **only** for rows
  with `executionStatus === "stopped"` (~1538), and `resumeConversation`
  re-checks the same condition (~1087) — a stopped-only invariant enforced
  at both the UI and the action layer. Errored conversations are refused
  server-side anyway (documented caveat in code comments, agent-server
  1.66.0 `conversation_router`).
- **Runaway protection**: per-conversation in-flight dedup (`resumeInFlight`),
  1,500 ms failure cooldown per conversation, and on the auto path a hard
  cap of `RESUME_MAX_PER_TICK = 5` restarts per tick. Auto-recover is
  **opt-in, default off**, persisted as strict `"1"`/`"0"`; failures are
  silent and retried on the next tick (no retry storm: cooldown + cap bound
  the rate to ≤5 POSTs per refresh, and refreshes are ≥5 s apart by the
  poll choice).
- **Lifecycle**: `disposed` + generation checks before any post-response
  state mutation or render; no module-level mutable state (all sets/maps
  are per-controller-mount).

### 2. Multi-stage workflows (#36) — `POST /api/conversations` (kickoff)

- **Request shape**: `buildKickoffBody` (~668) sends a minimal
  StartConversationRequest: `workspace` is a **static constant**
  (`{kind: "LocalWorkspace", working_dir: "workspace/conversations"}` — not
  user input), `initial_message` carries the stage prompt text, and
  `agent_profile_id` is resolved from `GET /api/agent-profiles` →
  `active_agent_profile_id` (type-guarded `isPlainObject` + `typeof ===
  "string"`). **No secret ever passes through this app** — the profile
  carries the server-side LLM key; the app only references its id.
- **No project tag** (server caveat, documented at ~588): kickoff
  conversations land in Unassigned, not on the project card. Data-flow
  note, not a vulnerability (RA-S12).
- **Runaway protection**: one in-flight POST per project
  (`kickoffInFlight`), 5,000 ms per-project failure back-off
  (`kickoffCooldown`), `KICKOFF_MAX_PER_TICK = 2` kickoffs per refresh
  sweep (`kickoffTick`, reset each sweep), and auto-kickoff is **off by
  default per project**. Exactly-once per transition: the stage index only
  advances once, and the created conversation id is recorded as
  `currentConversationId` so a stage is never re-kicked-off; the post-
  response write is re-validated (`fresh.stages[workflow.current] ===
  stage`) and generation-guarded against late responses after remount.
- **Persisted workflow blobs**: `parseWorkflow` (~620) is tolerant but
  strict where it matters — `JSON.parse` in try/catch, `isStage` validates
  every element (id/title/prompt must be non-empty strings), partial junk
  rejects the whole blob, `current` is bounds-checked to an integer in
  `[0, stages.length]` (else 0), `autoKickoff` requires strict `=== true`,
  `currentConversationId` normalized to string-or-null. Keys are
  namespaced per backend (`agent-status::v1::{backendId}::workflow::…`),
  consistent with RA-S6. No secrets stored (stages are user-authored
  prompts).
- **Error surfacing**: `error.body.detail` / `error.message` from a failed
  kickoff is stored in `kickoffErrors` and rendered via `el("p", …)` →
  `textContent` (~1766) — same inert-sink treatment as RA-S4. No HTML
  sink.
- **Stage text sinks**: `stage.title` / `stage.prompt` flow only into
  `textContent` (`.as-wf-stage-name`), textarea `.value`, `JSON.stringify`
  into localStorage, and the kickoff prompt text — never into HTML or
  URLs.

### 3. Regression checks (whole-app)

- Grep for HTML/injection sinks (`innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `document.write`, `eval`, `new Function`): **zero
  hits** in extension.js. All DOM construction is `el()` + `textContent`
  + `.append`.
- `host.apiVersion === "1"` check unchanged; disposer chain unchanged;
  no module-level mutable state across mounts.
- Suite: **188 tests across 8 files, all green** (new `test/resume.test.js`,
  `test/workflow.test.js`). `npm audit`: **0 vulnerabilities**. Canvas App
  validation: **passed**.
- README + `docs/user-guide.md` document the write paths: the trust step
  (~line 46) now explicitly says the app's write path (Resume / Auto-recover)
  "acts on your own conversations at your explicit request"; the user guide
  documents auto-kickoff as off by default per project. No unnecessary
  permissions requested.

## Findings

### Blocking

None.

### Risk-accepted (new this pass)

| ID | Finding | Evidence | Disposition |
|----|---------|----------|-------------|
| RA-S10 | Auto-recover and auto-kickoff are **server-side mutations on the user's own conversations/agents**, triggered automatically after refresh while toggles are on | `autoRecoverSweep` (~1114), `workflowSweep` (~1241), toggles default off (`readAutoRecover` strict `"1"`, `autoKickoff === true`) | Inherent to the approved #35/#36 features. Bounded (≤5 resumes + ≤2 kickoffs per tick, cooldowns, in-flight dedup), opt-in, default off, documented in README/user guide. The acted-upon conversations belong to the same user on the same server. Accepted |
| RA-S11 | Kickoff prompt text (user-authored stage prompt + project/stage names) is sent verbatim as a new conversation's initial message; a hostile stage prompt could instruct the new agent to do arbitrary things | `buildKickoffBody` (~668) | The prompt is written by the same user who enables the feature, and the target agent runs under the user's own server authority — this is the feature, not a bypass. No client-side prompt length cap (a multi-MB prompt would simply be rejected by the server); accepted as minor |
| RA-S12 | The auto-recover sweep iterates `allRowsOf(snapshot)`, which **includes coordinator conversations**; the test "never coordinator/running" (`test/resume.test.js:241`) passes only because the fixture coordinator is `finished`, not because coordinators are excluded by role. A *stopped* coordinator would be auto-restarted (and shows a Resume button) | `allRowsOf` (~914), `autoRecoverSweep` (~1114), fixture `project-conversations.json` coordinator `execution_status: "finished"` | Low impact: restarting a stopped coordinator is the same class of action as restarting a stopped member, on the user's own server, under the same opt-in toggle and bounds; the server authorizes it. But the test name overstates the guarantee (status-based, not role-based). Accepted; **flagged for QA** — if role-exclusion is desired, it is a product decision, not a security fix. **UPDATE (post-audit working tree, uncommitted):** a one-line `row.isCoordinator` skip has been added to `autoRecoverSweep` (extension.js ~1122) together with a passing gap test; full suite 197/197 green against it. The fix matches QA §5's prescribed coder fix exactly and is security-sound (narrows the auto path; manual Resume on a coordinator row remains available). **Resolution (commit `c6021b5`, 2026-12-08):** the coder committed the fix — product-owner approved role-exclusion via manual "Resume" (2026-12-07). Verified by this stage: the diff is exactly the one-line `row.isCoordinator` skip + comment (no other behavior change; manual Resume path untouched), QA's gap test is committed with its KNOWN-FAILING annotation resolved, full suite **197/197 green** against the commit, `npm audit` 0. **RA-S12 closed.** The remaining follow-up (user-guide coordinator-exclusion bullet) was done in the same commit `c6021b5` (RA-Q25 pattern) |

### Design-level

None new. RA-S2 (host API 1 same-realm trust model) stands and now carries
more weight: the trusted app code can create and restart conversations.
This is platform-inherent (an app with the session's ambient authority can
always do what the user can), and the README trust step explicitly discloses
the write path. No app-side fix possible; carried forward for Architect
awareness as before.

## Verdict (v0.4.0 + v0.5.0)

**PASS.** 0 Blocking. The mutation surface is narrow and well-bounded:
exactly two POST endpoints, both root-relative through the host helper,
both with encoded ids or static bodies, both gated by state-machine
preconditions (stopped-only / stage-transition), both with in-flight
dedup, cooldowns, per-tick caps, and default-off opt-in toggles. No
secrets traverse the app (agent profiles reference server-side keys by
id only). All new text sinks are inert (`textContent`/`.value`/localStorage).
Lifecycle hygiene (disposed + generation guards) extends to every new
async path. 188 tests green; audit and validator clean.

### Notes for QA / visual-review stages

- Suite is now **188 tests across 8 files** (new `test/resume.test.js`,
  `test/workflow.test.js`).
- RA-S12: the "never coordinator" resume test is status-based, not
  role-based — a stopped coordinator *would* be resumed. If QA wants a
  role-exclusion test, that is a product decision first (see RA-S12).
  **Confirmed empirically** (2026-12-06): QA's in-progress gap test
  "a stopped coordinator is never restarted (auto-recover)" FAILS
  against `773bf06` code — the sweep does POST `/run` on the stopped
  coordinator. Either the test expectation must change to match the
  code (status-based), or role-exclusion must be decided as product and
  implemented by the coder. Not a security Blocking either way: the
  action stays within the user's own server and opt-in toggle.
- Kickoff conversations intentionally land in **Unassigned** (server
  refuses client-created project members — 422), so the workflow card's
  "Stage conversation not on this board" note is expected behavior, not a
  bug.
- The auto-recover toggle tooltip says "max 5 per refresh"; the
  auto-kickoff cap is 2 per sweep — verify the UI copy matches if visual
  review touches those labels.

---

# Focused pass — v0.6.0 (#37 auto-recover intervention log)

Stage: security (post-delivery round 6). Date: 2026-12-08. Commit audited:
`529ea61` on `main` (HEAD). Version bumped 0.5.0 → 0.6.0 in both
`package.json` and `canvas-extension.json`.

**Verdict: PASS — 0 Blocking findings, 1 new risk-accepted (RA-S13).**

## New attack surface and how it was checked

A **localStorage-only** feature: a bounded recent-history log of
conversation ids/titles/project names the automatic sweep restarted, plus
three inert UI surfaces (row badge, per-project count, global summary line
with expandable list). No new network surface of any kind.

### 1. No new write endpoints or network surface

- `grep "method:" extension.js` → exactly three call sites, unchanged from
  v0.5.0: one GET helper (`requestJson`), `POST …/run` (resume),
  `POST /api/conversations` (kickoff). The two POSTs remain the only
  mutations.
- Grep of the whole `c216bcb..529ea61` diff for `request|fetch|POST|http|
  location|innerHTML|href|eval` → **zero hits** in added lines. Whole-file
  grep for `innerHTML|outerHTML|insertAdjacentHTML|document.write|eval(|
  new Function|fetch(|XMLHttpRequest|WebSocket|EventSource|window.location`
  → zero hits; the only `https://` literal remains the v0.2.0 badge href.
- Log persistence is `storage.setItem(interventionsKey, …)` only, under the
  established namespaced key `agent-status::v1::{backendId}::interventions`
  (RA-S6 pattern; per-backend isolation tested).

### 2. Restore path: whitelist validation, junk rejection, pollution, growth

- `isIntervention` requires `isPlainObject` + four typed fields
  (`conversationId` non-empty string, `title`/`project` strings, `at` a
  parseable date string). `parseInterventions` drops non-conforming
  entries, dedupes by `conversationId`, and caps at
  `INTERVENTION_LOG_MAX = 50`.
- **Reconstruction, not mutation**: accepted entries are copied into fresh
  object literals with exactly the four whitelisted keys — `__proto__` /
  `constructor` style keys in a hostile stored blob are discarded and can
  never reach `Object.prototype`. No pollution path.
- `readInterventions` wraps `JSON.parse` in try/catch (non-JSON or
  non-array → `[]`); `freshInterventions` applies the 24h TTL on read and
  re-persists the aged-out result (`activeInterventions`), so growth is
  bounded on both axes: ≤50 entries and ≤24h old.
- Tests cover each: whitelist validation, junk+dup drop, cap, TTL aging,
  restore-on-remount with junk, per-backend isolation
  (`test/resume.test.js` ~457–632).

### 3. Rendered sinks: textContent only

- Entry `title`/`project` render via `el("span", …)` → `textContent`;
  relative times via `formatRelative` (pure `Date.parse` math, returns ""
  on NaN — no injection path). Hover timestamps go into `.title`
  property assignments, never HTML. No entry value reaches an `href` or
  URL. The global line, badge, and count are all template strings into
  `textContent`/`title`.

### 4. Write guard: cannot be bypassed; manual Resume not logged

- `logIntervention` is called from exactly one site, inside
  `resumeConversation` after a successful `requestResume`, gated by
  `auto && !disposed && gen === generation` — a manual press passes
  `auto: false` and never logs; a late response after dispose or remount
  (generation mismatch) never logs. Both invariants are tested
  ("manual Resume presses are NOT logged", "failed auto-recover resumes are
  NOT logged", "no new writes after dispose: a late auto-resume response
  does not log").
- The logged data (`row.id`, `row.title`, project name) is the user's own
  conversation metadata already visible in Canvas; nothing secret is
  stored.

### 5. Regression checks

- Full suite: **211 tests across 9 files, all green**. `npm audit`:
  **0 vulnerabilities**. Canvas App validation: **passed**.
- `docs/user-guide.md` (~196) documents the log honestly (badge, count,
  global line, 24h/50 bounds implied by "recent"); README trust notices
  were already reworded in `b2f74c2`/`71a0ccf` for the write paths.

## Findings

### Blocking

None.

### Risk-accepted (new this pass)

| ID | Finding | Evidence | Disposition |
|----|---------|----------|-------------|
| RA-S13 | The log persists conversation **titles** and project names in `localStorage` (browser-local, unencrypted) | `logIntervention` (~1180), `interventionsKey` (~1019) | Same class as RA-S6 (already-accepted localStorage persistence of UI state) and RA-S5 (user's own non-secret metadata): titles/names are visible in Canvas anyway, stored only in the user's own browser profile under a per-backend namespaced key, bounded to 50 entries / 24h. Accepted |

### Design-level

None new. RA-S2 stands unchanged.

## Verdict (v0.6.0)

**PASS.** 0 Blocking. The intervention log adds zero network surface, a
whitelist-validated and reconstruction-based restore path (no pollution,
bounded growth on count and age), textContent-only sinks, and a
single-call-site write guard that provably excludes manual resumes,
failures, and post-dispose late responses. 211 tests green; audit and
validator clean.

### Notes for QA / visual-review stages

- Suite is now **211 tests across 9 files** (14 new intervention-log tests
  in `test/resume.test.js`; harness gained an `auto-resumed` state and
  screenshot 32).
- New DOM for visual review: `.as-row-autoresumed` (row badge),
  `.as-card-autoresumed` (project count), `.as-interventions` /
  `-toggle` / `-list` / `-item` / `-title` / `-project` / `-time`
  (global line + expandable list; toggle carries `aria-expanded`).
- Per-project counts match by project **name** (log stores names, rows in
  projects mode carry no projectId) — two projects sharing a name would
  merge counts. Cosmetic, not security; flagged in case visual review
  notices it.
- The log line is hidden entirely when empty; badges/counts age out after
  24h without any cleanup action needed.

---

# Focused pass — v0.7.0 (#38 PR-review waiting flag)

Stage: security (post-delivery round 7). Date: 2026-12-08. Commits audited:
`446a028` (feature) + `5286a10` (docs) on `main` (HEAD). Version bumped
0.6.0 → 0.7.0 in both `package.json` and `canvas-extension.json`.

**Verdict: PASS — 0 Blocking findings, no new risk-accepted items.**

## New attack surface and how it was checked

A **read-only heuristic**: bounded event scans of a project's idle/finished
conversations, regex-extracting GitHub PR links to flag projects. New DOM:
global chip, card badge, row marker whose **title tooltip** carries the PR
link.

### 1. Read-only: no new mutation endpoints

- `grep "method:" extension.js` → still exactly three call sites: the GET
  helper (`requestJson`), `POST …/run` (resume), `POST /api/conversations`
  (kickoff). The two v0.5.0 POSTs remain the only writes.
- The event scan uses the existing GET helper with a root-relative path:
  `/api/conversations/${encodeURIComponent(row.id)}/events/search?limit=50`
  (id encoded; limit a numeric constant).

### 2. PR-link handling: inert sinks only

- The extracted link goes **only** into `.title` property assignments
  (row marker `marker.title = hit.link`; card badge tooltip
  `${w.title}: ${w.link}`). No `href`, no URL navigation, no `window.open`.
  A hostile event body can make the tooltip show an attacker-chosen
  github.com-looking string — inert; nothing consumes it as a link.
- `extractPrLinks` is a fixed literal regex
  (`https://github.com/<owner>/<repo>/pull/<digits>`) — no user-supplied
  pattern, no ReDoS surface; caps at 3 links per string with a
  pathological-input guard. `scanEventsForPr` walks event bodies
  depth-capped (≤6) and link-capped (≤3), tolerant of items/events/bare
  shapes; hostile content is only ever regex-scanned, never evaluated.
- Whole-file grep for `innerHTML|outerHTML|insertAdjacentHTML|
  document.write|eval(|new Function|fetch(|XMLHttpRequest|WebSocket|
  EventSource|window.location` → **zero hits**; the only `https://`
  literal remains the v0.2.0 badge href. The diff's added lines contain no
  such tokens either.

### 3. Scan guardrails

- **Bound**: `PR_SCAN_MAX_PER_TICK = 10` budget decremented per fetch per
  sweep; `PR_SCAN_LIMIT = 50` events per conversation; candidates limited
  to idle/finished rows (tested: "running conversations are never scanned
  or flagged", "scan is capped at PR_SCAN_MAX_PER_TICK").
- **In-flight dedupe**: `prScanInFlight` set checked before scheduling;
  per-conversation `prCache` with 60s `PR_SCAN_INTERVAL_MS` and
  `updatedAt` invalidation (both tested).
- **Dispose guard**: `prScanConversation` returns after the await if
  `disposed` — no cache write, no `render()` on a dead page
  (tested: "disposal during an in-flight scan never touches the DOM or
  throws").
- **No cross-backend leakage**: `prCache`/`prScanInFlight`/`prWaiting` are
  declared **inside the mount closure** (extension.js:1340-1342), so they
  are recreated per mount and per backend; nothing persists to
  localStorage. A conversation id from backend A can never surface under
  backend B.
- Failure degrades silently (no flag, no error UI) — no information leak
  through error surfaces.

### 4. Regression checks

- Full suite: **227 tests across 10 files, all green** (13 new
  `test/pr-waiting.test.js` + ui.test.js additions). `npm audit`:
  **0 vulnerabilities**. Canvas App validation: **passed**.
- `docs/user-guide.md` (+48 lines) documents the heuristic honestly
  ("may miss or over-count"); chip carries an explanatory tooltip and
  `aria-label`.

## Findings

### Blocking

None.

### Risk-accepted (new this pass)

None. (Observations below are non-findings; the register stands at
RA-S1 fixed, RA-S2…RA-S13 as previously recorded.)

### Design-level

None new. RA-S2 stands unchanged.

## Verdict (v0.7.0)

**PASS.** 0 Blocking. The PR-waiting flag adds a bounded, GET-only,
cache-guarded scan whose only output is an inert tooltip string; the regex
is a fixed literal, sinks are `.title`/`textContent` only, and scan state
is per-mount so cross-backend leakage is structurally impossible. 227
tests green; audit and validator clean.

### Notes for QA / visual-review stages

- Suite is now **227 tests across 10 files**; new file
  `test/pr-waiting.test.js` (13 tests incl. cap, dispose-during-scan,
  cache-invalidation, chip-counts-projects).
- New DOM for visual review: `.as-chip.as-pr-waiting` (global chip,
  outside `.as-summary`, hidden at zero), `.as-card-pr-waiting` (card
  badge), `.as-row-pr` (row marker, PR link in tooltip only). Harness
  gained PR-waiting states; screenshots 34/35.
- The heuristic scans only idle/finished conversations and only in
  projects mode; expect no flags in fallback mode (by design).
- Tooltips can carry long strings (up to 3 links joined with newlines on
  the card badge) — native tooltip rendering, no layout impact.
