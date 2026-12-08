# Installing Agent status

You perform the install and enable yourself, on your own Agent Canvas. There
is no server to deploy, no npm, and no build step — the app is three files
(`canvas-extension.json` + `extension.js` + `icon.svg`) at the root of
[github.com/TheJamLabs/openhands-dashboard](https://github.com/TheJamLabs/openhands-dashboard).

## Prerequisites

| Prerequisite | Why |
|---|---|
| Self-hosted Agent Canvas with agent-server **≥ 1.64.1** | The `/api/conversations/search` + tags + projects response shapes the app reads were verified against 1.64.1 |
| Canvas UI with **Customize › Apps** (beta Apps API, host API 1) | The install/enable/trust flow |
| The repo readable by your Canvas backend, **or** the three files vendored locally | The repo is **private**; a backend that cannot authenticate to GitHub must vendor the files (Path B) |
| Projects experimental flag — *optional* | Settings → Experimental features → Projects. On: full functionality. Off: the app works in fallback mode with the documented differences ([user guide](user-guide.md#two-data-modes-projects-vs-fallback)) |
| Nothing else | No npm, no build, no database, no sidecar, no network egress beyond your local agent-server |

## Path A — install from GitHub (recommended)

1. In Agent Canvas, open **Customize › Apps › Add app**.
2. Source: `github:TheJamLabs/openhands-dashboard` (the repository root — no
   sub-path/`repo_path` needed).
3. **Install**, then **Enable**.
4. When prompted, **accept the trust notice**. The app runs as same-realm
   JavaScript in your Canvas session with your session's authority over the
   agent-server. It reads freely (GET requests only for status data,
   verified by its test suite and a security audit); its write paths are the
   opt-in Resume button / off-by-default Auto-recover toggle (restarting your
   own stopped conversations) and workflow stage kickoffs (creating a new
   conversation for the next stage), all at your explicit request. Trust is
   your call.
5. **Reload the page.** *Agent status* appears in the navigation; open it.

## Path B — backend-local path (vendored)

Use when your backend cannot reach GitHub, or you want an offline pin:

1. Copy the three app files from the repo root to a directory the Canvas
   backend can read, e.g. `~/apps/agent-status/`:
   - `canvas-extension.json`
   - `extension.js`
   - `icon.svg`
2. **Customize › Apps › Add app** → Backend-Local Path → that directory.
3. Same enable → trust → reload steps as Path A.

To pin a specific version, copy the files from a release tag instead of
`main`, e.g.:

```bash
git show v0.1.0:extension.js > ~/apps/agent-status/extension.js
```

## Post-install verification checklist

1. **Sidebar** — "Agent status" appears in the navigation after the reload.
2. **Page renders** — opening it loads the status board at the app's route
   (app id `agent-status`, page `status`); the summary bar shows the six
   bucket counts.
3. **Freshness** — the last-updated timestamp ticks within one poll interval
   (default 15s).
4. **Mode banner** — with the Projects flag off, the fallback hint banner
   appears; with it on, project cards carry real names and coordinator
   badges.
5. **Deep links** — clicking a conversation title opens that conversation in
   Canvas.
6. **No automatic mutations** — every request the app makes on its own is a
   `GET /api/...` (check the browser network tab). The `POST`s are
   `POST /api/conversations/{id}/run` (only when you press **Resume** or
   Auto-recover is enabled — off by default) and `POST /api/conversations`
   (only for workflow stage kickoffs, manual button or off-by-default
   auto-kickoff).

## If something looks wrong

| Symptom | Likely cause |
|---|---|
| App not in sidebar | Not enabled, trust not accepted, or the page wasn't reloaded |
| Error panel with Retry | Agent-server unreachable/misorigin from the browser, or a non-404 API failure; the panel's detail text is the server's own message |
| Fallback banner + id-titled cards | Projects experimental flag is off — expected, not a fault |
| Truncation notice | More than 1,000 conversations updated recently; the fallback cap binds (see [limitations](limitations.md)) |
| Chronic stale banners | Server load, not the app — check the agent-server box before changing anything |

## Disable, uninstall, rollback

- **Disable** (instant): Customize › Apps → *Agent status* → disable. The
  teardown is clean — no stray DOM, timers, or listeners.
- **Uninstall**: removes the app registration entirely. The only residue is
  browser-local `localStorage` keys (`agent-status::v1::…`), harmless to
  leave or clear.
- **Roll back to a previous version**: Path A — re-point the app at an older
  tag (e.g. `v0.1.0`); Path B — replace the three vendored files with the
  older tag's copies, then reload. The app stores no data of its own beyond
  browser-local preferences, so there is nothing to migrate and rollback
  cannot lose data.

Full operator detail (CI gates, release tagging, observability) is in
[runbook.md](runbook.md).