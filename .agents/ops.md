# Ops plan — agent-status (devops stage)

Repo: github.com/TheJamLabs/openhands-dashboard (private) · branch `main`
Delivered state: QA PASS (0 Blocking, RA-Q1…RA-Q14), Security PASS (0 Blocking, RA-S1…RA-S6),
Visual PASS after one fix round (RA-V1…RA-V6). 101 vitest tests green; Canvas App static
validation passes (re-verified at this stage, 2026-12-06).

Deployment shape in one line: **there is no server to deploy.** The app is a single
self-contained browser ESM Canvas Extension; "shipping" is a git push to `main`, and
"deploying" is the user pointing their own self-hosted Agent Canvas at the app directory
(R-13: the user performs install/enable themselves — this plan must never do it for them).

---

## 1. Build & test pipeline

### What "green" means

| Gate | Command | Expected |
|---|---|---|
| Unit/integration tests | `npm test` (vitest run) | 6 suites, **101 tests passed**, exit 0 |
| Canvas App static validation | `node .github/scripts/validate-extension.mjs .` | `Canvas App validation passed`, exit 0 |
| Dependency audit (optional, pre-release) | `npm audit --omit=dev` | 0 vulnerabilities (shipped app has zero runtime deps; `npm audit` with no deps is trivially 0) |

There is **no build step**: `extension.js` is the shipped artifact, byte-for-byte what CI
and the host execute. "Build" = the repo checkout.

### CI (added this stage — ops config, not production code)

`.github/workflows/ci.yml` runs on every push and PR targeting `main`:

1. `actions/checkout@v4` + `actions/setup-node@v4` (Node 20 — matches vitest 5 floor)
2. `npm ci` (lockfile-reproducible dev deps: vitest 5.1.2, jsdom)
3. `npm test` — the 101-test suite
4. `node .github/scripts/validate-extension.mjs .` — the static Canvas App gate

The validator is **vendored** at `.github/scripts/validate-extension.mjs`, copied
byte-for-byte from `@openhands/extensions` (skills/canvas-extension-api/scripts) because
the canonical script lives in the host install, not this repo. It uses only Node builtins
(`node:fs/promises`, `node:path`), so no npm install is needed for it. **Maintenance rule:**
when the extensions package updates the script, re-copy it and keep the two byte-identical;
the local dev command in AGENTS.md remains the reference.

CI is deliberately minimal: no matrix, no artifacts, no deploy job — there is nothing to
build, package, or publish. A red CI on `main` means the shipped app is broken; treat it
as blocking for the next install.

## 2. Release & versioning

- **Source of truth:** `"version"` in `canvas-extension.json` (semver, currently **0.1.0**),
  mirrored in `package.json` (dev metadata only). The validator enforces the semver shape.
- **Bump rules:**
  - **MAJOR** — breaking change to the host contract (manifest `schema_version` or host API
    bump, `contributes.pages` route/id change, removal of a bucket or control).
  - **MINOR** — new user-visible behaviour (new bucket, new setting, new page).
  - **PATCH** — bug fixes, copy changes, test-only or ops-only changes do **not** require a
    bump (but a release tag should still carry the manifest version in effect).
  - Any change to `extension.js` or `canvas-extension.json` that a user could observe
    warrants at least a PATCH bump so installed instances can tell versions apart.
- **Cutting a release:** bump both version fields in one commit, then tag:
  ```bash
  git tag -a v0.1.0 -m "agent-status v0.1.0" && git push origin v0.1.0
  ```
  Tags are `v<semver>` matching the manifest. No GitHub Release object, no artifacts, no
  changelog automation — the tag is the rollback handle (see §5). First release tag
  (`v0.1.0`) should be cut at the point the user confirms a successful install, or now at
  the documented 0.1.0 state; either is fine, the tag costs nothing.

## 3. Deployment shape (user-performed — R-13)

### Prerequisites

| Prerequisite | Why |
|---|---|
| Self-hosted Agent Canvas with agent-server **≥ 1.64.1** (verified against 1.64.1) | The `/api/conversations/search` + tags + projects shapes the app reads |
| Canvas UI with **Customize › Apps** (beta Apps API, host API 1) | Install/enable/trust flow |
| Repo readable by the Canvas backend, **or** the three app files vendored locally | Repo is **private** (RA-Q11); a backend that cannot authenticate to GitHub must vendor `canvas-extension.json`, `extension.js`, `icon.svg` |
| **Projects experimental flag** (Settings → Experimental features → Projects) | Optional: full functionality (real project names, coordinator badges, uncapped coverage). Flag off ⇒ fallback mode works with the documented differences (README table) |
| Nothing else | No npm, no build, no database, no sidecar, no network egress beyond the local agent-server |

### Install paths

**Path A — install from GitHub (recommended):**
1. Customize › Apps › **Add app** → source `github:TheJamLabs/openhands-dashboard`
   (repo root; no sub-path/`repo_path`).
2. Install → **Enable** → accept the **trust notice** (the app runs same-realm in the
   Canvas session with ambient agent-server authority — RA-S2; it is read-only, but trust
   is the user's call).
3. Reload the page.

**Path B — backend-local path (vendored):** copy the three app files to a directory the
Canvas backend can read (e.g. `~/apps/agent-status/`), then Customize › Apps › Add app →
Backend-Local Path → that directory. Same enable/trust/reload steps. Use when the backend
cannot reach GitHub or the user wants an offline pin.

### Post-install verification (user checklist)

1. **Sidebar:** "Agent status" appears in the navigation after reload.
2. **Page renders:** opening it loads the status board at the app's route
   (`/extensions/agent-status/status` — app id `agent-status`, page `status`); the global
   summary bar shows the six bucket counts.
3. **Freshness:** the last-updated timestamp ticks within one poll interval (default 15s).
4. **Mode banner:** with the Projects flag off, the fallback hint banner appears; with it
   on, project cards carry real names and coordinator badges.
5. **Deep links:** clicking a conversation title opens that conversation in Canvas.
6. **No mutations:** the app issues GET requests only (verifiable in the browser network
   tab — all requests are `GET /api/...`).

### Failure signature → likely cause

| Symptom | Likely cause |
|---|---|
| App not in sidebar | Not enabled, trust not accepted, or page not reloaded |
| Error panel with Retry | agent-server unreachable/misorigin from the browser, or non-404 API failure; the panel's detail text is the server's own message |
| Fallback banner + id-titled cards | Projects experimental flag off — expected, not a fault |
| Truncation notice | >1,000 conversations updated recently; fallback cap (RA-S3, approved decision 2) |

## 4. Observability

**From the app (in-UI, by design — no telemetry, no logging service):**
- **Last-updated timestamp** in the header — the primary liveness signal.
- **Stale banner** when polls fail repeatedly; **error panel** with the server's detail
  text and a Retry control when a tick fails outright.
- **Per-card degradation:** one project failing shows an error inside its own card only
  (Promise.allSettled fan-out, RA-Q9) — the rest of the board stays live.
- **Truncation notice** in fallback mode when the 1,000-conversation cap binds.
- Poll cadence is user-selectable (5s/15s/60s/off) and pauses while the tab is hidden, so
  idle tabs generate no load.

**From the host (user's box):**
- agent-server logs on the tailnet box are the server-side view of the app's GET traffic;
  the app adds at most ~10 requests per tick in fallback mode (RA-S3 bound).
- Browser devtools Network tab: every request the app makes is visible and is a GET.

**Explicitly absent:** no analytics, no error reporting, no telemetry, no cookies; the only
persistent state is browser-local `localStorage` (poll interval + expanded cards, namespaced
`agent-status::v1::…`, RA-S6). Ops has nothing to scrape or alert on — the user watches the
board itself.

## 5. Rollback

**Instant rollback = disable.** Customize › Apps → *Agent status* → disable. The app's
lifecycle teardown is verified clean (no stray DOM, timers, or listeners — R-09 lifecycle
tests); disabling takes the page out of the sidebar immediately. Uninstall removes the app
registration entirely.

**Revert to a previous version:**
- Path A installs: re-point the app at an older tag/commit (e.g. `v0.1.0`), or disable and
  re-add from that ref. Tags (§2) exist precisely so "previous version" is a name, not a
  SHA hunt.
- Path B installs: replace the three vendored files with the older tag's copies
  (`git show v0.1.0:extension.js > …`), then reload.

**Data safety:** the app is **read-only** — it creates, mutates, and deletes nothing on the
server, stores nothing outside browser-local `localStorage`, and owns no database or files.
There is **nothing to migrate** in either direction; rollback cannot lose data. Uninstall
leaves no residue beyond the user clearing `localStorage` keys if they want (harmless to
leave).

**Rollback trigger guidance:** any post-install regression traceable to the app (vs the
host/server) → disable first (instant), then bisect via tags. Host-side regressions
(agent-server upgrade) are not this app's rollback surface.

## 6. Risk-accepted debt carry-forward (ops tracking)

Items ops should keep visible; none require action now, all are "revisit if…":

| ID | Item | Ops trigger to revisit |
|---|---|---|
| RA-Q1 | Live `/api/conversations/search` timing was a build-container artifact | If the user's box shows chronic stale banners, check server load before app changes |
| RA-Q3/Q4/Q5 | Fallback-mode raw-id titles, broken_items→Other, coordinator not flagged in fallback | Documented in README; revisit only if Projects flag adoption stalls |
| RA-Q11 | Private repo: install needs backend GitHub access or vendoring | If the repo ever goes public or a deploy target lacks GitHub auth, update README §Install |
| RA-Q13 | Hindsight bank `coding-agent::openhands-dashboard` absent | Owned by the hindsight stage (next-next), not ops |
| RA-Q14 | 12-project smoke is not a load test | Revisit if the user's project count grows well past dozens |
| RA-S1 | Dev-only vitest advisories — **fixed** (5.1.2, commit e4bdc08, audit 0) | CI runs `npm ci` from the lockfile; re-run `npm audit` when bumping vitest |
| RA-S2 | Host API 1 same-realm trust model (platform-inherent) | Revisit only if the platform ships a sandboxed host API; ops keeps the app single-file and dependency-free to keep the trust surface minimal |
| RA-S3 | Fallback polling load, bounded (10 pages / 1,000 unique / single-flight / hidden-tab pause) | If the user's conversation volume makes the cap bind often, Projects flag is the fix, not code |
| RA-S5 | Fixtures carry real (non-secret) metadata; repo is private | If the repo ever becomes public, scrub `test/fixtures/` and `.agents/research-fixtures/` first |
| RA-S6 | localStorage persistence (poll interval, expanded cards) | No action; user-clearable, no secrets |
| RA-V1…V6 | Visual risk-accepted (greyscale chip luminance, gold-on-error-panel reading, phone select width, ask-row height, focus-capture defect fixed, sampling artifact) | Purely visual; no ops surface. Emoji-font capture gap (headless chromium has no emoji font) is a *test-harness* limitation recorded in AGENTS.md — future visual passes must verify emoji via DOM, not pixels |
| Dev-only deps | vitest + jsdom are the only npm deps; shipped app has zero | Any proposal to add a runtime dep is an architecture rework, not an ops change |

---

## Deliverables of this stage

- `.agents/ops.md` (this file)
- `.github/workflows/ci.yml` — CI: tests + static validator on push/PR to `main`
- `.github/scripts/validate-extension.mjs` — vendored static validator (byte-identical copy)
- Ledger update in `.agents/pipeline.md` (devops → done)

No production code touched; nothing installed or enabled on any live Canvas instance.