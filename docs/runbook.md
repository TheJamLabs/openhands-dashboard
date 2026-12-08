# Operator runbook — agent-status

Deployment shape in one line: **there is no server to deploy.** The app is a
single self-contained browser ESM Canvas Extension; "shipping" is a git push
to `main`, and "installing" is the user pointing their own Agent Canvas at it
(the user performs install/enable themselves — operators never do it for
them). Source of truth for the ops design: `.agents/ops.md`.

## CI gates

`.github/workflows/ci.yml` runs on every push and PR targeting `main`:

1. `actions/checkout@v4` + `actions/setup-node@v4` (Node 20 — matches the
   vitest 5 floor)
2. `npm ci` — lockfile-reproducible dev deps (vitest 5.1.2, jsdom)
3. `npm test` — the vitest suite (197 tests at v0.5.0)
4. `node .github/scripts/validate-extension.mjs .` — the static Canvas App
   gate

**"Green" means:**

| Gate | Command | Expected |
|---|---|---|
| Tests | `npm test` | 9 suites, 197 tests passed (v0.5.0), exit 0 |
| Static validation | `node .github/scripts/validate-extension.mjs .` | `Canvas App validation passed`, exit 0 |
| Dependency audit (optional, pre-release) | `npm audit --omit=dev` | 0 vulnerabilities (the shipped app has zero runtime deps) |

There is **no build step**: `extension.js` is the shipped artifact,
byte-for-byte what CI and the host execute.

**Vendored validator maintenance rule:** `.github/scripts/validate-extension.mjs`
is a byte-identical copy of the canonical script from `@openhands/extensions`
(skills/canvas-extension-api/scripts). When the extensions package updates it,
re-copy and keep the two byte-identical.

A red CI on `main` means the shipped app is broken — treat it as blocking for
the next install.

## Versioning & releases

- **Source of truth:** `"version"` in `canvas-extension.json` (semver,
  currently **0.1.0**), mirrored in `package.json` (dev metadata only). The
  validator enforces the semver shape.
- **Bump rules:**
  - **MAJOR** — breaking change to the host contract (manifest
    `schema_version` or host API bump, `contributes.pages` route/id change,
    removal of a bucket or control).
  - **MINOR** — new user-visible behaviour (new bucket, new setting, new page).
  - **PATCH** — bug fixes, copy changes. Test-only or ops-only changes do not
    require a bump, but any change to `extension.js` or
    `canvas-extension.json` a user could observe warrants at least a PATCH so
    installed instances can tell versions apart.
- **Cutting a release:** bump both version fields in one commit, then tag:

  ```bash
  git tag -a v0.1.0 -m "agent-status v0.1.0" && git push origin v0.1.0
  ```

  Tags are `v<semver>` matching the manifest. No GitHub Release object, no
  artifacts, no changelog automation — the tag is the rollback handle.

## Rollback

**Instant rollback = disable.** Customize › Apps → *Agent status* → disable.
Lifecycle teardown is verified clean (no stray DOM, timers, or listeners —
R-09 lifecycle tests). Uninstall removes the app registration entirely.

**Revert to a previous version:**

- *GitHub-source installs:* re-point the app at an older tag/commit (e.g.
  `v0.1.0`), or disable and re-add from that ref.
- *Vendored installs:* replace the three files with the older tag's copies
  (`git show v0.1.0:extension.js > …`), then reload.

**Data safety:** the app never mutates the server on its own. Its write paths
are explicit and opt-in: the **Resume** button / off-by-default **Auto-recover**
toggle (`POST /api/conversations/{id}/run`, restarting the user's own stopped
conversations at their explicit request — the automatic sweep skips
coordinators) and workflow stage kickoff (`POST /api/conversations`, creating
a new conversation for the next stage; manual button or off-by-default
per-project auto-kickoff). It stores nothing outside
browser-local `localStorage` (poll interval + expanded cards + auto-recover
flag, namespaced `agent-status::v1::…`), and owns no database or files.
There is nothing to migrate in either direction; rollback cannot lose data.

**Trigger guidance:** any post-install regression traceable to the app (vs
the host/server) → disable first (instant), then bisect via tags.
Host-side regressions (agent-server upgrade) are not this app's rollback
surface.

## Observability

**From the app (in-UI, by design — no telemetry, no logging service):**

- **Last-updated timestamp** in the header — the primary liveness signal.
- **Stale banner** when polls fail repeatedly; **error panel** with the
  server's detail text and a Retry control when a tick fails outright.
- **Per-card degradation:** one project failing shows an error inside its own
  card only (`Promise.allSettled` fan-out) — the rest of the board stays live.
- **Truncation notice** in fallback mode when the 1,000-conversation cap binds.
- Poll cadence is user-selectable (5s/15s/60s/off) and pauses while the tab
  is hidden, so idle tabs generate no load.

**From the host (the user's box):**

- agent-server logs are the server-side view of the app's GET traffic; the app
  adds at most ~10 requests per tick in fallback mode (bounded by the 10-page
  cap).
- Browser devtools Network tab: every request the app makes is visible and is
  a GET.

**Explicitly absent:** no analytics, no error reporting, no telemetry, no
cookies; the only persistent state is browser-local `localStorage`. There is
nothing to scrape or alert on — the user watches the board itself.

## Trust surface (for future maintainers)

Host API 1 has **no sandbox**: enabled app code is trusted same-realm
JavaScript with the ambient authority of the user's Canvas session (RA-S2,
platform-inherent). Keep the app single-file, dependency-free, and auditable;
any proposal to add a runtime dependency is an architecture rework, not a
routine change. The app holds no credentials — auth is supplied entirely by
the `host.agentServer.request` helper with root-relative paths only.