# Hindsight stage report — agent-status (stage-10 memory steward)

Date: 2026-12-06 · Stage: hindsight · Status: DONE

## Bank & routing verification

- Target bank: `coding-agent::openhands-dashboard`.
- Routing mode: **plain multi-bank MCP URL** (`http://hindsight:8888/mcp` per
  `~/.openhands/settings.json`). Every `search_pages` / `recall` / `retain` call in
  this stage passed `bank_id="coding-agent::openhands-dashboard"` explicitly.
  No call was made to any other bank; nothing was written to the unrouted default
  (CareLearn) bank.
- Bank existence: confirmed — the documentation stage's retain landed. Its facts
  carry `chunk_id` prefix `coding-agent::openhands-dashboard_129ccd81-…` and
  recall with the explicit bank_id surfaces them (docs-map facts: user guide,
  install, runbook, limitations, images, README polish).
- Note: `hindsight_search_pages` (curated pages index) returns 0 results — the
  pipeline retains facts, not pages, so the pages index is legitimately empty.
  `recall` is the working retrieval path and returns high-quality hits for all
  key queries. Not a defect; recorded so future runs don't chase it.

## Verified retained (pre-existing, confirmed by recall)

| Coverage area | Evidence (sample fact ids) |
|---|---|
| Project identity (what it is, repo, manifest schema 1 / host API 1, single-file ESM, zero runtime deps) | `8fcf4d11`, `7d5c3d30`, `10e385f3` |
| Install target (user's tailnet Canvas `office-pc-linux.tail2825d2.ts.net:4180`, user-performs-install R-13, Path A/B) | `40865147`, `810e8803`, `9b7ea30a` |
| Locked product decisions (Stalled own bucket + divergence, 1,000-cap, coordinators included+flagged, description-as-goal, 15s poll default 5/15/60/off) | `0eb7d9a8`, `6219caac`, `c3a72371`, `e9954415`, `2ceae9e3`, `491e9043` ("never revisit") |
| Architecture decisions (canonical app-side classifier, B1 `tags.ask` mapping §5.1/§6.3, B2 inclusive-cursor dedupe §6.2, RA7 coordinator normalization §6.1, D6 lifecycle generation counter + disposer chain, D5 polling-only) | `29101841`, `ffe0b8af`, `03e16428`, `ad3db1c8`, `3b24d1aa`, `90aa7ecf` |
| Delivery story (17 WL items, issues #5–#31 closed, QA/security/visual PASS incl. visual after one fix round 353c8d8, CI green, docs map commits df2e0e6/e59d121) | `a4b28c4c`, `aa5ec4d5`, `4bd73453`, `fe46f618`, `fc7f4cfe`, `794ec4ff` |
| Ops/testing (green = 101 vitest + vendored validator, semver releases, CI on push+PR) | `00c535e9`, `4522ea68`, `965a98d9` |
| Environment learnings (playwright-core + /usr/bin/chromium, no emoji font → DOM verification, fixture route interception, write_artifact path constraint) | `d2e45144`, `e633a321`, `34c710ce` |
| Documentation stage retain (docs map, limitations summary) | `61b6e9da`, `ca663b66`, `8f38173a`, `74c9560e`, `b58062a1` |

## Fixes applied this stage

Two retains (both `accepted`), closing the only coverage gaps found:

1. `faa349fb-7d37-4082-a8cc-34cff7b65b28` — consolidated **limitations with
   revisit triggers** (all 14 rows of docs/limitations.md, including the
   previously-missing raw-project-id-in-fallback row and the "never revisit"
   markers). Tags: `agent-status, debt, limitations, revisit-triggers`.
2. `467c6095-3ce1-43be-95e7-5e33f47b8534` — **delivery story summary** as a
   single retrievable fact (17 WL items, #1–#31 closed, all gates PASS with the
   visual fix round, CI green, docs commits, final HEAD 50a89d3).
   Tags: `agent-status, delivery, pipeline`.

## Quality diagnosis

- **Retrieval quality: healthy.** All pipeline-persona lookups (prior architecture
  decisions, past Blocking findings, prior requirements decisions, limitations,
  docs map) surface the correct facts with high reranker scores; locked decisions
  carry explicit "never revisit / locked" wording so they won't be re-litigated.
- **Duplicates: acceptable, server-side.** Each retained fact appears both as a
  `world` fact (with document_id, context, tags) and a derived `observation`
  (document_id null). This is the bank's own extraction pattern, not double
  retention by stages; no stage wrote the same fact twice.
- **Metadata: good.** All facts tagged (`agent-status` + area), file-path metadata
  present in text where it matters (docs paths, architecture §refs, commits).
- **Stale claims: none found.** Facts match the delivered state (101 tests,
  commits 353c8d8/e4bdc08/df2e0e6/e59d121/50a89d3).
- **Context pollution: none.** No cross-bank writes; no unrelated-project facts.

## Destructive operations held

None required. No duplicates worth deleting, no bloated pages, no stale pages.
(For the record: the derived-observation duplication noted above could in
principle be pruned server-side, but it aids recall redundancy and is the bank's
designed behaviour — no action recommended.)

## Capture gaps for the next run

- `hindsight_search_pages` index is empty (facts-only bank). If the pipeline
  wants page-level search, a future stage should create pages; otherwise keep
  using `recall` with explicit `bank_id`.
- The documentation stage's reported operation id `1d9dd6ad` could not be
  matched to a fact id directly (recall surfaces fact ids, not operation ids);
  the retain's *content* is verified present, which is the substantive check.

## Remember for next time

- Bank: `coding-agent::openhands-dashboard`; MCP URL is plain multi-bank —
  ALWAYS pass `bank_id` explicitly on every hindsight call.
- Retrieval path for this bank is `recall`, not `search_pages` (pages empty by design).
- Locked decisions are marked "never revisit" in the bank — respect them.