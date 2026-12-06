# DESIGN.md — design standards & guidelines

Standing visual contract for `agent-status` (Agent Canvas App). Seeded
2026-12-06 from the first design run (`.agents/design.md`). Future passes
append dated deltas under "Revision history"; settled sections are law.

## Design principles

- **One-glance hierarchy**: the board answers "what needs me?" first.
  Needs-you and Stalled are the only emphasized, tinted elements; everything
  else stays quiet.
- **Belong to Canvas**: host `--oh-*` tokens with literal dark fallbacks,
  scoped under `.agent-status-root`. No global selectors, no theme overrides,
  no second page shell (Canvas owns `<main>`, scroll, background).
- **Colour is never the sole signal**: every bucket pairs an emoji dot with a
  text label; emphasized buckets add weight and tint.
- **Restraint**: no gradients, glass, shadows, or animation beyond 75ms state
  transitions (with `prefers-reduced-motion` guard). One dominant action
  (Refresh, host gold primary) per page.
- **Honest degradation**: failures show banners over retained data, never
  blank pages; empty states are text-only and observational.

## Visual language

All tokens defined on `.agent-status-root` as `var(--oh-*, <fallback>)`.

**Surfaces & text (host-derived):** surface `--oh-color-base-secondary`
/#21252F · raised `--oh-surface-raised`/#2C313F · text `--oh-contrast`/#FFF ·
secondary text `--oh-foreground`/#EEF2F7 · muted `--oh-muted`/#A3B0C4 · dim
`--oh-text-dim`/#7E8A9E · border `--oh-border`/#4B5468 · subtle border
`--oh-border-subtle`/#383F50 · focus `--oh-focus`/#FFF · primary
`--oh-color-primary`/#C9B974 · on-primary `--oh-accent-foreground`/#0B0E14 ·
danger `--oh-danger`/#E76A5E · success `--oh-success`/#A5E75E.

**Bucket tokens (app literals, no host equivalent):**

| Bucket | Colour | Treatment |
|---|---|---|
| Needs you 🔴 | `#E76A5E` (danger) | emphasized chip + 14% row tint |
| Stalled 🟠 | `#F0955A` (app orange) | emphasized chip + 14% row tint |
| Working 🟢 | `#A5E75E` (success) | normal chip |
| Idle 🔵 | `#6FA8DC` (app blue) | normal chip |
| Resolved ⚪ | `#A3B0C4` (muted) | muted chip |
| Other ⚫ | `#7E8A9E` (dim) | dimmest chip; hidden at count 0 |

Tints via `color-mix(in srgb, <colour> 14%, surface)` (rows) / 22% (chip
borders). If the host later ships warning/info tokens, swap the two app
literals.

**Typography:** system-ui stack; monospace for machine strings (raw execution
status, fallback project ids). Title 20/600 · card title 15/600 · body &
labels 13 · meta 12.

**Spacing / radius / effects:** 4px base scale (4/8/12/16/24/32); 8px control
radius, 12px card/banner radius; 64rem content column; 75ms
background/border/opacity transitions only.

## UI components

- **Bucket chip** — emoji dot + label + count; compact variant (dot + count,
  label in `title`/`aria-label`) inside cards. Zero-count: dim, no tint;
  Other: hidden at zero.
- **Project card** — `<button aria-expanded>` header (name or monospace id,
  description line when non-empty, Coordinator badge, compact chips, chevron);
  table body when expanded.
- **Agent row** — title anchor (`/conversations/{id}`), bucket chip, raw
  status (mono, verbatim), relative time; ask text second line on Needs-you
  rows (≤200 chars, ellipsis). Needs-you/Stalled rows tinted.
- **Banner** — truncation notice, flag-off hint (display-only), stale-on-error
  (danger-tinted). 12px radius, surface bg, 13px text.
- **Error panel** — page-level, only without a prior snapshot; kind + message
  + Retry (primary).
- **Controls** — Refresh (primary, disabled while refreshing), poll select
  (5s/15s/60s/Off, labelled), "Updated … · every …" timestamp.
- **Skeletons** — chip/card shapes with opacity pulse; never zero counts.

## Layouts

Single column at all widths inside a centred 64rem column; page padding
16px → 24px ≥640px. Order: header → summary bar → banners → cards → footer.
Phone (~390px): header stacks, chips wrap, row secondary info wraps below the
title, no horizontal scroll, tap targets ≥36px.

## States

Loading (skeletons, first paint) · ready (projects & fallback modes) · empty
("No projects yet" / "No conversations found") · error panel (no snapshot) ·
stale banner (snapshot retained) · truncated notice (cap hit, unique count) ·
per-card error (isolated) · refresh-in-flight (Refresh disabled). Summary bar
is a labelled region, never `aria-live`.

## Terminology & content

Buckets: Needs you · Stalled · Working · Idle · Resolved · Other (exact
labels, exact order). Controls: "Refresh now", "Refresh every". Badge:
"Coordinator". Fallback pseudo-project: "Unassigned". Mode indicator:
"projects API" / "fallback (tags)". Tone: terse, factual, observational —
the app never implies it can act.

## Revision history

- 2026-12-06 — Seeded from first design run (`.agents/design.md`): token
  palette, bucket colours, component inventory, layouts, states, terminology.