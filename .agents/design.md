# Design brief — agent-status (Agent Canvas App)

Stage: designer (kickoff-project pipeline). Date: 2026-12-06.
Inputs: `.agents/requirements.md` (R-01…R-13, WL-01…WL-17), `.agents/architecture.md`
(amended; §5 classifier, §8 render structure, §13 designer handoff),
canvas-extension-api skill `references/native-design.md` (token map, recipes).
No production code exists. No prior `DESIGN.md` — seeded by this run (repo root).
No `GLOSSARY.md` — terminology defined in §7 below; a GLOSSARY may be minted
later if the project grows. Hindsight bank `coding-agent::openhands-dashboard`
does not exist yet; per pipeline, first retain happens at the hindsight stage
(capture note recorded in `.agents/pipeline.md`).

---

## 1. Direction

**A calm, dark-native status board that answers one question in one glance —
"what needs me?" — and never asks for a second look to explain itself.**
Every visual decision serves that: attention states are colour-coded *and*
icon/label-paired, counts reconcile everywhere, and the page stays quiet
(uniform density, one dominant action) so the tinted rows and emphasized chips
are the only things that move in the visual field. This is the user-story value
of US-1/US-2/US-5 made visual: the board is trusted at a glance, actionable
rows are findable in seconds, and failures degrade to a readable banner rather
than a blank page.

The page must read as part of Agent Canvas: host `--oh-*` tokens with literal
dark fallbacks, restrained density, no gradients/glass/shadows, no second page
shell (Canvas owns `<main>`, scroll, and the outer background).

### Settled decisions this brief honours (not re-openable)

- L1 Stalled is its own bucket; L2 fallback cap 1,000 unique + truncation
  notice; L3 coordinator flagged + counted; L4 description-only goal line;
  L5 polling 5/15/60/off, default 15 s, hidden-tab pause.
- Brief's emoji convention is the display contract:
  **🔴 Needs you · 🟠 Stalled · 🟢 Working · 🔵 Idle · ⚪ Resolved** (+ ⚫ Other
  when non-zero). Where this diverges from architecture §13's hint (Working =
  primary gold, Resolved = success green), the user's emoji spec wins: the
  emoji names are colour words, and a gold "Working" chip next to a 🟢 emoji
  would contradict itself. Host gold `--oh-color-primary` is therefore reserved
  for the single dominant action (Refresh), per native-design's one-primary rule.

## 2. Surfaces (mapped to work-list items)

| Surface | Work items | Requirement |
|---|---|---|
| Page shell + header (title, subtitle, controls) | WL-11, WL-13 | R-06, R-07 |
| Global summary bar (six bucket chips) | WL-11 | R-06 |
| Project card (header: name-or-id, description line, per-card counts, Coordinator badge; expand/collapse) | WL-11 | R-04, R-06 |
| Agent table row (title link, bucket chip, raw status, relative time, ask text) | WL-11 | R-05, R-06 |
| Banners: truncation notice, flag-off hint, stale-on-error | WL-11, WL-12 | R-05, R-08 |
| Page-level error panel with Retry | WL-12 | R-08 |
| Loading skeletons + empty states | WL-11, WL-12 | R-06, R-08 |
| Controls: Refresh button, poll-interval select, "Updated …" timestamp | WL-11, WL-13 | R-07 |
| Footer (lastUpdated + mode indicator) | WL-11 | R-06 |
| Accessibility & phone layout (cross-cutting) | WL-14 | R-10 |

## 3. System deltas vs DESIGN.md

DESIGN.md is seeded by this run, so everything below is the seed, not a delta.
All tokens are defined once on `.agent-status-root` (never `:root`), each as
`var(--oh-*, <literal>)` per D13.

### 3.1 Colour tokens

**Host-derived (semantic, with fallbacks from native-design.md):**

| Token | Host var | Fallback | Use |
|---|---|---|---|
| `--as-surface` | `--oh-color-base-secondary` | `#21252F` | cards, chips, controls, banners |
| `--as-surface-raised` | `--oh-surface-raised` | `#2C313F` | hover rows, expanded card interior accents |
| `--as-text` | `--oh-contrast` | `#FFFFFF` | headings, counts, titles |
| `--as-text-secondary` | `--oh-foreground` | `#EEF2F7` | body, row text |
| `--as-text-muted` | `--oh-muted` | `#A3B0C4` | descriptions, timestamps, hints |
| `--as-text-dim` | `--oh-text-dim` | `#7E8A9E` | raw-status text, mode indicator, zero-count chips |
| `--as-border` | `--oh-border` | `#4B5468` | control borders |
| `--as-border-subtle` | `--oh-border-subtle` | `#383F50` | in-card dividers, table row separators |
| `--as-focus` | `--oh-focus` | `#FFFFFF` | focus ring colour |
| `--as-primary` | `--oh-color-primary` | `#C9B974` | Refresh button surface only |
| `--as-on-primary` | `--oh-accent-foreground` | `#0B0E14` | Refresh button text |
| `--as-danger` | `--oh-danger` | `#E76A5E` | Needs-you accents |
| `--as-success` | `--oh-success` | `#A5E75E` | Working accents |

**Bucket tokens (app-defined, literal — no host token exists for these):**
Each bucket gets a colour token plus a derived soft tint via
`color-mix(in srgb, <colour> 14%, var(--as-surface))` for row backgrounds and
`color-mix(… 22%, transparent)` for chip borders. `color-mix` is baseline in
all target browsers; where unsupported the tint degrades to `--as-surface`
(acceptable — colour is never the sole signal).

| Bucket | Token | Literal | Chip treatment | Row tint |
|---|---|---|---|---|
| Needs you | `--as-bucket-needs` | `#E76A5E` (= danger) | dot 🔴 + bold label + count; chip border 22% | tinted 14% |
| Stalled | `--as-bucket-stalled` | `#F0955A` (orange; derived warm-mid, distinct from danger red) | dot 🟠 + bold label; chip border 22% | tinted 14% |
| Working | `--as-bucket-working` | `#A5E75E` (= success) | dot 🟢 + label; normal chip | none |
| Idle | `--as-bucket-idle` | `#6FA8DC` (cool blue literal — no host blue token exists) | dot 🔵 + label; normal chip | none |
| Resolved | `--as-bucket-resolved` | `#A3B0C4` (= muted grey; ⚪ reads as neutral) | dot ⚪ + label; muted chip | none |
| Other | `--as-bucket-other` | `#7E8A9E` (= dim; ⚫ dimmest) | dot ⚫ + label; dimmest chip; chip hidden when count = 0 | none |

Colour-blind safety: every chip and row carries the emoji dot **and** the text
label; the two emphasized buckets (Needs you, Stalled) additionally differ by
weight (bold) and by row tint, so red/green confusion cannot lose the signal.
Needs-you red `#E76A5E` vs stalled orange `#F0955A` are separated by lightness
as well as hue (verifiable in a greyscale screenshot).

### 3.2 Typography

System stack only: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
monospace (`ui-monospace, "SF Mono", Menlo, Consolas, monospace`) for
fallback-mode project ids and the raw execution status text (it is a machine
string; mono signals "raw data" and aligns columns).

| Role | Size / weight |
|---|---|
| Page title (h1) | 20px / 600, tracking-tight, `--as-text` |
| Card title (h2) | 15px / 600, `--as-text` |
| Subtitle, description line, ask text | 13px / 400, `--as-text-muted` (ask text `--as-text-secondary`) |
| Chip label, row title, counts | 13px / 500 (counts 600) |
| Raw status, timestamps, hints, footer | 12px / 400, `--as-text-dim` / `--as-text-muted` |

### 3.3 Spacing, radius, effects

- Spacing scale (4px base): 4 / 8 / 12 / 16 / 24 / 32.
- Section gaps 24px between major blocks (summary bar → cards); 12–16px within.
- Radius: 8px controls (button, select, chips), 12px cards and banners.
- Page padding: 16px, 24px ≥640px; content column `max-width: 64rem`, centered.
- Effects: none beyond a 75ms `background-color/border-color/opacity`
  transition on interactive elements, wrapped in
  `@media (prefers-reduced-motion: reduce) { transition: none }`. No shadows,
  no gradients, no glass. Skeleton pulse uses opacity only, same reduced-motion
  guard.

## 4. Per-surface layout & states

All under `.agent-status-root`; Canvas owns the outer shell — no nested
`<main>`, no `h-screen`, no global background.

### 4.1 Header

`h1 "Agent status"` + one-line subtitle ("Live view of your agents — read-only")
on the left; controls on the right (`flex-wrap`, stacked below 640px):
**Refresh now** (primary, the page's single dominant action) and the poll
select (secondary field, labelled "Refresh every", options 5s/15s/60s/Off).
Timestamp line under the title: `Updated 12:04:31 · every 15s` (12px muted).

States: Refresh disabled while a refresh is in flight (opacity 0.6,
`cursor: not-allowed`); select shows persisted choice; `off` still allows
manual Refresh.

### 4.2 Summary bar

One row of six chips, wrapping (`flex-wrap`, gap 8px); each chip = emoji dot +
bold label + count, on `--as-surface` with a 1px bucket-colour border at 22%
mix. Needs-you and Stalled chips are emphasized: full-strength border, bold
count, and — when count > 0 — the 14% tint fill. Zero-count chips render dim
(`--as-text-dim`, no tint) so the eye skips them. Other chip is hidden entirely
when count = 0. Region is `aria-label="Global status counts"` and is **not**
`aria-live` (polled content must not spam screen readers).

Loading state: six skeleton chips (same size, `--as-surface-raised`, opacity
pulse) — never a flash of zero counts.

### 4.3 Banners (truncation / flag-off hint / stale)

Full-width, 12px radius, `--as-surface` background, 1px border, 13px text:

- **Truncation notice** (fallback cap hit): subtle border (`--as-border`),
  muted text: "Showing the N most recently updated conversations (cap 1,000)."
  N = unique displayed count.
- **Flag-off hint** (fallback mode): same anatomy, text names the toggle:
  "Projects API is off — showing tag-based fallback. Enable it under Settings →
  Experimental features → Projects." Display-only; no button, no link that
  mutates.
- **Stale-on-error**: danger-tinted variant (border `--as-danger` at 40%, text
  `#E7B7AE`-class warm tone or `--as-text`), wording: "Last updated X ago —
  refresh failed. Showing the last good snapshot." Old data stays fully
  visible beneath.

### 4.4 Project cards

One card per project, stacked (single column at all widths — cards contain
tables; a multi-column grid would fragment the scan path; desktop width is
absorbed by the 64rem column). Card = `--as-surface`, 1px `--as-border-subtle`,
12px radius, 16px padding.

Card header is a real `<button aria-expanded>` spanning the full card width
(tap target ≥36px): project name (h2) or, in fallback mode, the truncated
project id in monospace; description line below when non-empty (L4); a
"Coordinator" badge (12px pill, `--as-surface-raised`, muted text) when the
project's coordinator row is present (projects mode only); per-card bucket
counts as small chips (same anatomy as global chips, compact: dot + count,
label via `title`/`aria-label`); a chevron (▸/▾ text glyph, rotates or swaps)
at the right edge.

Expanded body: agent table.

### 4.5 Agent table rows

Rows separated by 1px `--as-border-subtle`. Each row (min-height 40px, ≥36px
tap target):

1. **Title** — real `<a href="/conversations/{id}">`, `--as-text`, 13px/500,
   ellipsis-truncated with `title` attribute for the full string; focus-visible
   ring; hover underline.
2. **Bucket chip** — compact (dot + short label), bucket colours.
3. **Raw execution status** — monospace 12px `--as-text-dim`, verbatim server
   string (e.g. `waiting_for_confirmation`).
4. **Relative time** — "3m ago" style, 12px muted, right-aligned.
5. **Ask text** (Needs-you rows only) — second line, 13px `--as-text-secondary`,
   italic-free, prefixed with the question mark implied by the bucket; capped
   ~200 chars with ellipsis (B1).

Row tint: Needs-you and Stalled rows get the 14% bucket tint background;
hover raises any row to `--as-surface-raised`. Per-card error replaces the
table body with a single error row (message + "will retry on next refresh").

### 4.6 Error panel (page-level)

Centred panel (12px radius, `--as-surface`, 1px `--as-danger`-at-40% border):
title "Can't reach the agent server", the failed request kind + message
(13px muted, monospace detail line), and a **Retry** primary button. Shown
only when no prior good snapshot exists; otherwise the stale banner (§4.3)
applies.

### 4.7 Empty states

Centred, one card-shaped panel: "No projects yet" (projects mode) / "No
conversations found" (fallback), 15px `--as-text` title + 13px muted hint line
(no CTA — the app is read-only; the hint names where content would come from,
e.g. "Start a conversation in Agent Canvas to see it here").

### 4.8 Footer

One line, 12px `--as-text-dim`: `Updated HH:MM:SS · mode: projects API` or
`mode: fallback (tags)`. The mode indicator is informational, not a control.

### 4.9 Responsive & keyboard (R-10, acceptance criteria)

- **Phone (~390px)**: header stacks (controls below title, full-width select);
  chips wrap to 2–3 rows; cards and banners full-width; row layout collapses —
  title on line 1, chip + raw status + time on line 2 (flex-wrap within the
  row); ask text full-width line 3. No horizontal scroll anywhere.
- **Desktop**: everything as §4.1–4.8 within the 64rem column; controls inline
  right of the title.
- **Keyboard**: tab order = controls → chips (static, skipped) → card
  expand/collapse buttons → row links; `:focus-visible` ring = 2px
  `--as-focus` at 60% mix outline with 2px offset, on every interactive
  element; `aria-expanded` mirrors card state; expanded state persisted per
  project id (localStorage, namespaced per D14).

## 5. State inventory (what the visual-reviewer photographs)

| State | Trigger | Visual |
|---|---|---|
| Loading (first paint) | before first successful probe | skeleton chips + 2 skeleton cards, opacity pulse |
| Ready — projects mode | 200 on /api/projects | full board |
| Ready — fallback mode | 404 on /api/projects | board + flag-off hint banner; card titles monospace ids; no coordinator badges |
| Empty | zero projects / zero conversations | §4.7 panels |
| Error (no snapshot) | first-load failure | §4.6 panel with Retry |
| Stale-on-error | refresh failure with snapshot | §4.3 danger banner over retained data |
| Truncated | fallback cap hit | §4.3 notice with unique N |
| Per-card error | one project request fails | that card's body = error row; rest of page normal |
| Refresh in flight | refresh running | Refresh disabled (opacity 0.6); no other change |

## 6. Visual acceptance criteria (screenshot-checkable)

These are what the visual-reviewer verifies pixel-wise against this brief and
DESIGN.md:

1. **Glance test**: in the ready state, Needs-you and Stalled chips are the
   only elements with tint fills and bold counts; a screenshot read at a
   glance identifies "what needs me" without reading body text.
2. **Emoji+label pairing**: every bucket chip shows its emoji dot, its text
   label, and its count; no bucket is signalled by colour alone. In a
   greyscale-converted screenshot, Needs-you vs Stalled remain distinguishable
   (lightness difference) and every chip remains readable by its label.
3. **Tinted rows**: Needs-you and Stalled rows carry a visible tint; Working /
   Idle / Resolved rows do not. Tint is subtle (row text stays ≥ the same
   contrast as untinted rows).
4. **Token fidelity**: page surfaces match Canvas dark defaults — card
   background ≈ `#21252F`, page background is the host's (app paints none),
   borders are cool grey, the only gold element is the Refresh button. No
   gradients, shadows, or glass anywhere.
5. **Density**: uniform 16px card padding, 8px chip radius, 12px card radius,
   consistent 4px-base spacing rhythm; row heights uniform.
6. **Phone (≈390px)**: no horizontal scrollbar; chips wrap; header controls
   stack; row secondary info wraps below the title; all tap targets ≥36px
   (measurable on expand buttons, Refresh, select, links).
7. **Focus**: tabbing shows a visible ring on every interactive element
   (screenshot of focused Refresh, focused select, focused card toggle,
   focused row link).
8. **State coverage**: the nine states in §5 each have a screenshot; the
   loading state shows skeletons, never zero counts; the stale banner keeps
   data visible beneath it; the error panel's Retry is the single accent.
9. **Deep links**: row titles render as anchors (underline on hover/focus),
   href = `/conversations/{id}`.
10. **Raw status visible**: each row shows the verbatim execution status in
    monospace next to the bucket chip.

## 7. Terminology & tone

No GLOSSARY.md exists; this is the seed vocabulary (UI copy must use these
exact terms):

| Term | Meaning in UI |
|---|---|
| Needs you / Stalled / Working / Idle / Resolved / Other | the six buckets, exact labels, exact display order |
| Refresh now / Refresh every | control labels (button / select) |
| Updated … | timestamp line prefix |
| Coordinator | badge on the coordinator row (projects mode only) |
| Unassigned | fallback-mode pseudo-project for conversations without a `project` tag |
| Projects API / fallback (tags) | the two mode indicator values |

Tone: terse, factual, no exclamation marks, no anthropomorphism. Errors state
what failed and what happens next ("will retry on next refresh"). The app
never implies it can act — every copy is observational (read-only product).

## 8. Deferred / risk-accepted

- **No light theme.** Host is dark-native; fallbacks are dark values. A light
  theme would double the palette with no stated need. Risk-accepted.
- **No animation beyond 75ms state transitions.** A status board that moves
  distracts; skeletons pulse, everything else is still. Risk-accepted.
- **Single-column cards at all widths.** A responsive card grid was considered
  and rejected: tables inside cards make multi-column layouts fragment the
  scan path, and the 64rem column already bounds desktop density.
- **Stalled orange `#F0955A` is app-invented** (no host warning token in the
  map). If the host later ships `--oh-warning`, swap the literal for it —
  recorded as a DESIGN.md revision note, not a change now.
- **Idle blue `#6FA8DC` is app-invented** for the same reason; same swap path.
- **No custom illustration for empty states** — text-only panels; the brief
  supplies no brand assets and inventing art would violate the native
  restraint rule.
- **Hindsight memory**: bank does not exist; retain deferred to the hindsight
  stage per pipeline (capture gap recorded in pipeline.md).