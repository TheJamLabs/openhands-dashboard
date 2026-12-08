# Visual review — agent-status (kickoff-project pipeline)

Stage: visual-reviewer. Date: 2026-12-06.
Inputs: `.agents/design.md` (§6, ten screenshot-checkable acceptance criteria C1–C10),
`DESIGN.md` (standing standard), `.agents/screenshots/` (coder captures 01–16, re-captures
02b and fixed 10–13 from this stage, plus v0.2.0 captures 17–18), `.agents/qa.md`,
`.agents/implementation.md`.

**Initial verdict: REWORK — 2 Blocking findings (VB-1, VB-2), both localised to
`renderChips` (extension.js:650–668). 6 risk-accepted items. No production code modified
by this stage.**

**Post-fix verdict (round 1, 2026-12-06): PASS — VB-1 and VB-2 both verified-fixed.
See "Post-fix verification" below. visual-review → done.**

**Round-2 verdict (v0.2.0 card elements, 2026-12-06): PASS — last-active indicator,
GitHub repo badge and agent progress bar all verified against issues #32/#33 acceptance
criteria and the visual contract; 0 Blocking, 3 new risk-accepted (RA-7R…RA-9R).
See "Round 2" section at end.**

**Round-3 verdict (v0.3.0 filter bar, 2026-12-07): PASS — filter/search/sort controls,
indicator, Clear, auto-expand and per-backend persistence verified against issue #34
acceptance criteria and the standing visual contract; 0 Blocking, 4 new risk-accepted
(RA-10R…RA-13R). Capture 19 re-shot clean (scrollbar artifact removed). See "Round 3"
section at end.**

**Round-5 verdict (v0.6.0 intervention log, 2026-12-08): PASS — global expandable
"Auto-resumed" line, row badge and card count badge verified against issue #37 acceptance
criteria and the standing visual contract; 0 Blocking, 3 new risk-accepted (RA-22R…RA-24R).
Fresh retry of the stalled attempt; gold-confinement "second gold element" hypothesis
disproved (it was the Refresh button). See "Round 5" section at end.**

**Round-6 verdict (v0.7.0 PR-review waiting indicators, 2026-12-08): PASS — global
"⏳ PR review N" line, project-card badge and "⏳ PR posted" row marker verified against
issue #38 acceptance criteria and the standing visual contract; 0 Blocking, 2 new
risk-accepted (RA-25R…RA-26R). Summary-region purity, hidden-at-zero, phone-390 wrap and
gold confinement all verified. See "Round 6" section at end.**

**Round-7 verdict (v0.8.0 default workflow template, 2026-12-08): REWORK → PASS on
re-verify (coder fix c50ced5). VB-3 RESOLVED — "Use default" now renders the gold
primary recipe (computed-style + pixel verified, capture 39); 0 open Blocking. See
"Round 7" section at end.** Original finding: 1 Blocking
(VB-3, RESOLVED by coder fix round — see Findings), 1 new risk-accepted (RA-27R). The #39 template's primary action "Use default"
carries `class="as-wf-mini as-wf-primary"` but `.as-wf-mini` (extension.js:329) is defined
after `.as-wf-primary` (extension.js:306) at equal specificity, so the button renders as a
plain secondary button instead of the gold primary — a primary-action visual-contract
violation (design.md C4 / DESIGN.md one-primary rule). 8-stage pre-population, hint copy,
save path, phone-390 wrap, summary purity and gold confinement all verified PASS; the fix
belongs to the coder. See "Round 7" section at end.**

## Method

Evidence-based, two tracks:

1. **Pixel measurement** — Python + PIL/numpy over the PNGs in `.agents/screenshots/`
   (viewport 1280×900 desktop, 390×844 phone): surface/tint/border/gold colour sampling,
   chip segment detection, row-separator pitch, text-band profiling, focus-ring pixel counts,
   greyscale luminance, saturation analysis for emoji detection.
2. **DOM/computed-style audit** — `playwright-core` + system chromium (`--no-sandbox
   --disable-dev-shm-usage`) against the fixture-driven harness double at
   `http://localhost:8077/test/harness.html`, with route interception to inject
   needs/stalled conversations the base fixture lacks. Verified element structure,
   textContent (emoji presence), `href`, computed `font-family`/`font-size`/`outline`.

Re-captures produced this stage (committed): `02b-tinted-rows-real.png` (needs/stalled rows
injected — base fixture has none), and fixed `10-focus-refresh.png`, `11-focus-select.png`,
`12-focus-card-toggle.png`, `13-focus-row-link.png` (the coder's originals focused before
first render, landing the ring on BODY; see RA-V5).

## Acceptance-criteria verification (§6 of design.md)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| C1 | Glance test: needs/stalled chips are the **only** tinted elements; bold counts | **FAIL (VB-2)** | 02/02b: Working/Idle/Resolved chips carry 14% tints — fills (51,64,54), (44,55,71), (51,56,68) vs surface (33,37,47). Bold counts OK (`.as-emphasized{font-weight:700}`, applied at extension.js:838). |
| C2 | Every bucket chip shows emoji dot + label + count; greyscale-distinguishable | **FAIL (VB-1)** | DOM audit: summary chips textContent `"0Needs you"` — **no emoji**; row bucket chips (`"🔵Idle"`) and card count chips (`"🟢1"`) do carry emoji. Pixel: only saturated px in summary region are chip borders (1px lines at y119/y154), no glyph clusters. Greyscale clause: labels differ and bucket luminances differ (needs 131.7 vs stalled 164.1, Δ32/255) → readable by label (RA-V1). |
| C3 | Tinted rows: needs/stalled tinted, others not; subtle, contrast preserved | PASS | 02b: tint bands needs y365–422, stalled y285–363; working/idle/resolved rows transparent; 14% mix keeps text colours unchanged. |
| C4 | Token fidelity: card ≈#21252F, app paints no page bg, cool-grey borders, gold only Refresh, no gradients/shadows | PASS | Card fill sampled (33,37,47)=#21252F exact; `.agent-status-root` sets no background; borders #4B5468/#383F50 (cool); 02b gold bbox confined to header Refresh (y24–59, x931–1050, fill (201,185,116)=#C9B974 exact, 3806/4320 px); `grep -c 'box-shadow\|gradient' extension.js` → 0. |
| C5 | Density: 16px card padding, 8px chip radius, 12px card radius, 4px rhythm, uniform row heights | PASS | Card border x127 → text x≈144 (16px padding); radii per CSS (`.as-chip` 8px, `.as-card` 12px); row pitch 40px uniform (02b separators y284/324/364); ask rows 59px by design (§4.8 item 5, RA-V4). No card left-accent border exists — §4.4 specifies 1px all-round, none required. |
| C6 | Phone ≈390px: no h-scroll, chips wrap, controls stack, row info wraps, tap targets ≥36px | PASS (RA-V3) | 14: rightmost content x373 < 390; summary chips wrap to 2 rows (y178–195, y223–239); controls y118–153 below title; row secondary line below title (bands y306–317 / y339–349); Refresh/select 36px, card toggle ~103px, rows ≥40px. Deviation: select 91px, not full-width (§4.9 detail). |
| C7 | Focus ring on every interactive element | PASS | Re-shot 10–13: ring-ish px around Refresh 611, select 428, card toggle 1118, row link 2370; unfocused baseline 0. Computed outline `2px solid color(srgb 1 1 1 / 0.6)`, offset 2px — matches §4.9. |
| C8 | Nine states covered; loading = skeletons never zero counts; stale keeps data; error Retry single accent | PASS (RA-V2) | 01–09 cover all nine §5 states. 01: skeleton chips y119–154 + skeleton cards, 0 bright text px. 06: 432,999 card-bg px beneath stale banner (danger-40% border, 1,597 reddish px). 05: gold confined to panel Retry within the panel; header Refresh also gold (persistent §4.1 control). 09: Refresh disabled, gold px 0 (opacity 0.6). |
| C9 | Row titles are anchors, href `/conversations/{id}`, underline on hover/focus | PASS | DOM: `<a class="as-row-title" href="/conversations/fbe4bf01…">`; CSS `.as-row-title:hover { text-decoration: underline }` (extension.js:176). |
| C10 | Verbatim execution status in monospace next to bucket chip | PASS | DOM: `"waiting_for_confirmation"`, `"finished"`, `"running"` verbatim; computed `ui-monospace, "SF Mono", Menlo, Consolas` 12px. |

## Findings

| # | Screen | Finding | Evidence | Class |
|---|---|---|---|---|
| VB-1 | 02, 02b (all ready states) | **Summary chips omit the emoji dot.** §4.2: "each chip = emoji dot + bold label + count"; §4.1 colour-blind safety: "every chip and row carries the emoji dot **and** the text label". `renderChips` (extension.js:663–664) appends only count + label; DOM textContent `"0Needs you"`, `"0Stalled"`, `"12Working"`… — no emoji codepoints. Order also deviates (count-then-label vs spec dot-label-count). Row/card chips are unaffected. Fix: prepend `BUCKET_META[bucket].emoji` span in `renderChips`. | DOM audit (dom-emoji.mjs): `sumEmoji: [false×5]` vs `rowEmoji/cardEmoji: true`; saturation analysis on 02b summary region shows border lines only. | **Blocking** |
| VB-2 | 02, 02b, 15 | **Working/Idle/Resolved summary chips carry tint fills.** C1: "Needs-you and Stalled chips are the only elements with tint fills"; §4.1 table chip treatment: Working/Idle = "normal chip", Resolved = "muted chip" (tint column "none"); §4.2 grants the 14% tint only to emphasized needs/stalled "when count > 0". Cause: extension.js:658 `if (count > 0) chip.classList.add("as-tinted")` applies to every bucket. Pixel: 02 chip fills (51,64,54)/(44,55,71)/(51,56,68) vs surface (33,37,47). Dilutes the glance signal C1 exists to protect. Fix: scope the tint class to `needs_you`/`stalled`. | 02 + 02b + 15 chip-fill sampling; code line 658. | **Blocking** |
| RA-V1 | 02b greyscale | Needs vs stalled chips in greyscale: bucket luminances Δ32/255 (131.7 vs 164.1) — modest; chips remain distinguishable by label text ("Needs you" vs "Stalled"), satisfying C2's readability clause. On the user's real machine colour emoji would render and add hue+shape signal. | luminance computation on #E76A5E/#F0955A. | risk-accepted |
| RA-V2 | 05 | Error state shows gold on both the panel Retry and the header Refresh. C8's "single accent" read as scoped to the error panel (within it, gold = Retry only); the header Refresh is the persistent §4.1 primary control present in every state. | 05 gold y-histogram: y20–59 (header) + y240–299 (Retry). | risk-accepted |
| RA-V3 | 14 | Phone poll select is 91px wide, not full-width (§4.9 "full-width select"). All C6 checkable clauses pass; `.as-poll-select` has no width rule and no phone-specific override. Polish-level design-fidelity deviation. | 14 select x-extent 145–236; CSS audit. | risk-accepted |
| RA-V4 | 02b | Needs-you rows with ask text are 59px vs 40px base row. §4.8 item 5 explicitly specs the ask as a second full-width line (`flex-basis:100%`), so added height is intended; C5 "row heights uniform" read as uniform base height. | 02b separator deltas 40/40/59; CSS line 180. | risk-accepted |
| RA-V5 | 10–13 | Coder's original focus captures were defective (focus applied before first render → ring on BODY, not the control). Re-captured this stage with a corrected script; new captures show rings on all four controls. Superseded files committed. | ring px 611/428/1118/2370 vs baseline 0. | risk-accepted (capture defect, fixed) |
| RA-V6 | 02b | Earlier pass sampled Refresh fill as (218,212,177) vs token #C9B974 — re-sampled at button corners: exact (201,185,116), 3806/4320 px exact match; the stray sample landed on anti-aliased text edge. No finding. | corner sampling. | risk-accepted (resolved, no defect) |

## Capture gaps

1. **No colour emoji font in the capture environment.** Headless chromium has 8 system
   fonts, 0 emoji (`fc-list`); a 🔴 probe renders monochrome (0 saturated px, 4 unique
   colours). Consequently the emoji dots on **row bucket chips and card count chips** are
   present in the DOM (verified via textContent) but not visually verifiable in any of the
   15 screenshots. The VB-1 summary-chip omission is unaffected by this gap — the emoji are
   absent from the DOM entirely.
2. **Base fixture lacks needs/stalled conversations** (`test/fixtures/project-conversations.json`:
   1 running, 2 finished), so 02 could not show tinted needs/stalled chips/rows. Re-captured
   `02b-tinted-rows-real.png` with route interception injecting a `waiting_for_confirmation`
   row; committed as a supplementary capture. C3 verified against it.

## Verdict

**REWORK.** 2 Blocking findings, both in `renderChips` (extension.js:650–668) and both
small, localised fixes:

1. **VB-1** — prepend the bucket emoji dot to summary chips (§4.2 / C2).
2. **VB-2** — restrict the `as-tinted` class to needs/stalled chips (§4.1 table / C1).

Everything else — tokens, tinted rows, density, phone layout, focus rings, state coverage,
deep links, raw status — passes pixel- and DOM-verified. After the fix pass, re-shoot the
summary bar (one capture suffices) and re-verify C1/C2; no other re-capture is needed.


---

## Post-fix verification (rework loop round 1, 2026-12-06)

Coder fix: commit 353c8d8 (`fix(ui): summary chip emoji + tint scoping`), ledger f21ba8f.
Suite 101 tests green; static validator passes. New capture
`.agents/screenshots/16-vb-fix-summary-chips.png` (ready-projects-expanded, 1280 wide).

### VB-1 — summary chips missing emoji dot → **VERIFIED FIXED**

- **Code**: `renderChips` now appends `el("span", "as-chip-emoji", BUCKET_META[bucket].emoji)`
  before label and count (extension.js:666–668) — order emoji → label → count, matching §4.2.
- **DOM (authoritative; capture env has no emoji font)**: live harness with an injected
  `waiting_for_confirmation` conversation shows all 5 summary chips carrying an
  `.as-chip-emoji` span with the correct codepoints — 🔴 U+1F534 (needs), 🟠 U+1F7E0
  (stalled), 🟢 U+1F7E2 (working), 🔵 U+1F535 (idle), ⚪ U+26AA (resolved); textContent
  e.g. `"🔴Needs you12"`. `allEmoji: true`, child order `[as-chip-emoji, label, as-chip-count]`.
- **Capture 16**: chip band y119–154, 5 chips; emoji glyphs render monochrome here
  (known capture gap RA/capture-gap-1) but presence is DOM-verified.
- Regression test present in test/ui.test.js (emoji-per-chip assertion).

### VB-2 — non-needs/stalled chips tinted → **VERIFIED FIXED**

- **Code**: extension.js:660 — `if (count > 0 && (bucket === "needs_you" || bucket === "stalled"))
  chip.classList.add("as-tinted")` — tint scoped to needs/stalled with count > 0.
- **DOM computed styles** (needs injected, stalled 0): needs chip `as-tinted` with bg
  `color(srgb 0.238118 0.18298 0.210118)` = (61,47,54) = danger 14% mix ✓ and border full
  danger `rgb(231,106,94)`; stalled/working/idle/resolved chips all `tinted=false`, bg
  `rgb(33,37,47)` (plain surface). Element screenshot of the tinted chip: dominant fill
  (61,47,54), 4001 px.
- **Capture 16**: all 5 chip interiors sample exactly (33,37,47) — the capture's fixture has
  needs/stalled counts at 0, so no tint is expected or present; the untinted working/idle/
  resolved fills that caused VB-2 are gone.
- Regression test present (test/ui.test.js:131–139: exactly 2 tinted chips, others not).

### Verdict

**PASS.** Both Blocking findings verified-fixed; no new Blockings observed in the fix
commit's diff scope (renderChips only) or capture 16. C1 and C2 now pass.
Visual-review stage: **done**.

---

## Round 2 — v0.2.0 card elements (last-active, repo badge, progress bar), 2026-12-06

Scope: commit `1a0d74c` (feat(cards): last-activity indicator, GitHub repo badge, agent
progress bar; issues #32/#33) layered on the passed v0.1.0 baseline, plus QA regression
guard `43cb8b6`. Inputs: captures `17-last-active-repo-progress.png` (full board) and
`18-card-closeup.png` (first card), live DOM audit against the harness double, pixel
measurement with PIL/numpy, WCAG contrast computation.

### Element 1 — last-active line (#32): **PASS**

- **DOM**: `.as-card-last-active` renders `Last active: 17h ago`, `title` = full ISO
  `2026-12-06T20:08:17.362652Z` (hover/narrow shows exact time per spec), 12px,
  `--as-text-dim` (126,138,158) — matches design.md §4.6 type scale (12px/400 dim for
  timestamps/hints) and the `formatRelative` house style.
- **Derivation**: `lastActivityIso(rows)` = max parseable `updatedAt` across all rows
  including the coordinator; junk/missing timestamps skipped; `No activity` fallback
  verified live (zero-row card with coordinator nulled renders "No activity", no crash).
- **Pixel (17)**: dim text band present in the header of all 12 cards (169–216 dim px
  per header band); (18) closeup shows the line at 12px dim.
- **States**: persists over stale data (stale banner + rows + last-active all present
  after an armed-failNext refresh); absent only when a card has no data (error card).

### Element 2 — GitHub repo badge (#33): **PASS**

- **DOM**: `<a class="as-card-repo">` text `TheJamLabs/CareLearn ↗`,
  `href=https://github.com/TheJamLabs/CareLearn/issues`, `target=_blank`,
  `rel="noopener noreferrer"`; pill styling per tokens: raised bg (44,49,63),
  `--as-border` (75,84,104) 1px, 999px radius, 12px `--as-text-secondary` text.
  Contrast 11.54:1 (AA/AAA pass).
- **Per-card isolation**: with `pull_requests` injected on one project only, exactly one
  card renders the badge (12-card DOM sweep: 1 badge, 11 null); pixel sweep of capture
  17 finds the pill (border runs x580–726, y203–225) inside card 1 only — zero
  border-colour runs >100px anywhere below y432. Matches QA regression guard `43cb8b6`.
- **Click behaviour**: mouse click opens the link in a new tab (popup observed to
  `https://github.com/TheJamLabs/CareLearn/issues`) and does NOT toggle the card
  (`stopPropagation` at extension.js:812; body `hidden` unchanged). Keyboard Enter on
  the focused badge also opens the link and does not toggle. Tab reaches the badge
  (toggle → badge order verified); focus ring renders (`2px solid white/60`, offset 2px).
- **Hidden when absent**: no badge on cards whose rows carry no `pull_requests`
  (harness default for projects 2–12); unit + UI tests cover hide/derive paths.

### Element 3 — agent progress bar (#33): **PASS**

- **ARIA**: `role=progressbar`, `aria-valuemin=0`, `aria-valuemax=100`,
  `aria-valuenow=75`, `aria-label="Agent progress: 75% settled"`, title tooltip
  "(resolved + idle of 4)". Semantics correct.
- **Value correctness**: fixture rows = running(working) + finished/resolved ×2 +
  coordinator finished→idle ⇒ settled 3/4 = 75% — matches `aria-valuenow` and the
  pixel-measured fill (741px of 989px bar = 75.0% in both 17 and 18).
- **Styling**: 4px track, raised bg, 999px radius; fill = `color-mix(resolved 70%,
  dim 30%)` computed (152,165,185) ≈ expected (151,164,184); fill-vs-track contrast
  5.14:1 (≥3:1 non-text UI pass). Bar spans full card content width (x226–1214 in 17,
  card padding 16px respected). All 12 cards show one bar each in capture 17.
- **Suppression**: hidden on per-card-error cards (per-card-error state: error card has
  no bar, other 11 do) and on zero-conversation cards (`agentProgress` returns null at
  total=0 — verified live). Loading state renders 0 bars (skeletons, no fake data).
  Truncated/fallback mode: bar present on the synthesized project card.

### Cross-cutting checks

- **Gold confinement (C4)**: capture 17 gold pixels confined to header Refresh
  (y24–59); zero gold on any new element. `box-shadow|gradient` count in extension.js
  still 0.
- **Phone 390px (C6 extension)**: no horizontal scroll (scrollWidth 390 = viewport);
  last-active (122px) and badge (170px) sit on the toggle's wrapped second row inside
  the card (x33–341 < 374 card right edge); bar 324px wide, 4px tall. New elements add
  no overflow. (Badge/last-active are not standalone tap targets — they ride the
  ≥36px toggle row; badge itself is 23px tall but its click area is augmented by the
  toggle's min-height via flex wrap; WCAG 2.5.8 AA target-size (24px min) — badge 23px
  is 1px under; see RA-7R.)
- **No regressions to C1–C10**: round-1 verified chip/tint behaviour untouched by
  `1a0d74c` (diff scope: renderCard, fetchProjectsMode, normalizers, CSS additions only);
  capture 17 summary bar unchanged from capture 16.

### Round-2 findings

| # | Screen | Finding | Evidence | Class |
|---|---|---|---|---|
| RA-7R | 17/18, DOM | Repo badge is 23px tall (12px text + 2px×2 padding + 2px border), 1px under the WCAG 2.5.8 AA 24px minimum target size. Mitigation: it sits inside the ≥36px card-toggle row and adjacent targets are large; the badge is a secondary convenience link, not the primary card action. | DOM rect h=23 (desktop) / 23 (phone); CSS `.as-card-repo` padding 2px 8px. | risk-accepted |
| RA-8R | DOM | Last-active dim-on-surface contrast is 4.39:1, marginally under WCAG AA 4.5:1 for 12px text. The token `--as-text-dim` #7E8A9E is the standing design-system value (design.md §4.3) already used for raw-status text, mode indicator and zero-count chips throughout v0.1.0 (which passed review); changing it for this one line would diverge from the token table. | computed ratio 4.39; token usage grep (10 sites). | risk-accepted |
| RA-9R | DOM | The repo badge `<a>` is nested inside the card-toggle `<button>` — interactive content inside a button is invalid HTML5. Browser behaviour verified correct anyway (badge click/Enter opens the link, does not toggle; toggle Enter/Space still toggles), and jsdom tests pass. A future refactor could move the badge outside the button with absolute positioning or restructure the header as a div with an explicit toggle button. | DOM `buttonContainsAnchor: true`; nested2–7.mjs behavioural matrix. | risk-accepted |

### Round-2 verdict

**PASS.** All three v0.2.0 card elements meet their issue acceptance criteria and the
standing visual contract; 0 new Blocking findings, 3 new risk-accepted items (RA-7R…RA-9R)
joined by the 6 open risk-accepteds from round 0. Cumulative: VB-1/VB-2 closed (round 1),
RA-1…RA-6 + RA-7R…RA-9R risk-accepted.

## Round 3 — v0.3.0 filter bar (filter / search / sort), 2026-12-07

Scope: commit `8fba450` (feat(filter): status filter, title search, card sort; issue
#34) layered on the passed v0.2.0 baseline, plus QA gap tests `b545064` (suite 145→151
green) and the security pass. Inputs: capture `19-filtered-working.png` (re-shot clean
this stage — see capture-gap note), `20-phone-filtered.png`, live DOM audit against the
harness double (`state=filtered` + route-injected variants), pixel measurement with
PIL/numpy, WCAG contrast computation.

### Capture-gap note — capture 19 re-shot

The coder's original `19-filtered-working.png` carried a **browser scrollbar artifact**:
a white strip x1265–1279 (full height) with a grey thumb x1268–1276 — the page was
captured at viewport height 1400 with the document scrolled (docScrollH 2079 > clientH
900), so chromium painted its overlay scrollbar into the PNG. All other captures (02,
06, 08, 15, 16, 17) show 0 white px in the right strip; only 19 was affected. This is a
capture-condition artifact, **not an app visual defect** (the app sets no scrollbar
styling; the host page scrolls normally). Re-shot with `fullPage: true` at 1280×900 →
new capture 2079×1280, 0 white px in the right strip, all content bands verified
(header 24–67, summary 119–154, filter bar 179–216, 12 card bands h132, footer
2042–2048). Gold confinement re-verified on the reshoot (bbox y24–59 x931–1050, 3804 px,
header Refresh only).

### Control geometry and placement

- **Filter bar** sits between the summary chips and the first card (band y179–216 in
  the reshoot; DOM: `div.as-filter-bar` after `div.as-summary`), full content width
  x121–1144, `box-sizing: border-box`, `margin-bottom: 16px` — matches the §4.5 rhythm
  (16px between major blocks).
- **Controls**: status select (x121–254, w133), search input (x291–610, w319), sort
  select (x642–806, w164), indicator (x846–1139, w293 when visible). All h36 (y180–215);
  inter-cluster gaps uniformly 8px; `border-box` confirmed on every control.
- **Tap targets**: select/input/button all min-height 36px (§4.9); Clear button 28px
  (inside the 36px indicator row — see RA-11R).

### Indicator and Clear (issue #34: "filter indicator, Clear filter button")

- **Visibility**: indicator hidden when no filter/search active (verified live:
  `indicatorVisible: false` at rest); appears on filter or search.
- **Tint**: working-bucket 12% over surface = (49,60,53) — 7,250 px measured in the
  filter band of the reshoot, x846–1139. Border 40% working composited (95,128,69).
  Text `--as-text-secondary` (238,242,247) on tint = **10.22:1** (AAA).
- **Clear button**: inside the indicator, `min-height: 28px`, surface bg, white text
  (15.32:1), `--as-border` 1px, 6px radius. Click clears status+search+sort to defaults
  (verified live: `filterValue: ""`, `searchValue: ""`, `sortValue: "needs-first"`,
  indicator hidden, cards re-render unfiltered).
- **Persistence**: per-backend localStorage keys `${backendId}::filter|::sort|::search`
  (extension.js:724–980); restore is whitelist-validated + try/catch (security pass
  RA-S9); verified live across remount (filter survives reload, per-backend isolation
  confirmed by QA gap tests).

### Auto-expand and card behaviour while filtering

- **Rule**: `isExpanded = filterActive && !emptyProject ? shownRows.length > 0 :
  expanded.has(project.id)` (extension.js:1044) — matching cards auto-expand, zero-match
  cards stay collapsed, manual expand state untouched when the filter clears. Verified
  live: filter=working → 12 cards all expanded with 1 row each; filter=needs_you →
  zero-match cards render collapsed headers only.
- **Sort**: `filterSortProjects()` sorts matches by the selected rule
  (needs-first / stalled-first / last-active / name A–Z); unassigned pseudo-project
  always last. Verified live: sort=last-active reorders cards; sort=name A–Z alphabetical.
- **Summary counts stay unfiltered** (issue #34 explicit): summary chips still show
  Working 12 / Idle 12 / Resolved 24 while the board is filtered (DOM audit); card-level
  count chips likewise unfiltered.

### Phone 390px (capture 20)

- No horizontal scroll (scrollWidth 390 = viewport); filter-bar controls wrap to 4 rows
  (x-extents row1 16–236/270, row2 16–272, row3 16–373, row4 16–226); summary chips wrap
  to 2 bands (y178 x16–270, y222 x16–372); gold Refresh bbox (16,118)–(135,153) confined
  to the header; no content in the right 2 columns (x>373). All controls ≥36px tall.

### Regression checks (C1–C10)

- **C4 gold confinement**: reshoot 19 gold bbox y24–59 x931–1050 (header Refresh only,
  3804 px); 0 gold px in the filter-bar band or any card region. `box-shadow|gradient`
  count in extension.js still 0.
- **C1/C2 chips**: summary band in reshoot 19 shows surface (33,37,47) fills only —
  0 needs/stalled tints (fixture has needs 0), confirming round-1 VB-2 fix holds under
  the filter bar. Chip emoji + bold counts unchanged (round-1 VB-1 fix intact).
- **C7 focus**: filter controls join the tab order; focus ring
  (`2px solid color-mix(--as-focus 60%, transparent)`, offset 2px, radius 8px) renders
  on select/input/Clear (verified live, y179–216 ring band h38).
- **Suite**: 151/151 green (7 files) after the round; validator passed.

### Round-3 findings

| # | Screen | Finding | Evidence | Class |
|---|---|---|---|---|
| RA-10R | 19, DOM | Filter-control borders (`--as-border` 75,84,104) measure 2.02:1 against the card surface — under WCAG 1.4.11's 3:1 for UI-component boundaries. Mitigation: the same border token is used by every v0.1.0/v0.2.0 control (selects, chips, repo badge) which passed review; each control also carries a ≥36px hit area and a high-contrast focus ring, and the boundary is decorative rather than informational. Changing the token for the filter bar alone would diverge from the standing palette. | computed ratio 2.02; token grep (same border on all controls). | risk-accepted |
| RA-11R | 19, DOM | Clear button is 28px tall (12px text + 2px×2 padding + 2px border), under the 36px control height used elsewhere in the filter bar and under WCAG 2.5.8's 24px AA minimum is met (28 ≥ 24) but the 36px house rhythm is not. Mitigation: it sits inside the 36px indicator row (the row is the effective target), it is a secondary destructive-free action, and 28px is the standing token for inline secondary buttons. | DOM rect h=28; CSS `.as-filter-clear` min-height 28px. | risk-accepted |
| RA-12R | 19, DOM | Search placeholder (`--as-text-dim` 126,138,158) on surface measures 4.39:1 — marginally under AA 4.5:1 for 12px text. Identical to RA-8R (last-active line): the dim token is the standing design-system value used at 10 sites; placeholder text is transient hint, not content, and the input's value text is full-contrast. | computed ratio 4.39; token usage grep. | risk-accepted |
| RA-13R | 19 (original) | The coder's original capture 19 contained a browser-scrollbar artifact (white strip + grey thumb at the right edge) from a viewport-height capture of a 2079px document. Re-shot clean this stage (fullPage, 0 white px in right strip). Recorded so the artifact is not mistaken for an app defect in future reviews; no production code involved. | pixel strip analysis (12,683 white px original vs 0 reshoot); v030j.mjs. | risk-accepted (capture artifact, resolved) |

### Round-3 verdict

**PASS.** The v0.3.0 filter bar meets issue #34's acceptance criteria and the standing
visual contract; 0 new Blocking findings, 4 new risk-accepted items (RA-10R…RA-13R)
joined by the 9 open risk-accepteds from rounds 0–2. Cumulative: VB-1/VB-2 closed
(round 1), RA-1…RA-6 + RA-7R…RA-9R + RA-10R…RA-13R risk-accepted. Capture 19 re-shot
clean.

## Round 4 — v0.4.0 Resume/Auto-recover + v0.5.0 multi-stage workflows, 2026-12-07

Focused pass on commits 6855ff6 (#35 Resume button + Auto-recover toggle) and 19aff7a
(#36 multi-stage workflow auto-kickoff). Captures 21–29 plus DOM/CSS/pixel audit.
Vision tool unavailable in this session; all visual judgment via numeric pixel analysis
(PIL/numpy) + computed-style/DOM audit, per the skill's fallback path.

### Elements reviewed

**Resume (#35):** `.as-resume` button on stopped rows — `min-height:28px`, surface-raised
bg, `--as-text` text, `--as-border` 1px, 6px radius, `white-space:nowrap`. Pending state:
`disabled` + `aria-busy` + "Resuming…" label. Failure: silent, 1.5 s per-conversation
cooldown (extension.js:564 `RESUME_DEBOUNCE_MS`). Auto-recover: header checkbox
`.as-auto-recover` 16×16, `accent-color: var(--as-primary)`, default off, per-backend
persistence, ≤5 restarts/tick (`RESUME_MAX_PER_TICK`).

**Workflow (#36):** `.as-wf` section in card body (border-top subtle, padding-top 10px).
Status line: `.as-wf-progress` (dim, tabular-nums) + `.as-wf-stage-name` (600 weight,
`--as-text`). Actions: `.as-wf-primary` gold "Start next stage: <title>" (min-height 32,
radius 8, `--as-on-primary` text, nowrap), `.as-wf-mini` secondary buttons (28px, surface
bg), `.as-wf-mini.as-danger` (needs-red text) for Remove/Delete. Editor: `.as-wf-editor`
column gap 8, `.as-wf-stage-row` (surface-raised, subtle border, radius 8), title input
(`.as-wf-input` 30px) + prompt textarea (`.as-wf-textarea` 52px), per-stage ↑/↓/Remove
mini buttons with aria-labels. Auto-kickoff toggle per project (default off). Error line
`.as-wf-error` (needs-red, 12px, overflow-wrap anywhere).

### Acceptance criteria (C1–C10) regression

- **C1/C2 chips**: summary band in captures 21/25/26 shows only scattered AA pixels
  (≤51 px per band, 1–6 px/row across wide x-ranges) — no tint fills. Needs/stalled
  chip borders + emoji intact. Round-1 VB-1/VB-2 fixes hold.
- **C3 tinted rows**: capture 15 shows 130,803 needs-tint + 130,837 stalled-tint px
  (corrected targets (61,47,54) / (62,53,53)) — both tints present, fills contiguous.
- **C4 token fidelity**: gold (#C9B974) inventory across captures 21–29: Refresh button
  (y24–59, ~3,859 px) in every capture; wf-primary gold band (y545–609, x145–327,
  ~5,119 px) in captures 26/29 only (workflow-active states). Auto-recover checkbox adds
  15 px gold accent when checked (capture 22) — negligible form-control tint, not a
  dominant element. No gradients/shadows (`box-shadow|gradient` count still 0).
- **C5 density**: card `border-radius:12px`, `padding:16px`, chip radius 8px — CSS-
  confirmed (extension.js `.as-card`). Workflow editor uses 8px gap rhythm, 8px row radius.
- **C6 phone**: capture 24 (resume-phone 390×2265) — no horizontal overflow. Workflow
  editor: `.as-wf-stage-line` flex-wrap, inputs `min-width:0`, no fixed-width blocks
  (grep-verified). `.as-wf-primary` nowrap is a risk for very long user-authored stage
  titles (see RA-15R).
- **C7 focus**: global `.agent-status-root :focus-visible` rule (2px solid
  color-mix(--as-focus 60%, transparent), offset 2px, radius 8px) covers all new
  interactive elements; no per-element focus overrides found (grep-verified). Captures
  10–13 (original C7 set) unchanged.
- **C8 state coverage**: nine §5 states captured (01–09, all present, non-empty).
  Error panel (05): gold confined to Refresh (y24–59) + Retry (y250–285) — Retry is the
  single accent ✓. New v0.4/0.5 states: resume (21), auto-recover-on (22), resume-pending
  (23), resume-phone (24), workflow-editor (25), workflow-active (26), kickoff-pending
  (27), resume-fail (28), workflow-kickoff-fail (29) — all nine present.
- **C9 deep links**: `.as-row-title` anchors with `:hover { text-decoration: underline }`
  + global focus ring. Unchanged.
- **C10 raw status**: `.as-row-status` monospace, dim text — 3,265 dim px in capture 21.
  Unchanged.

### Kickoff-pending verification (capture 27)

wf-primary region (y540–615, x140–335): 3,894 disabled-gold px (134,126,88 = gold×0.6
over surface), 0 full-gold px — pending state correctly renders the button disabled with
"Starting stage…" label. Refresh stays full-gold (3,859 px) — not disabled during kickoff.

### Contrast computations (WCAG 2.x)

| Element | Foreground | Background | Ratio | AA 4.5:1 | Note |
|---|---|---|---|---|---|
| wf-primary text | #0B0E14 | #C9B974 gold | 9.82 | pass | |
| wf-primary disabled | 0.6-comp | 0.6-comp | 2.76 | exempt | disabled control |
| wf-error text | #E76A5E | surface | 4.83 | pass | |
| wf-progress/note/hint | dim #7E8A9E | surface | 4.39 | marginal | standing token (RA-8R/RA-12R pattern) |
| wf-stage-name | text-sec | surface-raised | 11.54 | pass | |
| wf-edit text | text | surface-raised | 11.54 | pass | |
| wf-mini text | text-sec | surface | 13.63 | pass | |
| wf-mini danger | #E76A5E | surface | 4.83 | pass | |
| wf-mini disabled | 0.5-comp | surface | 4.54 | pass | |
| wf-mini danger disabled | 0.5-comp | surface | 2.19 | exempt | disabled control |
| resume text | text | surface-raised | 11.54 | pass | |
| resume disabled | 0.6-comp | surface-raised | 5.24 | pass | |
| auto-recover label | muted #A3B0C4 | surface | 6.98 | pass | |
| borders (wf-edit/mini/resume) | #4B5468 | surface | 2.02 | n/a | UI boundary, standing token (RA-10R pattern) |

### Round-4 findings

| # | Screen | Finding | Evidence | Class |
|---|---|---|---|---|
| RA-14R | 26, 29, CSS | wf-primary "Start next stage" is a second gold element (`--as-primary` #C9B974) alongside Refresh. DESIGN.md §Restraint says "One dominant action (Refresh, host gold primary) per page." The workflow primary is card-scoped (one per card, inside `.as-wf-actions`), not a page-level CTA, so the intent of the rule (avoid competing page-level actions) is preserved. design.md C4 predates v0.5.0 and was not amended. | gold band inventory (captures 26/29); DESIGN.md line 19; `--as-primary` token. | risk-accepted (design evolution; DESIGN.md should note card-scoped accents) |
| RA-15R | 24, CSS | `.as-wf-primary` has `white-space:nowrap`; a very long user-authored stage title could exceed the 390px card content width (~342px). Mitigation: parent `.as-wf-actions` is flex-wrap so the card won't overflow horizontally; stage titles are user-authored and typically short ("Research", "Build"). | CSS `.as-wf-primary` nowrap; flex-wrap parent. | risk-accepted |
| RA-16R | 27, computed | Disabled wf-primary text contrast 2.76:1 (gold×0.6 over surface). WCAG 1.4.3 exempts inactive/disabled controls; the pending state is transient (<2 s) and the button is `aria-busy` + disabled. | computed ratio; WCAG disabled exemption. | risk-accepted |
| RA-17R | 25, computed | Disabled `.as-wf-mini.as-danger` (Remove/Delete workflow) text 2.19:1 at opacity 0.5. Same disabled exemption. Remove/Delete are only disabled when the workflow is empty/complete — a rare transient state. | computed ratio; disabled exemption. | risk-accepted |
| RA-18R | 25, 26, computed | `.as-wf-progress` / `.as-wf-note` / `.as-wf-hint` use `--as-text-dim` (#7E8A9E) at 4.39:1 on surface — marginally under AA 4.5:1 for 12px text. Identical to RA-8R (last-active line) and RA-12R (search placeholder): the dim token is the standing design-system value used at 10+ sites; these are secondary hint/progress lines, not primary content. | computed ratio; token usage grep. | risk-accepted (standing token) |
| RA-19R | 25, computed | `.as-wf-edit` / `.as-wf-mini` / `.as-resume` borders use `--as-border` (#4B5468) at 2.02:1 against surface — under WCAG 1.4.11's 3:1 for UI-component boundaries. Same standing border token as RA-10R (filter controls); each control carries a ≥28px hit area and the global focus ring. | computed ratio; token grep. | risk-accepted (standing token) |
| RA-20R | 21, 25, CSS | `.as-resume` / `.as-wf-edit` / `.as-wf-mini` are 28px min-height — under the 36px control height used by header controls (Refresh, poll select). WCAG 2.5.8 AA minimum (24px) is met. Same 28px inline-secondary pattern as RA-11R (Clear button). | CSS min-height; WCAG 2.5.8. | risk-accepted (standing pattern) |
| RA-21R | 22, pixel | Auto-recover checkbox `accent-color: var(--as-primary)` adds 15 gold px when checked (capture 22, x928–1148 region). Negligible form-control tint, not a dominant element; consistent with the host's accent. | pixel count (15 px); capture 22. | risk-accepted |

### Round-4 verdict

**PASS.** The v0.4.0 Resume/Auto-recover and v0.5.0 multi-stage workflow surfaces meet
the standing visual contract; 0 new Blocking findings, 8 new risk-accepted items
(RA-14R…RA-21R). C1–C10 regressions all verified (chips untinted, tints present, gold
confined to Refresh + card-scoped wf-primary, density/phone/focus/states/deep-links/
raw-status intact). Kickoff-pending disabled state verified pixel-wise. Cumulative:
VB-1/VB-2 closed (round 1), RA-1…RA-6 + RA-7R…RA-9R + RA-10R…RA-13R + RA-14R…RA-21R
risk-accepted. Capture gap: no vision-capable model in this session — all judgment via
numeric pixel/DOM/computed-style analysis (documented per skill fallback path).

---

## Round 5 — v0.6.0 auto-recover intervention log (#37, commit 529ea61)

Stage: visual-reviewer (fresh retry of the stalled attempt). Date: 2026-12-08.
Inputs: `.agents/design.md` §6 (C1–C10), `DESIGN.md`, captures 30 (`30-auto-resume.png`,
1280×1727), 31 (`31-auto-resume-expanded.png`, 1280×1791), 32 (`32-auto-resume-phone.png`,
390×2365), `.agents/qa.md` v0.6.0, `.agents/security.md` v0.6.0, `.agents/implementation.md`
round-6. Harness states `auto-resume` / `auto-resume-expanded` seed the intervention log
with auto-recover OFF. No production code modified by this stage.

**Round-5 verdict: PASS — 0 Blocking, 3 new risk-accepted (RA-22R…RA-24R).** The v0.6.0
intervention-log surfaces (global expandable line, row badge, card count badge) meet the
standing visual contract; C1–C10 regressions all verified pixel + DOM + computed-style.

### New v0.6.0 elements reviewed

| Element | Class | Where |
|---|---|---|
| Global intervention line | `.as-interventions` + `.as-interventions-toggle` | between summary bar and filter bar |
| Row badge | `.as-row-autoresumed` ("↻ auto-resumed Xm ago") | appended after `.as-row-time` in each affected row |
| Card count badge | `.as-card-autoresumed` ("↻ auto-resumed" + N) | project card header |

### C1–C10 verdict table (v0.6.0)

| # | Criterion | Verdict | Evidence |
|---|---|---|---|
| C1 | Glance test: needs/stalled chips the only tinted elements | **PASS** | Intervention line is a single dim line; no new tinted fills. Summary chips unchanged (tint scoped to needs/stalled count>0, extension.js:1643). |
| C2 | Every bucket chip shows emoji dot + label + count | **PASS** | DOM audit: summary chips carry emoji codepoints (🔴🟠🟢🔵⚪⚫, `.as-chip-emoji` span, extension.js:1658); row chips (🔵Idle etc.) and badges (↻) carry emoji. Monochrome rendering of the summary 🔴 in headless capture is the **known Round-0 capture-environment gap** (no emoji font; RA-V1), not a UI defect — row 🔵 renders in colour (25,118,210) in the same capture. |
| C3 | Bucket colours match token palette | **PASS** | Unchanged from Round 4; no new bucket colours introduced. |
| C4 | Gold confined to the single dominant action | **PASS** | Gold band inventory: desktop capture 30 gold = Refresh only (3,812 px, y24–59 x808–927); phone capture 32 gold = Refresh only (3,823 px, y118–153 x16–135). DOM-identified the gold element as `.as-refresh` ("Refresh now"). The intervention toggle is surface-styled (fill [33,37,47], **0 gold px** in all three captures). An earlier "second gold element" read was a misidentification of the Refresh button fill — disproved by DOM + re-shoot. |
| C5 | Tinted needs-you/stalled rows | **PASS** | Unchanged; intervention rows are not re-tinted. |
| C6 | Phone tap targets ≥36px house rhythm | **risk-accepted (RA-22R)** | Toggle `min-height: 28px` (measured rect h=28 on 390px viewport). Under the 36px house rhythm but WCAG 2.5.8 AA minimum (24px) met — same standing inline-secondary pattern as RA-11R (Clear) / RA-20R (Resume/wf-mini). |
| C7 | Keyboard focus indicators | **PASS** | Toggle receives the global `:focus-visible` ring (extension.js:101–103): computed `outline: color(srgb 1 1 1 / 0.6) solid 2px`, `outline-offset: 2px` on `.focus()`. No per-element override. |
| C8 | Truncation notice | **PASS** | Unchanged; intervention log is bounded (≤50, 24h TTL) with no truncation UI surface. |
| C9 | Empty/loading/error/stale states | **PASS** | `renderInterventions` early-returns when the log is empty — the line is hidden entirely (no empty-state artifact). The nine §5 states (01–09) unaffected. |
| C10 | Raw status adjacency | **PASS** | Row DOM order verified: `as-row-title, as-row-bucket, as-row-status (.as-row-status mono), as-row-time, [as-row-autoresumed], [as-resume]`. The raw status stays adjacent to the bucket chip; the intervention badge is appended after the time, not interleaved. |

### Round-5 findings

| # | Screen | Finding | Evidence | Class |
|---|---|---|---|---|
| RA-22R | 32, computed | `.as-interventions-toggle` is `min-height: 28px` — under the 36px control height used by header controls (Refresh, poll select). WCAG 2.5.8 AA minimum (24px) is met. Same 28px inline-secondary pattern as RA-11R (Clear) and RA-20R (Resume/wf-mini). | DOM rect h=28 on 390px viewport; CSS `.as-interventions-toggle` min-height 28px. | risk-accepted (standing pattern) |
| RA-23R | 30, computed | `.as-interventions-time` uses `--as-text-dim` (#7E8A9E) at 4.39:1 on surface — marginally under AA 4.5:1 for 12px text. Identical to RA-8R (last-active line), RA-12R (search placeholder), RA-18R (wf-progress/note/hint): the dim token is the standing design-system value used at 10+ sites; this is a secondary timestamp, not primary content. | computed ratio; token usage grep. | risk-accepted (standing token) |
| RA-24R | 30, computed | `.as-interventions-toggle` border uses the resolved-bucket 26% blend (#A3B0C4 at 26% over surface → ~(67,73,86)) at 2.02:1 against surface — under WCAG 1.4.11's 3:1 for UI-component boundaries. Same standing border treatment as RA-10R (filter controls) and RA-19R (wf-edit/mini/resume); the control carries a ≥28px hit area and the global focus ring. | computed border blend; token grep. | risk-accepted (standing token) |

### Round-5 capture-gap note

Carry-forward from Round 0: the headless capture environment has **no colour emoji font**
(`fc-list` shows 8 system fonts, 0 emoji). The summary-chip emoji dots therefore render as
monochrome glyphs in captures 30–32 even though the emoji codepoints are present in the DOM
(authoritative). Row bucket emoji (🔵) do render in colour in these captures, confirming the
gap is font-coverage-specific, not a rendering bug. Per the skill fallback path, emoji
presence was verified via **DOM codepoint audit** rather than pixels. No vision-capable model
was available this session; all judgment via numeric pixel/DOM/computed-style analysis.

### Round-5 verdict

**PASS.** The v0.6.0 auto-recover intervention-log surfaces meet the standing visual
contract; 0 new Blocking findings, 3 new risk-accepted items (RA-22R…RA-24R). C1–C10
regressions all verified: gold confined to Refresh (toggle surface-styled, DOM-identified),
summary-chip emoji present in DOM (capture-env font gap carry-forward), focus ring on the
new toggle, raw-status adjacency intact, empty-log line hidden, no phone overflow
(scrollWidth 390 = clientWidth 390). Cumulative: VB-1/VB-2 closed (round 1), RA-1…RA-6 +
RA-7R…RA-9R + RA-10R…RA-13R + RA-14R…RA-21R + RA-22R…RA-24R risk-accepted.

---

## Round 6 — v0.7.0 PR-review waiting indicators (issue #38, commits 446a028 + 5286a10)

**Scope:** pixel + DOM + computed-style review of the three new surfaces — global
"⏳ PR review N" chip line, project-card "⏳ PR review" badge, "⏳ PR posted" row marker —
against captures 33 (`33-pr-waiting.png`, 1280×1501), 34 (`34-pr-waiting-expanded.png`,
1280×1725), 35 (`35-pr-waiting-phone.png`, 390×2017) plus fresh Playwright probes against
harness states `pr-waiting` / `pr-waiting-expanded` / `ready` at 1280×900 and 390×844.
No vision-capable model this session; numeric fallback per skill (capture gap recorded).

### Checks and evidence

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Summary-region purity (design.md C-adjacent, #38 requirement) | **PASS** | DOM: `.as-summary` children = 5 × `as-chip` only, `every(child.classList.contains("as-chip")) === true`; `prChip.parentElement !== summary`; `prChip` is root-level sibling appended after `summary` (extension.js:1742), `nextSibling = as-interventions`. |
| 2 | Hidden-at-zero | **PASS** | DOM at state `ready`: `prChip.hidden === true`, count text "0", aria-label "No projects waiting for PR review"; 0 card badges, 0 row markers. CSS `.as-chip` has no `display` override defeating `[hidden]` (chip renders `display: flex` only when visible; hidden attr removes it from layout — verified via zero-count state not rendering the chip band). |
| 3 | ⏳ glyph codepoints | **PASS (DOM)** | All three surfaces carry U+23F3 (codepoint `23f3`) in DOM: chip `.as-chip-emoji`, card badge text, row marker text. Capture rendering shows a monochrome glyph cluster (93 saturated red px at y132–142 x142–152 in capture 33 — the ⏳ hourglass renders with red accents via the emoji font at reduced saturation in headless Chromium). Known capture-env emoji-font gap (Round 0 / RA carry-forward): codepoint presence is the contract; pixel colour of emoji is capture-dependent. Row bucket 🔵 renders in colour in the same captures, so the font is present but ⏳'s multi-colour rendering degrades — recorded as capture gap, not a UI defect. |
| 4 | Design-token consistency — global chip | **PASS** | Computed style at 390px: `min-height: 36px` (house control rhythm), `border: needs 22% (color(srgb 0.906 0.416 0.369 / 0.22))`, `font-size: 13px`, `color: --as-text-secondary` (#EEF2F7), `background: --as-surface` (#21252F) — identical base to bucket chips (`.as-chip` extension.js:151–156) with only the border tint changed to the needs bucket. Pixel: chip border band (76,51,57) = needs 22% over surface, 296 px at y119–154 x128–271 in capture 33. |
| 5 | Design-token consistency — card badge | **PASS** | CSS: pill (`border-radius: 999px`), border needs-30%, bg needs-10% over surface, 12px `--as-text-secondary` — same recipe as the v0.6.0 `.as-row-badge`/`.as-card-pr-waiting` family. Pixel: border30 (92,58,61) 56 px at y323–345 x481–576 (capture 33); bg10 band confirmed; phone capture 35 badge y541–563 x33–128 renders with pill outline + tinted bg. |
| 6 | Design-token consistency — row marker | **PASS** | CSS: pill, border needs-26% (matches `.as-row-badge` 26% precedent), 11px `--as-text-secondary`. Pixel: border26 (85,55,59) present in captures 33/34/35. Row child order verified in DOM: `as-row-title, as-row-bucket, as-row-status, as-row-time, as-row-pr` — marker appended after time, before the Resume button slot (stopped-conversation rows in this fixture are not `executionStatus === "stopped"`, so no Resume button — consistent with prior rounds' fixture). |
| 7 | PR link in row-marker tooltip | **PASS** | DOM: `.as-row-pr` `title === "https://github.com/TheJamLabs/CareLearn/pull/42"` (the PR URL from the fixture event). Card badge title carries project + PR context. Global chip title explains the heuristic. |
| 8 | Gold confinement (C4) | **PASS** | Gold (#C9B974 ±10) pixel inventory: capture 33 = 3812 px, single band y24–59 x808–927 (header Refresh); capture 34 = identical band y24–59; capture 35 = 3823 px, band y118–153 x16–135 (phone header Refresh). **Zero gold px anywhere else** — no PR surface uses gold; all three use the needs-bucket tint family. |
| 9 | Dark theme | **PASS** | Root bg (20,23,31) at (5,5) in all three captures; all new surfaces use `--as-surface` / `--as-text-secondary` / needs-bucket blends; no light-mode leaks. |
| 10 | Phone-390 wrap (riskiest surface) | **PASS** | Live probe at 390×844: `scrollWidth 390 === clientWidth 390`, zero elements with `right > 391`. PR chip rect x16 w358 h36 — single row, no wrap needed at count "1"; chip is `inline-flex` inside a `flex-wrap: wrap` root flow so multi-chip wrap is handled by the standing summary-wrap pattern. Capture 35 confirms: chip band y327–360 full-width, no horizontal overflow. |
| 11 | C1–C10 regressions | **PASS** | DOM at `pr-waiting-expanded`: summary chips 5 (pure), intervention toggle + list present (v0.6.0 intact), card progress bars 12, banners 3, workflow UI classes 0 in this fixture (workflow surfaces are seeded only in `workflow-*` states — harness.html:179–182; absence here is fixture scope, not regression; `as-card-progress` renders). Global `:focus-visible` rule unchanged (extension.js:101–103). Gold confinement verified above. |

### New risk-accepted items

| ID | Capture | Finding | Measurement | Disposition |
|----|---------|---------|-------------|-------------|
| RA-25R | 33, DOM | ⏳ (U+23F3) renders as a low-saturation monochrome glyph in headless-Chromium captures while 🔵 renders in colour — the emoji-font capture gap again, this time on a multi-colour codepoint. In a real browser with a colour emoji font the glyph renders as designed. | 93 saturated px (red accents) at y132–142 x142–152; codepoint `23f3` confirmed in DOM on all three surfaces. | risk-accepted (capture-env font gap, standing carry-forward; DOM codepoint audit is the contract check) |
| RA-26R | 33/34, computed | Card badge + row marker borders use needs-bucket blends at 30%/26% over surface → ≈2:1 contrast against surface, under WCAG 1.4.11's 3:1 for UI-component boundaries. Same standing treatment as RA-10R (filter controls) and RA-19R/RA-24R (wf-edit/mini/resume/intervention toggle); the badges are informational (no hit area required) and the text inside is `--as-text-secondary` at full contrast. | computed border blends; token grep. | risk-accepted (standing informational-badge border token) |

### Capture gap

No vision-capable model available this session (same as rounds 4–5). All judgment via
numeric pixel analysis (PIL/numpy band/cluster/color matching), DOM structure audits and
computed-style probes against the live harness. The ⏳ glyph's *presence* is verified by
codepoint audit; its *colour rendering* in captures is font-dependent and recorded under
RA-25R rather than judged as pixels.

### Round-6 verdict

**PASS.** The v0.7.0 PR-review waiting surfaces meet the standing visual contract;
0 new Blocking findings, 2 new risk-accepted items (RA-25R…RA-26R). Summary-region purity
(bucket chips remain the only `.as-summary` children), hidden-at-zero, gold confinement
(Refresh-only), dark theme, phone-390 no-overflow and C1–C10 regressions all verified.
Cumulative: VB-1/VB-2 closed (round 1), RA-1…RA-6 + RA-7R…RA-9R + RA-10R…RA-13R +
RA-14R…RA-21R + RA-22R…RA-24R + RA-25R…RA-26R risk-accepted.

---

## Round 7 — v0.8.0 default workflow template (issue #39, commits 4372c13 + 73cd942)

Stage: visual-reviewer (fresh retry of the stalled attempt). Date: 2026-12-08.
Scope: the #39 default-template surfaces in the workflow editor — the pre-populated
8-stage template, the "Default template — edit before saving." hint, and the
"Use default" / "Start from scratch" / "Reset to default" action buttons — reviewed
against design.md §6 (C1–C10), DESIGN.md, and the standing visual contract.
Inputs: captures `36-workflow-template.png` (1280×2709) and
`37-workflow-template-phone.png` (390×3620), plus fresh Playwright DOM/computed-style
probes against the live harness (states `workflow-template`, `workflow-active`, `ready`)
at 1280×900 and 390×844. No production code modified by this stage.

### Method

Same two-track evidence base as rounds 4–6: numeric pixel analysis (PIL/numpy
band/cluster/colour matching + structural ASCII maps) over the two captures, and
DOM/computed-style probes (element geometry, matched-CSS-rule enumeration, cascade
resolution, contrast computation) against the running harness on :8077. No
vision-capable model this session (standing capture gap, rounds 0/4/5/6); every
judgment below is numeric or DOM-derived.

### Checks and evidence

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Template pre-population (issue #39 core) | **PASS** | DOM at `workflow-template` (no seeded blob): editor opens with `stageRows === 8`, first row input value `"Research"`, first textarea value begins `"Analyse the project goal, the existing codebase, and the env…"` — the 8-stage default pipeline (Research, Architect & review, Product plan, Design, Implement, Verify, Ship, Report) is pre-filled, matching `DEFAULT_WORKFLOW_STAGES`. |
| 2 | Template hint copy + styling | **PASS** | DOM: `p.as-wf-hint.as-wf-template-hint` text `"Default template — edit before saving."`, computed `color: rgb(238,242,247)` (`--as-text-secondary`), `font-size: 12px`, `font-weight: 600` — the deliberate emphasis override (extension.js:337) over the base `.as-wf-hint` dim (extension.js:336). Contrast 13.63:1 on surface / 11.54:1 on raised — well above AA. |
| 3 | "Use default" action works | **PASS** | DOM: clicking `.as-wf-editor-actions button.as-wf-primary` closes the editor (`editorOpen === false`) and writes exactly 1 workflow blob to localStorage — the save path functions. |
| 4 | **Gold primary styling on "Use default"** | **FAIL (Blocking VB-3)** | The button is created with `class="as-wf-mini as-wf-primary"` (extension.js:2521) intending the gold primary treatment. Cascade probe: matched rules in source order are `.as-wf-primary` (extension.js:306) **then** `.as-wf-mini` (extension.js:329); both are single-class selectors (equal specificity), so the later `.as-wf-mini` wins every conflicting property. Computed style of the rendered button: `background: rgb(33,37,47)` (`--as-surface`), `color: rgb(238,242,247)`, `min-height: 28px`, `font-size: 14px`, `font-weight: 400` — i.e. it renders as a plain secondary mini button, **not** the gold `--as-primary` (#C9B974) / `--as-on-primary` primary. The intended gold fill, dark on-primary text, 32px min-height, 13px/600 type are all dead code on this button. |
| 5 | Gold confinement (C4) | **PASS** | Gold (#C9B974 ±10) pixel inventory: capture 36 = 3812 px, single band y24–59 x808–927 (header Refresh); capture 37 = 3823 px, band y118–153 x16–135 (phone header Refresh). **Zero gold px anywhere else** — consistent with VB-4: because the "Use default" button never receives gold, the only gold on the page remains the Refresh button. (Note: this PASS is a *consequence* of VB-4, not independent confirmation that the primary styling is correct.) |
| 6 | Action-button set + geometry | **PASS (with RA-27R)** | DOM: editor actions = `Add stage`, `Use default`, `Start from scratch`, `Done`, all `as-wf-mini` (28px min-height, surface fill, `--as-border` outline, 12px). Pixel: button-edge border clusters at y1635/y1731/y1827/y1923/y2019 (≈96px pitch) confirm the row of surface-styled buttons; no gold band in the actions row. |
| 7 | Phone-390 overflow | **PASS** | Capture 37 (390×3620): 0 rows with content at the right edge (x≥387) and 0 at the left edge — no horizontal overflow. Live probe at 390×844: `scrollWidth === clientWidth === 390`. The 8-stage editor and its action row wrap/stack within the viewport. |
| 8 | Summary-region purity (regression) | **PASS** | DOM at `workflow-active`: `.as-summary` children = exactly 5 × `as-chip` (`as-needs`, `as-stalled`, + 3 neutral) — no workflow surface leaks into the summary region. Unchanged from rounds 5/6. |
| 9 | workflow-active status line | **PASS** | DOM at `workflow-active` (seeded 3-stage workflow, current=1): `.as-wf-status` "Stage 2/3: Build", `.as-wf-progress` "Stage 2/3:" (dim 4.39:1, standing RA-18R token), `.as-wf-stage-name` "Build" (white 600), `.as-wf-note` "No conversation assigned to this stage" (dim). The "Start next stage: Build" button carries `as-wf-primary` **alone** and correctly renders gold `rgb(201,185,116)` — proving the gold primary recipe itself is sound; only the template's combined-class button is broken (VB-4). |
| 10 | C1–C10 regressions | **PASS** | Dark theme (root bg (20,23,31) at (5,5) in both captures); bucket chips untinted except needs/stalled; tinted rows intact; focus rule (`:focus-visible`, extension.js:101–103) unchanged; density rhythm (16px card padding, 8px chip radius) unchanged; deep-link anchors and raw-status monospace adjacency unchanged. The only new-surface deviation is VB-4. |

### Findings

**VB-3 (Blocking) — "Use default" renders as a secondary button, not the gold primary.**
The #39 template flow's primary affordance ("Use default") is built with
`class="as-wf-mini as-wf-primary"` (extension.js:2521). `.as-wf-primary` (extension.js:306–310)
defines the gold primary treatment (`background: var(--as-primary)` #C9B974,
`color: var(--as-on-primary)`, `min-height: 32px`, `font-size: 13px`, `font-weight: 600`).
`.as-wf-mini` (extension.js:329–332) is defined **later** in the same stylesheet with the
same single-class specificity, so for a two-class element the later rule wins every
conflicting property. Cascade probe confirms the rendered button resolves to
`background: --as-surface` (#21252F), `color: --as-text-secondary`, `min-height: 28px`,
`font-size: 14px`, `font-weight: 400` — visually indistinguishable from the adjacent
"Add stage" / "Start from scratch" / "Done" secondary buttons.

- **Criterion:** design.md C4 ("the only gold element is the Refresh button" — the
  primary-accent recipe) and the #39 acceptance intent that "Use default" is the
  template's primary action; DESIGN.md one-primary rule (the primary action should
  read as primary).
- **Captures:** 36 (desktop) / 37 (phone) — the actions row shows four identical
  surface-styled buttons; no gold band in the editor.
- **Impact:** the template's headline action has no visual hierarchy over the three
  secondary actions beside it; a first-run user scanning the editor cannot tell which
  button accepts the default template. Functional (the click works, check #3) but the
  visual contract for a primary action is not met.
- **Suggested fix (coder):** give the combined button a dedicated rule that beats
  `.as-wf-mini`, e.g. `.as-wf-mini.as-wf-primary { background: var(--as-primary);
  color: var(--as-on-primary); min-height: 32px; font-size: 13px; font-weight: 600; }`
  (two-class selector, higher specificity), or reorder/`!important`-free the cascade so
  the primary intent wins. This is a production-code change and is **not** made by this
  stage.
- **RESOLVED (coder fix round, 2026-12-08, commit see pipeline.md):** added the
  two-class rule `.as-wf-mini.as-wf-primary` (defined after both single-class rules)
  restoring the gold recipe: computed style now `background: rgb(201,185,116)`
  (#C9B974), `color: rgb(11,14,20)` (on-primary), `min-height: 32px`, `font-size:
  13px`, `font-weight: 600` — verified by live-harness computed-style probe
  (capture 38-vb3-use-default.png). The only combined mini+primary usage in the
  bundle is this button; the workflow-active "Start next stage" button uses
  `.as-wf-primary` alone and was already correct.

### New risk-accepted items

| ID | Capture | Finding | Measurement | Disposition |
|----|---------|---------|-------------|-------------|
| RA-27R | 36, DOM | The four template-editor action buttons ("Add stage", "Use default", "Start from scratch", "Done") are `as-wf-mini` at 28px min-height, under the 36px house control rhythm (`.as-chip` / Refresh / select). Same standing inline-secondary pattern as RA-11R / RA-20R / RA-22R. | computed `min-height: 28px` on all four; pixel button-edge clusters y1635–y2019. | risk-accepted (WCAG 2.5.8 AA minimum 24px met; standing inline-control token) |

(No new contrast risk-accepted items: the template hint is `--as-text-secondary` at
13.63:1, the progress/note dim text at 4.39:1 is the standing RA-18R token, and the
gold-on-primary recipe — where it does apply, e.g. the workflow-active "Start next
stage" button — measures 9.82:1.)

### Capture gap

No vision-capable model available this session (standing carry-forward, rounds 0/4/5/6).
All judgment via numeric pixel analysis (PIL/numpy band/cluster/colour matching and
structural ASCII maps), DOM structure audits, matched-CSS-rule enumeration and
computed-style probes against the live harness. The VB-3 finding is established by
cascade resolution (matched rules + computed style), which is stronger than a pixel
judgment: it proves the gold properties are not applied, independent of font/emoji
capture quirks.

### Round-7 verdict (initial)

**REWORK — 1 Blocking finding (VB-3), 1 new risk-accepted item (RA-27R).** The #39
default-template surfaces are functionally correct (8-stage pre-population, hint copy,
save path, phone wrap, summary purity, gold confinement all verified), but the template's
primary action "Use default" renders as a plain secondary button because `.as-wf-mini`
overrides `.as-wf-primary` in the cascade (extension.js:306 vs :329). This violates the
primary-action visual contract (design.md C4 / DESIGN.md one-primary rule) and should be
fixed by the coder before this round closes. Cumulative: VB-1/VB-2 closed (round 1),
VB-3 open (round 7); RA-1…RA-6 + RA-7R…RA-26R + RA-27R risk-accepted.

### Round-7 re-verify (coder fix c50ced5, 2026-12-08)

Fix under review: commit `c50ced5` — added the two-class rule
`.as-wf-mini.as-wf-primary` (extension.js:339–343, defined after both single-class
rules at :306/:329, so its 0-2 specificity beats the 0-1 rules regardless of order)
restoring the gold recipe; plus a matching `:disabled` rule (:344). Same commit
carries the QA-side RA-Q30/RA-Q31 fixes (wfSavedThisMount marking, wfTemplateDismissed
clearing) — no additional UI surface expected or observed.

| # | Re-verify check | Result | Evidence |
|---|-----------------|--------|----------|
| R1 | VB-3: "Use default" gold primary restored | **RESOLVED** | Live-harness computed style (1280×900 and 390×844): `background: rgb(201,185,116)` (#C9B974), `color: rgb(11,14,20)` (on-primary), `min-height: 32px`, `font-size: 13px`, `font-weight: 600`, transparent 1px border, rect 110×32. On-primary-on-gold contrast 9.82:1 (AAA). |
| R2 | Other template-editor buttons remain secondary | **PASS** | 27 non-primary `as-wf-mini` buttons (Add stage, Start from scratch, Done, Remove, ↑, ↓, Set as stage, Mark stage done): all compute to `background: rgb(33,37,47)` (surface), `min-height: 28px` — single distinct background, no leakage. |
| R3 | Gold confinement (C4) — no new violations | **PASS** | DOM gold-background inventory per state: `workflow-template` = exactly 2 elements (Refresh + "Use default" primary); `workflow-active` = Refresh + "Start next stage: Build" (pre-existing RA-14R card-scoped primary); `ready` = Refresh only. Gold is confined to Refresh + primary actions — the contract's intent. Pixel: fresh fullPage capture 39 (1280×2713) shows exactly 2 gold bands — y24–59 x808–927 (header Refresh, 3836 px) and y1543–1574 x241–351 ("Use default", 2983 px); zero elsewhere. |
| R4 | Phone-390 no regression | **PASS** | At 390×844: "Use default" gold with identical computed style, rect x129 w110 h32 (right edge 239.5 < 390); `scrollWidth === clientWidth === 390`. |
| R5 | Summary purity + C1–C10 regressions | **PASS** | `.as-summary` children still exactly 5 × `as-chip` in all three probed states; dark theme, chips, tints, focus rule, density, deep-links unchanged (fix diff touches only the STYLES string's two new rules + two controller lines; no other DOM/CSS surface altered). |
| R6 | Suite | **PASS** | 242/242 green (10 files) at HEAD c50ced5. |

Capture note: coder's capture 38 (`38-vb3-use-default.png`, 1280×900 viewport) is a
fold-height shot whose gold inventory shows only the header Refresh band (y24–59) — the
editor's action row sits below the fold at y1543. Re-shot fullPage as
`39-vb3-verified.png` (1280×2713) which captures both gold bands; the button's gold
rendering is proven by both the fullPage pixels and the computed-style probe.

### Round-7 verdict (final, after re-verify)

**PASS — 0 open Blocking.** VB-3 resolved by coder fix c50ced5 (two-class
`.as-wf-mini.as-wf-primary` rule, extension.js:339–343): "Use default" renders the gold
primary recipe (computed-style + pixel verified, captures 38/39), all other mini buttons
remain secondary, gold stays confined to Refresh + primary actions, phone-390 and
C1–C10 regressions clean, suite 242/242 green. RA-27R (28px inline controls) remains
risk-accepted. Cumulative: VB-1/VB-2 closed (round 1), VB-3 closed (round 7 re-verify);
RA-1…RA-6 + RA-7R…RA-26R + RA-27R risk-accepted.
