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