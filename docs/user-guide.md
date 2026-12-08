# Agent status — user guide

The **Agent status** app is a sidebar page in Agent Canvas that shows,
at a glance, which of your agents need attention. It reads from your own
agent-server API and never changes anything on its own: no conversations are
created, stopped, or answered automatically. Its write paths are the opt-in
**Resume** button (and the off-by-default **Auto-recover** toggle) and the
workflow **stage kickoffs**, all described below.

![The board: summary bar with six bucket chips, project cards, tinted needs/stalled rows](images/16-vb-fix-summary-chips.png)

---

## What the board shows

- **Summary bar** — six bucket counts for *all* conversations:
  🔴 Needs you · 🟠 Stalled · 🟢 Working · 🔵 Idle · ⚪ Resolved · ⚫ Other.
  The Needs you and Stalled chips are tinted when their count is above zero,
  so problems are visible without reading.
- **One card per project** (plus an "Unassigned" card in fallback mode for
  conversations with no `project` tag). Each card's header shows the project
  name, an expand/collapse toggle, and per-bucket count chips, plus three
  at-a-glance elements:
  - **Last active** — "Last active: 5m ago" (hover for the full timestamp),
    or "No activity" when the project has no conversations with a valid
    activity time. Derived from the most recent activity across the project's
    coordinator and members.
  - **GitHub repo badge** — when the project's agents have opened pull
    requests, a `<owner>/<repo> ↗` badge deep-links to that repository's
    GitHub issues page (new tab; clicking it does not toggle the card). The
    repo is **derived from the pull-request data on the conversation rows** —
    the local API has no repo field — so the badge is hidden until at least
    one well-formed PR exists, and a project spanning two repositories shows
    only the first one found.
  - **Agent progress bar** — the settled share of the project's conversations
    (resolved + idle), with screen-reader progressbar semantics. **This
    reflects agent states, not GitHub issues** — the local API has no issue
    data, so this is not an issue burndown. Hidden for empty or failed cards.

  Expanding a card lists its conversations:
  - **Title** — a deep link; clicking opens that conversation in Canvas.
  - **Bucket chip** — the conversation's bucket (emoji + label).
  - **Raw execution status** — the server's own status string, verbatim
    (e.g. `waiting_for_confirmation`, `finished`), in monospace.
  - **Time since last activity** — relative ("5m ago").
  - **The question text** — when a conversation finished while asking you a
    question, the question is shown on the row (capped at 200 characters).
  - **Coordinator badge** — the project's coordinator conversation is flagged
    (projects mode only; see [Modes](#two-data-modes-projects-vs-fallback)).

![Card close-up: last-active line, GitHub repo badge, and agent progress bar](images/18-card-closeup.png)

- **Header** — the last-updated timestamp ("Updated 14:03:22 · every 15s"),
  a **Refresh now** button, and the refresh-interval selector.
- **Footer** — last update time and the active data mode (`projects API` or
  `fallback (tags)`).

## The buckets

Every conversation is classified into exactly one bucket from its execution
status, resolution, and turn:

| Bucket | Which conversations land here |
|---|---|
| 🔴 **Needs you** | `waiting_for_confirmation`, `paused`, or `finished` while asking a question and not resolved |
| 🟠 **Stalled** | `stuck` or `error` |
| 🟢 **Working** | `running` (and defensively `starting`/`init` from future server versions) |
| 🔵 **Idle** | `idle`, or `finished` with nothing asked and nothing unresolved |
| ⚪ **Resolved** | `finished` and resolved — resolution wins over "asking" |
| ⚫ **Other** | `deleting`, any status this app doesn't recognise, and conversations the server itself could not parse (`broken_items` in fallback mode) |

### Why my counts differ from Canvas's own groupings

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
appears that the server UI does not have. This is intentional, not a bug.

![Needs-you and Stalled rows are tinted; every other row is not](images/02b-tinted-rows-real.png)

## Two data modes: projects vs fallback

The app picks its data source automatically:

- **Projects mode** — used when the experimental **Projects** feature is
  enabled (Settings → Experimental features → Projects). The app reads
  `GET /api/projects` and one request per project. You get real project
  names, coordinator badges, and full coverage.
- **Fallback mode** — when the Projects API is off (the server answers the
  probe with 404 "Projects are turned off"), the app reads conversation tags
  via `GET /api/conversations/search` instead. A hint banner names the
  setting; the app never changes that setting itself.

The board looks the same either way; three differences are worth knowing:

| | Projects mode | Fallback mode (flag off) |
|---|---|---|
| Project cards | Real project **names** | Cards titled by project **id** (monospace, truncated) |
| Coordinator row | Flagged with a **Coordinator** badge | **Not flagged** — the fallback source does not identify coordinators |
| Coverage | Every project, exactly | Capped at the 1,000 most recently updated conversations, with a notice when capped |

Conversations with no `project` tag appear on an **Unassigned** card in
fallback mode.

## UI states

| State | What you see |
|---|---|
| **Loading** (first paint) | Skeleton chips and skeleton cards — never zero counts pretending to be real |
| **Ready** | The full board (projects or fallback mode) |
| **Empty** | "No projects yet" / "No conversations found" with a hint to start a conversation |
| **Error** (nothing loaded yet) | "Can't reach the agent server" panel with the server's own error text and a **Retry** button |
| **Stale** | A danger banner over *retained* data when refreshes keep failing; the banner clears on the next successful refresh |
| **Truncated** (fallback) | Notice: "Showing the N most recently updated conversations (cap 1,000)." |
| **Per-card error** | One failing project shows an error inside its own card only; the rest of the board stays live |
| **Refresh in flight** | The Refresh button is disabled until the request settles |

## Refresh control

- **Refresh now** — one manual refresh; safe to click repeatedly (requests
  are single-flight: a click during an in-flight refresh is ignored, and the
  button is disabled while a request runs).
- **Interval selector** — 5s / 15s / 60s / Off. Default is 15s. Your choice
  persists across reloads (browser-local storage).
- **Off** stops the automatic loop; the manual Refresh button still works.
- Polling **pauses while the tab is hidden** and resumes when you come back,
  so idle tabs generate no load.

## Filter and sort

A filter bar sits between the summary chips and the project cards:

- **Status filter** — an "All statuses" dropdown (Needs you, Stalled, Working,
  Idle, Resolved, and Other when that bucket is non-zero). Only conversations
  in the chosen bucket stay visible; summary counts always reflect *all*
  conversations, so the chips stay truthful while you filter.
- **Title search** — case-insensitive substring match on conversation titles.
  A project card stays visible if its own name matches, even when none of its
  rows do.
- **Card sort** — Needs-you first (default), Stalled first, name A–Z, or last
  active first. The Unassigned card always sorts last.
- **Filter indicator + Clear** — while any filter or search is active, an
  indicator names what is applied and a **Clear filter** button resets the
  status, search, and sort to their defaults. Cards carrying matches
  auto-expand while a filter is active, so you see the hits without clicking.
- Your filter, search, and sort choices persist per backend across reloads.

## Deep links

Conversation titles are links to `/conversations/<id>` in your Canvas — click
one to open that conversation directly. The app constructs no URLs of its
own beyond these same-origin relative links.

## Phone usage

The board is usable at phone widths (~390px): summary chips wrap to multiple
rows, the header controls stack, row details wrap under the title, and tap
targets are at least 36px.

![The board at 390px phone width](images/14-phone-390.png)

## Keyboard access

Every interactive element — Refresh, the interval select, card toggles, and
row links — is natively focusable with a visible focus ring, and card toggles
expose `aria-expanded`. The summary bar is a labelled region.

## Resuming a stopped conversation

Stopped conversations (the **Stalled** bucket) show a **Resume** button.
Pressing it POSTs the server's own run endpoint for that conversation —
the same action as starting it again in Canvas — and the row re-classifies
on the next refresh. The app never resumes anything by itself:

- **Resume** appears only on `stopped` rows; one request per conversation is
  ever in flight, and a failed resume is retried at most once every 1.5 s.
- **Auto-recover** (toolbar toggle, per backend, **off by default**) resumes
  up to 5 stopped conversations per refresh tick. It never touches
  conversations that are already running, and it **skips coordinators** —
  a stopped coordinator is only restarted if you press its Resume button
  manually.

### Seeing when the app stepped in

Every conversation the **automatic** sweep restarts is recorded in an
intervention log, so an automatic recovery is never invisible:

- The restarted row shows a small **↻ auto-resumed** badge with a relative
  time (full timestamp on hover).
- The project card shows a **"N auto-resumes"** indicator next to Last
  active.
- A line under the summary bar shows the total — **"↻ Auto-resumed: N
  (last: Xm ago)"** — and expands to a compact list of recent entries
  (title, project, time).

Honest limitations: the log lives in **this browser's localStorage, per
backend** (it is not shared across devices or browsers); it keeps at most
the **50 most recent** entries and each entry **ages out after 24 hours**
(the badge and counts disappear with it); and it only records restarts made
by the automatic sweep — pressing **Resume** yourself is your own action and
is deliberately not logged.

## Multi-stage workflows

Each project can carry a **workflow**: an ordered list of stages, each with a
title and a prompt/instruction. When the conversation running the current
stage finishes and resolves, the app can advance to the next stage and start
it by creating a new conversation that carries the stage's prompt.

### Setting one up

Open a project card and press **Set up workflow**. The editor opens
pre-populated with the **default template** — the standard OpenHands delivery
pipeline in 8 stages (Research, Architect & review, Product plan, Design,
Implement, Verify, Ship, Report) — each with a ready-to-run prompt. Edit any
stage's title or prompt, reorder with the up/down buttons, add or remove
stages, then choose:

- **Use default** — keep the template as-is and save it.
- **Start from scratch** — clear the template and build your own list.
- **Done** — save whatever is in the editor (including template edits).

Nothing is stored until you pick one of these; closing the editor with the
toggle button discards an unconfirmed template draft. An existing workflow
can be re-populated from the template at any time with **Reset to default**
(also unconfirmed until **Done**). The auto-kickoff checkbox lives in the
same section.

### Advancing stages

- **Auto-kickoff (off by default, per project):** when the conversation
  assigned to the current stage reaches the Resolved bucket (finished +
  resolved), the next refresh advances the stage and — if auto-kickoff is on —
  starts the next one automatically.
- **Manual:** with auto-kickoff off, the card shows a **Start next stage:
  <name>** button and a **Mark stage done** button. Use the button to start
  the next stage's conversation, or mark done to advance without starting
  anything.

### Guardrails

- Exactly one kickoff per stage transition; a stage that already has a
  conversation is never re-kicked-off.
- At most 2 automatic kickoffs per refresh sweep; a failed kickoff backs off
  for 5 seconds per project and shows an inline error — the board itself is
  unaffected.
- While a kickoff is in flight the button shows a transient
  **Starting stage…** state.

### Honest limitations

- **Definitions live in this browser's localStorage**, keyed per backend.
  They are not synced across browsers, devices, or profiles, and clearing
  site data deletes them.
- **Kickoff only happens while the page is open.** The app is a mounted
  extension, not a background service; a resolved stage is only detected on
  the next refresh while the dashboard is open (or when you reopen the tab).
- **The new conversation lands in Unassigned.** The agent-server only lets a
  project's coordinator add members, and this app never mutates membership;
  the stage context rides in the prompt text instead. Assign it to the
  project in Canvas if you need it counted there.

## PR-review flag

Some projects finish their work by opening a pull request and then wait for a
human to review it. The app flags those projects with a **⏳ PR review** badge
so they stand out from projects that are simply idle.

### How it works

- After each refresh, the app looks at the project's conversations that have
  **stopped working** (Idle or Finished) and reads their recent events.
- If any of those events contains a GitHub pull-request link
  (`https://github.com/<owner>/<repo>/pull/<n>`), the project is flagged.
- The global **PR review** line (below the bucket chips, hidden when zero)
  counts flagged **projects**. The flagged project's card shows the ⏳ badge,
  and the conversation that posted the PR gets a **PR posted** marker; hover
  it to see the link.

This is an **additive flag**, not a new attention bucket: a flagged project's
conversations still count toward Needs you / Stalled / Working / Idle /
Resolved exactly as before.

### Guardrails

- Read-only: the scan only issues GET requests and never touches a
  conversation.
- Bounded: at most 10 event pages are fetched per refresh tick, and each
  conversation's result is cached for 60 seconds (re-checked sooner if the
  conversation updates).
- Degrades silently: if the events endpoint is unavailable, the flag simply
  stays off — no error is shown and the rest of the board is unaffected.

### Honest limitations

- **It is a heuristic.** The app cannot ask GitHub whether the PR is still
  open or unapproved, so an already-merged PR still flags the project
  (over-count), and a project whose agents never posted the link in a
  conversation event is missed (under-count).
- **Large boards scan a rotating subset.** With more than 10 scannable
  conversations, the flag may lag until the relevant conversation is re-scanned
  on a later tick.
- **Mounted-only**, like every other feature: scanning happens while the
  dashboard page is open.

## What the app reads

From each conversation it reads the execution status and up to five tag keys:
`project`, `turn`, `resolved`, and `ask` (the question text shown on Needs-you
rows). The remaining tag keys the server defines — `resolvenote`, `prs`, and
`automationid` — are present in the data but **unused** by this app.

For the PR-review flag it additionally reads the recent **events** of
conversations that have stopped working (`GET /api/conversations/{id}/events/search`)
and looks for GitHub pull-request links in them. Events are read-only, bounded
to 10 pages per refresh tick, and cached per conversation for 60 seconds.

Conversations the server itself cannot parse (`broken_items` in the fallback
response) have no execution status and cannot be classified; they are counted
in the **Other** bucket purely to keep totals honest. They are *unparseable
conversations*, not "other activity" — don't hunt for them in the tables.

---

For installation, see [install.md](install.md). For known limitations, see
[limitations.md](limitations.md).