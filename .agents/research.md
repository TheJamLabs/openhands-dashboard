# Research — agent-status (Agent Canvas App)

Stage: research (kickoff-project pipeline). Date: 2026-12-06.
Scope: problem space + environment analysis for a brand-new Canvas Extension app
`agent-status` in the (currently empty) private repo
`github.com/TheJamLabs/openhands-dashboard`. No production code written.

Objective: build a sidebar page showing which agents need attention — global and
per-project counts of Working / Idle / Stalled / Needs you / Resolved — against
the user's self-hosted Agent Canvas (tailnet, local backend, projects experimental
flag enabled). The human installs/enables the app themselves.

---

## 1. Environment ground truth (verified live)

### 1.1 Local Agent Canvas stack in THIS environment

Evidence: `ps aux`, `ss`, `/opt/agent-canvas/entrypoint.sh` process list.

- Agent Server (agent-server, FastAPI): `http://127.0.0.1:18000`
  (`python3 -m openhands.agent_server --port 18000`), version **1.64.1**
  (fixture `.agents/research-fixtures/server-info.json`: `version`, `sdk_version`,
  `build_git_ref: refs/tags/v1.64.1`).
- Frontend static server: port **8000** (`/opt/agent-canvas/static-server.mjs`),
  which proxies `/api`, `/server_info`, `/sockets` etc. to :18000.
- **The `localhost:8001` convention from the agent-canvas-environment skill does
  NOT hold here** — :8001 is the code-server proxy. Capture gap: this container's
  ports differ from the skill's defaults; the app itself is unaffected because it
  only uses `host.agentServer.request` with root-relative paths and the host
  supplies origin+auth.
- Auth: session API key from `~/.openhands/agent-canvas/api-key.txt` via
  `X-Session-API-Key` (never printed). All probes below returned HTTP 200.

### 1.2 Canvas Extensions support on this server

- `GET /api/canvas-extensions/installed` → `{"canvas_extensions":[]}` HTTP 200
  (probed live). The Apps management API exists on agent-server 1.64.1.
- Frontend bundle at `/opt/agent-canvas/frontend/assets/` contains
  `canvas-extensions-runtime-*.js`, `canvas-extension-page-*.js`,
  `extensions-hub-*.js`, `use-canvas-extensions-*.js`,
  `canvas-extension-icon-*.js` — the Apps frontend (install/enable/sidebar/page
  routing) is shipped in this build.
- Server-side implementation lives in
  `/usr/local/lib/python3.13/site-packages/openhands/agent_server/canvas_extensions/`
  (`manifest.py`, `installed.py`, `backend.py`, `bridge.py`) and
  `canvas_extensions_router.py`.

### 1.3 Target repo

`https://github.com/TheJamLabs/openhands-dashboard` exists, PRIVATE, **empty**
(project memory + brief). It is the install target; the app package will be its
first content. Prior-art standalone `dashboard.html` prototype (skill
`openhands-agent-dashboard-v1`) was **not found** in this environment (gap;
the brief's classification spec is authoritative). The skill directory
`/opt/agent-canvas/node_modules/@openhands/extensions/skills/` contains no
`openhands-agent-dashboard-v1` entry (verified by listing).

---

## 2. Canvas Extensions API ground truth

Primary source: `/opt/agent-canvas/node_modules/@openhands/extensions/skills/canvas-extension-api/`
(SKILL.md + references/v1-contract.md, packaging-recipes.md, backend-safety.md,
acceptance-checklist.md, testing-and-installation.md, native-design.md,
scripts/validate-extension.mjs). Cross-checked against the installed server
source where noted.

### 2.1 Manifest schema 1 (`canvas-extension.json`)

Authoritative shape (references/v1-contract.md; server model
`agent_server/canvas_extensions/manifest.py`):

- Required: `schema_version: 1`, `name` (kebab-case `^[a-z0-9]+(?:-[a-z0-9]+)*$`),
  `version` (semver), `entrypoint` (path inside package root).
- Optional: `display_name`, `description`, `contributes.pages[]`, `backend`
  (omit — this app is browser-only), **`icon`** (path to an SVG inside the
  package root; non-`.svg` values are silently dropped with a warning —
  `manifest.py:274-292`; served via `resolve_icon`, `manifest.py:352`).
  NOTE: `icon` is implemented server-side but is NOT documented in the skill's
  v1-contract.md; the brief's `icon.svg` is therefore safe to include.
- Page contribution: `{id, title, path, nav_label?, description?}`; id must be
  kebab-case; path must start with `/` with kebab-case segments; ids and paths
  unique. Brief's page: `id: "status"`, `path: "/status"`,
  `nav_label: "Agent status"` — conforms.

### 2.2 Host API 1 surface

From references/v1-contract.md (TypeScript interface quoted there):

- `host.apiVersion === "1"` — check and throw otherwise.
- `host.extension` (`name`, `version`, `resolvedRef`), `host.backend`
  (`id`, `kind: "local"|"cloud"`, `orgId`).
- `host.registerPage(contributionId, mount) => unregister` — only declared IDs
  accepted; duplicates rejected by runtime.
- `mount({container, path, navigate})` may return a disposer (sync or async).
  Every nested-route navigation is a FRESH mount: Canvas disposes the previous
  mount and clears the container.
- `host.agentServer.request({method?, path, body?, headers?})` — root-relative
  paths beginning with exactly one `/`; method defaults to GET; Canvas supplies
  the active backend origin and authentication. Absolute URLs / `//` paths
  rejected. No WebSocket capability in host API 1 → **polling via request is the
  only live-data mechanism** (matches brief's 15s polling design).
- `activate(host)` returns a disposer (unregister) for activation cleanup.
- Loader: fetches entrypoint text from the owning backend, Blob-imports it as
  ESM, verifies `activate` export. Import does NOT activate a disabled install.

### 2.3 Lifecycle / cleanup contract

- Canvas invokes activation + registration cleanup on disable, uninstall,
  update, backend switch, reconnect, inventory change. Cleanup errors are logged,
  not fatal.
- Async mounts resolving after disposal → disposer invoked immediately.
- App must tolerate repeated activate/mount/dispose (hot enable/disable):
  guard late async responses against unmounted state; clear timers, listeners,
  observers, injected styles. This directly matches the brief's acceptance
  criterion "disable→re-enable twice with no duplicate DOM/leaked timers".
- Page URL: `/extensions/{extension-name}/{declared-page-path}` →
  **`/extensions/agent-status/status`** (matches brief's acceptance criterion).
  Frontend normalizes the leading slash away for matching; route is base-path
  aware — never construct browser origins.
- Canvas owns the outer `<main aria-label={page title}>` — do not add a nested
  `main` landmark (SKILL.md "Build a production-quality page").

### 2.4 Constraints that shape this app

- Exactly one self-contained browser ESM file, no bare imports, no external
  chunks, no dynamic `import()` (validator rejects runtime dynamic imports —
  `validate-extension.mjs` `forbidden` list). No build step needed if hand-written.
- No iframe/Worker isolation for app code in v1; trusted same-realm JS.
- No conversation tabs/slots/theme contributions in host API 1 (v1-contract.md
  "Current v1 limitations") — brief correctly lists these as non-goals.
- Styling: reuse Canvas CSS variables with fallbacks, scope under an
  app-specific root class, inject one `<style>` per mount and remove on cleanup
  (SKILL.md + references/native-design.md).
- Validation gate: `node .../scripts/validate-extension.mjs <app-dir>` checks
  manifest shape, kebab-case, entrypoint containment, `activate` export, bare/
  dynamic imports, `registerPage` IDs vs manifest. Static-only; not a substitute
  for a browser smoke test.
- Install/enable are separate; installed apps start DISABLED; enabling is the
  trusted-code consent point. User does this themselves (per brief).
- Testing recipe (references/testing-and-installation.md): unit tests exercise
  the real entrypoint with a small host double in a DOM environment (Vitest);
  manual lifecycle: install → enable → exercise routes → reload → disable →
  re-enable. After bundle changes: uninstall + reinstall (no refresh action).

---

## 3. Live backend API shapes (verified against agent-server 1.64.1)

Fixtures saved under `.agents/research-fixtures/` (trimmed, secrets redacted;
`settings.json` slimmed to cited keys only).

### 3.1 `GET /api/projects` — HTTP 200 (projects flag ON here)

Fixture: `projects.json`. Shape: `{"projects": [ProjectItem]}`.
ProjectItem fields (server model `agent_server/persistence/models.py:675`):
`id` (UUID), `name`, `description`, `coordinator_conversation_id`,
`worker_agent_profile_id`, `created_at`, `updated_at`.
**No `goal` field exists** — the closest is `description` (often empty; all 12
projects here have `description: ""`). Architect must decide: show
`description` as the goal line, fall back to nothing, or derive from the
coordinator conversation title.
12 projects present in this environment (e.g. CareLearn, PurlJam).

### 3.2 `GET /api/projects/{id}/conversations` — HTTP 200

Fixture: `project-conversations.json` (coordinator + 3 members). Shape:
`{"project_id", "coordinator": ProjectConversation|null, "conversations": [ProjectConversation]}`
— note the members key is **`conversations`**, not `items`/`workers`.
ProjectConversation fields (server model `projects_router.py:300`):
`conversation_id`, `title`, `execution_status`, `attention`, `resolved`
(`"user"|"auto"|null`), `resolve_note`, `turn` (`"asking"|"finished"|null`),
`ask` (string|null — the pending question text when turn=asking),
`pull_requests` (`[{owner, repo, number}]`), `automation_id`,
`parent_conversation_id`, `created_at`, `updated_at`.
Members are grouped by attention, newest-updated first within each group
(`projects_router.py:359-373`).

**Server-reported attention values (enum `ProjectAttention`,
`projects_router.py:144-158`): `needs_you`, `asking`, `working`, `idle`,
`resolved`.** Observed live: `resolved` (26), `working` (1).

Server derivation (`projects_router.py:161-176, 462-477`) — authoritative and
differs from the brief's fallback table:

| execution_status      | attention          |
|-----------------------|--------------------|
| waiting_for_confirmation | needs_you      |
| paused                | needs_you          |
| error                 | needs_you          |
| stuck                 | **needs_you**      |
| running               | working            |
| finished              | idle (or `asking` if turn=asking, or `resolved` if resolved tag set) |
| idle                  | idle               |

Key divergences from the brief's spec:
- Brief maps STUCK→Stalled; the server maps `stuck`→`needs_you`. The brief's
  "server attention groups where present" wins when available; the app's own
  Stalled bucket must be computed from raw `execution_status` (stuck/error) or
  the two views will disagree. Architect must reconcile: recommend keeping the
  brief's classification as the display taxonomy and treating server `attention`
  as a hint (e.g. `needs_you`+`asking` merge into Needs you; `stuck` counted as
  Stalled per brief even though server says needs_you), OR adopting server
  groups verbatim. This is a product decision for the architect/PM.
- Brief's "PAUSED mid-task vs PAUSED-complete" concern: the server does NOT
  distinguish — any `paused` is `needs_you`. There is no mid-task flag in the
  payload. Treat all PAUSED as Needs you (server behavior) in fallback mode.
- Brief's "FINISHED→Resolved if resolved flag else Idle": matches server
  (`resolved` tag `user|auto` → resolved; finished+turn=asking → asking).

### 3.3 `GET /api/conversations/search` — fallback path — HTTP 200

Fixture: `conversations-search.json` (2 items, heavy fields dropped). Shape:
`{"items": [...], "next_page_id": string|null, "broken_items": [...]}`.
**Top-level key is `items`** (the brief's "items vs conversations" tolerance is
confirmed necessary: projects endpoint uses `conversations`, search uses `items`).
Pagination: `limit` (max 100, default 100), `page_id` cursor via `next_page_id`;
`sort_order` enum `CREATED_AT|UPDATED_AT|CREATED_AT_DESC|UPDATED_AT_DESC`
(`agent_server/models.py:91-97`); `status` filter by ConversationExecutionStatus;
`include_skills` (default false).
**No `tags` query filter exists** (verified against openapi parameters) — a
fallback-mode app must page through all conversations and group client-side by
`tags.project`.
Conversation item fields relevant to the app: `id`, `title`, `execution_status`,
`updated_at`, `created_at`, `tags` (dict), `parent_conversation_id`,
`sub_conversation_ids`. **No `attention` field** — classification must be
client-side in fallback mode.
Observed tag keys: `project` (project id), `turn` (`asking|finished`),
`resolved` (`auto|user`), `resolvenote`, `prs`, `automationid`
(`projects_router.py` tag constants; live samples in fixture).
Observed execution_status values live: `running`, `finished`, `stuck`, `error`
(100-item sample: 85 finished, 11 stuck, 3 running, 1 error).

### 3.4 `ConversationExecutionStatus` enum (openapi, authoritative)

Fixture: `openapi.json` (trimmed). Enum: `idle`, `running`, `paused`,
`waiting_for_confirmation`, `finished`, `error`, `stuck`, `deleting`.
**No `starting` and no `init` values exist** in 1.64.1 — the brief's
"RUNNING/STARTING→Working; IDLE/INIT→Idle" maps to `running`→Working and
`idle`→Idle; `starting`/`init` are defensive-only (older/other versions).
`deleting` and `waiting_for_confirmation` are unlisted in the brief → fall into
"unknown→Other" unless architect assigns them (recommend: `deleting`→Other/hidden,
`waiting_for_confirmation`→Needs you, matching server's own mapping).

### 3.5 Projects flag gating + experimental settings

- `projects_router.py:118-135`: the whole `/api/projects` router depends on
  `_require_projects`, which raises **404** when the `projects` experimental
  feature is off ("404 reads as 'this server has no projects'"). This confirms
  the brief's fallback trigger (404 on /api/projects).
- `GET /api/settings/experimental` → HTTP 200, fixture `experimental.json`:
  a JSON **array** of `{key, label, description, enabled}`. The `projects` entry
  is present and `enabled: true` in this environment.
- Toggle endpoint: `PATCH /api/settings/experimental/{key}` (openapi path
  `/api/settings/experimental/{key}`, router
  `agent_server/experimental_features_router.py:22-56`). The brief's
  `PATCH /api/settings/experimental/projects {"enabled": true}` matches this
  shape. The app only needs to *hint* at this (per brief) — it must not call it
  itself (read-only dashboard; also a mutation the host would need to permit).
- `GET /api/settings` exists but returns masked credentials
  (`"api_key":"**********"`); the app does not need it.

### 3.6 Deep-link target

Frontend bundle contains `` `/conversations/${id}` `` route templates
(grep of `/opt/agent-canvas/frontend/assets/*.js`). Deep-link from an agent row
to `/conversations/{conversation_id}` is the correct Canvas route.

---

## 4. Findings summary (what later stages can rely on)

1. Manifest + host API contracts are settled (section 2); the brief's technical
   requirements conform to schema 1 / host API 1 with one addition: `icon`
   (SVG) is server-supported though undocumented in the skill.
2. The projects API path is fully verified live: `GET /api/projects` →
   `{projects:[{id,name,description,...}]}`;
   `GET /api/projects/{id}/conversations` →
   `{project_id, coordinator, conversations:[{conversation_id,title,execution_status,attention,resolved,turn,ask,updated_at,...}]}`.
3. The fallback path is `GET /api/conversations/search` (NOT `/api/conversations`
   — that path 404s; the list+search endpoint is `/api/conversations/search`,
   with `POST /api/conversations` for creation only). Items key is `items`;
   cursor pagination via `next_page_id`; no tags filter; client-side grouping by
   `tags.project` required.
4. Server attention enum is `needs_you|asking|working|idle|resolved`; brief's
   display taxonomy (Working/Idle/Stalled/Needs you/Resolved) needs a mapping
   decision because server maps `stuck`→`needs_you` while the brief wants
   Stalled as its own bucket.
5. No `goal` field on projects; `description` is the only candidate.
6. Polling is the only live-update mechanism (no WS in host API 1). 15s default
   polling of 1 + N project endpoints is acceptable load for a local server;
   architect should consider a single batched refresh and skipping polls while
   the tab is hidden (document.visibilitychange) — optional.
7. This environment's backend is on :18000 behind :8000, not :8001 — irrelevant
   to the app (host handles origin/auth) but relevant to anyone testing with
   curl here.
8. Canvas Extensions management API + frontend runtime are present on this
   server (1.64.1), so local install/enable testing of the finished app is
   possible in this environment (user still does final install on their own
   box).

## 5. Risks

- **R1 — Attention taxonomy drift (medium).** Server `attention` groups and the
  brief's raw-status classification disagree on `stuck` (server: needs_you;
  brief: Stalled) and on `error` (server: needs_you; brief: Stalled). If the app
  shows server groups when present and raw-derived counts in fallback mode, the
  same server will show different numbers in the two modes. Mitigation: define
  one classification function in the app applied to raw `execution_status` +
  `resolved`/`turn`/`ask` in BOTH modes, using server attention only as a
  cross-check or ignore it; get PM sign-off.
- **R2 — API shape variance across agent-server versions (medium).** Projects
  routes are `include_in_schema=False` (explicitly experimental, "can still
  change without the REST deprecation runway" — `projects_router.py:131-137`).
  Field names (`conversations` vs `items`, `attention` vs `execution_status`)
  may shift. Mitigation: the brief's tolerant parsing (items|conversations,
  attention|execution_status) is required; keep a normalization layer.
- **R3 — Fallback pagination cost (low-medium).** No tags filter on
  `/api/conversations/search`; with many conversations the fallback needs
  multiple pages (limit ≤ 100). At 15s polling this could be several requests
  per tick. Mitigation: page until `next_page_id` null, cap pages, cache
  project list; acceptable for a personal dashboard.
- **R4 — Host API version drift (low).** Contract is young; `activate`/
  `registerPage`/`agentServer.request` are the settled core. Mitigation: strict
  `host.apiVersion === "1"` check with a clear error; validator + Blob smoke.
- **R5 — Lifecycle leaks (low, but acceptance-tested).** Hot enable/disable,
  backend switch, route remount all re-run activation. Mitigation: single
  source-of-truth disposer chain; generation counter to drop late responses.
- **R6 — CSP/iframe constraints (low).** App code is same-realm, no iframe in
  v1; no CSP obstacle expected for inline styles/DOM APIs. Unverified against
  the user's exact deployment — record as capture gap.
- **R7 — STUCK semantics (informational).** `stuck` is a real server status
  (11 occurrences in the live sample) produced by stuck detection; it is not
  transient-retry. Treating it as attention-worthy (Stalled/Needs you) is right.

## 6. Open questions (for architect / PM)

- **Q1 — Taxonomy reconciliation (R1):** when server attention is present, do we
  display server groups verbatim (stuck counted as Needs you) or apply the
  brief's taxonomy uniformly (Stalled its own bucket)? Recommendation: uniform
  app-side classification from raw status in both modes; server attention used
  only to enrich (e.g. `ask` text for Needs-you rows).
- **Q2 — Project "goal" line:** projects have no `goal`; use `description`
  (often empty) or coordinator conversation title? Recommendation: description
  if non-empty, else hide the line.
- **Q3 — Coordinator rows:** should the coordinator conversation appear in the
  per-project table (it has its own attention/resolved state) or be excluded?
  Server returns it separately; recommendation: include, marked as coordinator.
- **Q4 — `waiting_for_confirmation` / `deleting` mapping:** brief doesn't list
  them. Recommendation: waiting_for_confirmation→Needs you (matches server),
  deleting→hidden or Other.
- **Q5 — Fallback hint UX:** when /api/projects 404s, show a hint naming
  `PATCH /api/settings/experimental/projects {"enabled": true}` — confirm the
  app should NOT attempt the PATCH itself (brief says hint only; read-only
  dashboard is a stated non-goal for mutations).
- **Q6 — Testing venue:** unit tests can run here (Vitest + host double per
  skill); live install/enable testing is possible on this server but the user
  performs final install on their tailnet box. Confirm QA stage should use
  mocked fixtures + optional local live run, and leave real install to the user.

## 7. Capture gaps

- The user's actual deployment (office-pc-linux tailnet, :4180) was NOT probed —
  only this environment's stack (1.64.1). Field shapes assumed identical; the
  user's version is unknown. Tolerant parsing covers minor drift.
- Standalone `dashboard.html` prototype / skill `openhands-agent-dashboard-v1`
  not present in this environment; brief's spec used as authoritative.
- No screenshots taken (no production code yet); visual acceptance happens in
  later stages.
- CSP behavior of the user's deployment unverified (R6).
- `docs.openhands.dev` Apps (Beta) / Projects pages cited by the brief were not
  fetched (network docs not required; skill references + live server source are
  authoritative and were used instead).

## 8. Evidence index

- `.agents/research-fixtures/projects.json` — GET /api/projects (12 projects).
- `.agents/research-fixtures/project-conversations.json` — GET /api/projects/{id}/conversations (coordinator + 3 members).
- `.agents/research-fixtures/conversations-search.json` — GET /api/conversations/search (2 items, trimmed).
- `.agents/research-fixtures/experimental.json` — GET /api/settings/experimental (projects flag enabled:true).
- `.agents/research-fixtures/server-info.json` — GET /server_info (v1.64.1).
- `.agents/research-fixtures/settings.json` — trimmed GET /api/settings (credentials masked/redacted).
- `.agents/research-fixtures/openapi.json` — trimmed openapi (search params, status + sort enums).
- `/opt/agent-canvas/node_modules/@openhands/extensions/skills/canvas-extension-api/` — SKILL.md, references/v1-contract.md, packaging-recipes.md, backend-safety.md, acceptance-checklist.md, testing-and-installation.md, native-design.md, scripts/validate-extension.mjs.
- `/usr/local/lib/python3.13/site-packages/openhands/agent_server/projects_router.py` — ProjectAttention enum (:144), status→attention map (:161), _attention derivation (:462), 404-when-off gate (:118), response models (:274, :300, :359), experimental/no-schema note (:131).
- `/usr/local/lib/python3.13/site-packages/openhands/agent_server/persistence/models.py:675` — ProjectItem fields.
- `/usr/local/lib/python3.13/site-packages/openhands/agent_server/canvas_extensions/manifest.py:253-292,352` — manifest model incl. `icon` SVG field.
- `/usr/local/lib/python3.13/site-packages/openhands/agent_server/experimental_features_router.py:22-56` — /api/settings/experimental routes.
- `/usr/local/lib/python3.13/site-packages/openhands/agent_server/models.py:91-97` — ConversationSortOrder enum.
- `/opt/agent-canvas/frontend/assets/` — canvas-extensions runtime bundles; `/conversations/${id}` route templates.