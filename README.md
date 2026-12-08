# agent-status

An **Agent Canvas App** that shows, at a glance, which of your agents
need attention: a global summary bar with six bucket counts
(**Needs you · Stalled · Working · Idle · Resolved · Other**) plus one card
per project with an agent table — deep-linked conversation titles, bucket
chips, raw execution status, time since last activity, and the question text
when an agent stopped on one. Each card also shows a **last-activity**
indicator, a **GitHub repo badge** (when the project's agents have opened
pull requests), and an **agent progress bar** (settled resolved + idle share).

The app reads from your local agent-server API and never mutates anything
on its own: no conversations are created, stopped, or answered automatically.
Its write paths are explicit and opt-in — a **Resume** button on stopped
rows (and the off-by-default **Auto-recover** toggle) that restarts a stopped
conversation via the server's own run endpoint, and **workflow stage
kickoffs** that create a new conversation for the next stage — see the
[user guide](docs/user-guide.md). Install and enable are performed by you,
on your own box.

![The board: summary bar with six bucket chips, project cards, tinted needs/stalled rows](docs/images/16-vb-fix-summary-chips.png)

## Documentation

- **[User guide](docs/user-guide.md)** — what the board shows, the bucket
  taxonomy (and why counts differ from Canvas's own groupings), projects vs
  fallback mode, every UI state, refresh control, deep links, phone usage.
- **[Install walkthrough](docs/install.md)** — both install paths, the
  enable + trust steps, the post-install verification checklist, and a
  symptom → cause table.
- **[Operator runbook](docs/runbook.md)** — CI gates, release tagging,
  rollback, observability.
- **[Known limitations](docs/limitations.md)** — the documented,
  risk-accepted debt carried forward from review.

## Install & enable (your own Agent Canvas)

No npm, no build step — the app is a single self-contained bundle
(`canvas-extension.json` + `extension.js` + `icon.svg`) installed straight
from this repository:

1. In Agent Canvas, open **Customize › Apps › Add app**.
2. Choose the **Backend-Local Path / install from GitHub** source and enter
   `github:TheJamLabs/openhands-dashboard` (the repository root — no
   sub-path/`repo_path` needed).
3. Install the app, then **enable** it.
4. When prompted, **trust** the extension (it runs in your Canvas session
   with access to your agent-server API — reads freely, but its write paths
   (Resume / Auto-recover / workflow kickoff) act on your own conversations
   at your explicit request; trust is your call).
5. Reload the page. **Agent status** appears in the navigation; open it.

To disable or remove: **Customize › Apps**, then disable/uninstall
*Agent status*. Disabling is clean — no stray DOM, timers, or listeners are
left behind.

> Note: the repo is currently **private**. Make it readable by your Canvas
> backend (or vendor the three app files locally) before installing on a box
> that cannot authenticate to GitHub.

## Why my counts differ from Canvas's own groupings

The server groups conversations by its own `attention` values. This app uses
the same inputs but a deliberately different taxonomy, so **the Needs you and
Stalled counts will not match Canvas's own grouping**:

| Case | Canvas/server says | Agent status says | Why |
|---|---|---|---|
| `stuck` conversation | Needs you | **Stalled** | `stuck` is a heuristic and noisy; mixing it into Needs you buries real confirmations. Stalled is its own bucket. |
| `error` conversation | Needs you | **Stalled** | A failure state, not a request for your input. |
| Finished, asking, and resolved | Resolved | **Resolved** | Same as the server — resolved wins over asking. |
| Finished, asking, not resolved | Asking (its own group) | **Needs you** | This app has no separate Asking bucket; an unanswered question is what *you* need to do. The question text is shown on the row. |

Net effect: whenever stuck/error conversations exist, this app's **Needs you
count is lower** than the server's `needs_you` count, and a **Stalled** bucket
appears that the server UI does not have. This is intentional.

## Projects API mode vs fallback mode

The app uses the Projects API when the experimental **Projects** feature is
enabled (Settings → Experimental features → Projects), and otherwise falls
back to reading conversation tags. The board looks the same either way; two
differences are worth knowing (the question text is shown in **both** modes):

| | Projects mode | Fallback mode (flag off) |
|---|---|---|
| Project cards | Real project **names** | Cards titled by project **id** (monospace, truncated) |
| Coordinator row | Flagged with a **Coordinator** badge | **Not flagged** — the fallback source does not identify coordinators |
| Coverage | Every project, exactly | Capped at the 1,000 most recently updated conversations, with a notice when capped |

A display-only hint banner names the setting when the app is running in
fallback mode. The app never changes that setting itself.

## What the app reads

From each conversation it reads the execution status and up to five tag keys:
`project`, `turn`, `resolved`, and `ask` (the question text shown on Needs-you
rows). The remaining tag keys the server defines — `resolvenote`, `prs`, and
`automationid` — are present in the data but **unused** by this app.

Conversations the server itself cannot parse (`broken_items` in the fallback
response) have no execution status and cannot be classified; they are counted
in the **Other** bucket purely to keep totals honest. They are *unparseable
conversations*, not "other activity" — don't hunt for them in the tables.

## Compatibility & development

- **Tested against agent-server 1.64.1** (status reads); the Resume write
  path uses the server's run endpoint as verified on **1.66.0**. The app
  parses responses tolerantly, but behavior on other versions is not
  guaranteed.
- `npm install` / `npm test` in this repository are for **contributors and
  QA only** (Vitest + jsdom test harness). Nothing about running the app on
  your own box requires npm.
- The app requires Canvas host API version **1** and refuses to activate on
  any other version.