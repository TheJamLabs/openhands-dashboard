// agent-status — read-only Agent Canvas App (Canvas Extensions API, host API 1).
// Single self-contained browser ESM: no imports, no external dependencies,
// no build step. Internal layering per .agents/architecture.md §4:
//   constants → classify → normalize → fetchData → createController →
//   mountStatus → activate
// Zero module-level mutable state: everything a mount owns lives in closures
// created inside mountStatus.

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------

const APP_NAME = "agent-status";
const STORAGE_PREFIX = `agent-status::v1::`;

const BUCKETS = ["needs_you", "stalled", "working", "idle", "resolved", "other"];

const BUCKET_META = {
  needs_you: { label: "Needs you", emoji: "🔴" },
  stalled: { label: "Stalled", emoji: "🟠" },
  working: { label: "Working", emoji: "🟢" },
  idle: { label: "Idle", emoji: "🔵" },
  resolved: { label: "Resolved", emoji: "⚪" },
  other: { label: "Other", emoji: "⚫" },
};

// Display order is the contract (design.md §7): Needs you · Stalled ·
// Working · Idle · Resolved · Other.
const BUCKET_ORDER = ["needs_you", "stalled", "working", "idle", "resolved", "other"];

const POLL_CHOICES = [
  { value: "5000", label: "5s" },
  { value: "15000", label: "15s" },
  { value: "60000", label: "60s" },
  { value: "0", label: "Off" },
];
const DEFAULT_POLL_MS = 15000;

// Filter/sort (#34). Bucket filter values are bucket ids plus "all"; the
// "other" option is only offered when the Other bucket is non-zero.
const FILTER_VALUES = ["all", ...BUCKETS];
const CARD_SORT_CHOICES = [
  { value: "needs_first", label: "Needs-you first" },
  { value: "stalled_first", label: "Stalled first" },
  { value: "last_active", label: "Last active" },
  { value: "name", label: "Name A–Z" },
];
const DEFAULT_CARD_SORT = "needs_first";
// Fixed row rule: state severity, most recent activity first as tiebreak.
const ROW_SEVERITY = { needs_you: 0, stalled: 1, working: 2, idle: 3, resolved: 4, other: 5 };

const FALLBACK_PAGE_LIMIT = 100; // server max per openapi
const FALLBACK_MAX_PAGES = 10; // L2 cap
const FALLBACK_MAX_UNIQUE = 1000; // L2 cap
const ASK_DISPLAY_CAP = 200; // B1: display cap for ask text

const STYLES = `
.agent-status-root {
  --as-surface: var(--oh-color-base-secondary, #21252F);
  --as-surface-raised: var(--oh-surface-raised, #2C313F);
  --as-text: var(--oh-contrast, #FFFFFF);
  --as-text-secondary: var(--oh-foreground, #EEF2F7);
  --as-text-muted: var(--oh-muted, #A3B0C4);
  --as-text-dim: var(--oh-text-dim, #7E8A9E);
  --as-border: var(--oh-border, #4B5468);
  --as-border-subtle: var(--oh-border-subtle, #383F50);
  --as-focus: var(--oh-focus, #FFFFFF);
  --as-primary: var(--oh-color-primary, #C9B974);
  --as-on-primary: var(--oh-accent-foreground, #0B0E14);
  --as-danger: var(--oh-danger, #E76A5E);
  --as-success: var(--oh-success, #A5E75E);
  --as-bucket-needs: #E76A5E;
  --as-bucket-stalled: #F0955A;
  --as-bucket-working: #A5E75E;
  --as-bucket-idle: #6FA8DC;
  --as-bucket-resolved: #A3B0C4;
  --as-bucket-other: #7E8A9E;
  color: var(--as-text-secondary);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 14px;
  line-height: 1.45;
  max-width: 64rem;
  margin: 0 auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}
@media (min-width: 640px) {
  .agent-status-root { padding: 24px; }
}
.agent-status-root *, .agent-status-root *::before, .agent-status-root *::after {
  box-sizing: border-box;
}
.agent-status-root button,
.agent-status-root select {
  font: inherit;
  color: inherit;
}
.agent-status-root a { color: var(--as-text); }
.agent-status-root :focus-visible {
  outline: 2px solid color-mix(in srgb, var(--as-focus) 60%, transparent);
  outline-offset: 2px;
  border-radius: 8px;
}

/* header */
.as-header { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: flex-start; justify-content: space-between; }
.as-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; color: var(--as-text); }
.as-subtitle { margin: 2px 0 0; font-size: 13px; color: var(--as-text-muted); }
.as-updated { margin: 4px 0 0; font-size: 12px; color: var(--as-text-dim); font-variant-numeric: tabular-nums; }
.as-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.as-refresh {
  min-height: 36px; padding: 0 16px; border: 1px solid transparent; border-radius: 8px;
  background: var(--as-primary); color: var(--as-on-primary); font-weight: 600; cursor: pointer;
  transition: background-color 75ms, opacity 75ms;
}
.as-refresh:disabled { opacity: 0.6; cursor: not-allowed; }
.as-poll-label { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--as-text-muted); }
.as-poll-select {
  min-height: 36px; padding: 0 8px; border: 1px solid var(--as-border); border-radius: 8px;
  background: var(--as-surface); cursor: pointer;
}

/* filter bar (#34) */
.as-filter-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.as-filter-label { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--as-text-muted); }
.as-filter-select, .as-search-input {
  min-height: 36px; padding: 0 8px; border: 1px solid var(--as-border); border-radius: 8px;
  background: var(--as-surface); color: var(--as-text); font: inherit; font-size: 13px; cursor: pointer;
}
.as-search-input { min-width: 180px; flex: 1 1 180px; max-width: 320px; cursor: text; }
.as-search-input::placeholder { color: var(--as-text-dim); }
.as-filter-indicator {
  display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 4px 12px;
  border: 1px solid color-mix(in srgb, var(--as-bucket-working) 40%, transparent);
  border-radius: 8px; background: color-mix(in srgb, var(--as-bucket-working) 12%, var(--as-surface));
  font-size: 13px; color: var(--as-text-secondary);
}
.as-filter-clear {
  min-height: 28px; padding: 0 10px; border: 1px solid var(--as-border); border-radius: 6px;
  background: var(--as-surface); color: var(--as-text); font: inherit; font-size: 12px; cursor: pointer;
}
.as-empty-filter {
  border: 1px solid var(--as-border-subtle); border-radius: 12px; background: var(--as-surface);
  padding: 24px; text-align: center;
}

/* summary bar */
.as-summary { display: flex; flex-wrap: wrap; gap: 8px; }
.as-chip {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 4px 12px;
  border: 1px solid color-mix(in srgb, var(--as-bucket-other) 22%, transparent);
  border-radius: 8px; background: var(--as-surface); font-size: 13px; font-weight: 500;
  color: var(--as-text-secondary);
}
.as-chip .as-chip-count { font-weight: 600; color: var(--as-text); }
.as-chip .as-chip-emoji { font-size: 11px; line-height: 1; }
.as-chip.as-dim { color: var(--as-text-dim); border-color: var(--as-border-subtle); }
.as-chip.as-dim .as-chip-count { color: var(--as-text-dim); }
.as-chip.as-emphasized { font-weight: 700; }
.as-chip.as-tinted { background: color-mix(in srgb, var(--bucket-color) 14%, var(--as-surface)); }
.as-chip.as-needs { border-color: color-mix(in srgb, var(--as-bucket-needs) 22%, transparent); }
.as-chip.as-stalled { border-color: color-mix(in srgb, var(--as-bucket-stalled) 22%, transparent); }
.as-chip.as-needs.as-tinted, .as-chip.as-stalled.as-tinted { border-color: var(--bucket-color); }

/* banners */
.as-banner {
  border: 1px solid var(--as-border-subtle); border-radius: 12px; background: var(--as-surface);
  padding: 12px 16px; font-size: 13px; color: var(--as-text-muted);
}
.as-banner.as-stale { border-color: color-mix(in srgb, var(--as-danger) 40%, transparent); color: var(--as-text-secondary); }

/* cards */
.as-cards { display: flex; flex-direction: column; gap: 16px; }
.as-card { border: 1px solid var(--as-border-subtle); border-radius: 12px; background: var(--as-surface); padding: 16px; }
.as-card-toggle {
  display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; width: 100%;
  min-height: 36px; padding: 4px 0; border: 0; background: none; text-align: left; cursor: pointer;
}
.as-card-name { margin: 0; font-size: 15px; font-weight: 600; color: var(--as-text); }
.as-card-name.as-mono { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 13px; }
.as-card-desc { flex-basis: 100%; margin: 0; font-size: 13px; color: var(--as-text-muted); }
.as-badge {
  padding: 2px 8px; border-radius: 999px; background: var(--as-surface-raised);
  font-size: 12px; color: var(--as-text-muted);
}
.as-card-last-active { font-size: 12px; color: var(--as-text-dim); white-space: nowrap; }
.as-card-repo {
  padding: 2px 8px; border-radius: 999px; background: var(--as-surface-raised);
  border: 1px solid var(--as-border); font-size: 12px; color: var(--as-text-secondary);
  text-decoration: none; white-space: nowrap;
}
.as-card-repo:hover { color: var(--as-text); border-color: var(--as-text-dim); }
.as-card-progress {
  height: 4px; margin-top: 6px; border-radius: 999px; overflow: hidden;
  background: var(--as-surface-raised);
}
.as-card-progress-fill {
  display: block; height: 100%; border-radius: 999px;
  background: color-mix(in srgb, var(--as-bucket-resolved) 70%, var(--as-text-dim));
}
.as-card-counts { display: inline-flex; flex-wrap: wrap; gap: 4px; margin-left: auto; }
.as-count-chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--bucket-color, var(--as-border)) 22%, transparent);
  font-size: 12px; font-weight: 600; color: var(--as-text-secondary);
}
.as-chevron { color: var(--as-text-dim); font-size: 12px; }
.as-card-body { margin-top: 12px; border-top: 1px solid var(--as-border-subtle); }

/* rows */
.as-row {
  display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline;
  min-height: 40px; padding: 8px 4px; border-bottom: 1px solid var(--as-border-subtle);
  transition: background-color 75ms;
}
.as-row:last-child { border-bottom: 0; }
.as-row:hover { background: var(--as-surface-raised); }
.as-row.as-tinted-needs { background: color-mix(in srgb, var(--as-bucket-needs) 14%, var(--as-surface)); }
.as-row.as-tinted-stalled { background: color-mix(in srgb, var(--as-bucket-stalled) 14%, var(--as-surface)); }
.as-row.as-tinted-needs:hover, .as-row.as-tinted-stalled:hover {
  background: color-mix(in srgb, var(--as-bucket-needs) 22%, var(--as-surface-raised));
}
.as-row-title {
  flex: 1 1 16rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13px; font-weight: 500; color: var(--as-text); text-decoration: none;
}
.as-row-title:hover { text-decoration: underline; }
.as-row-bucket { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 500; white-space: nowrap; }
.as-row-status { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 12px; color: var(--as-text-dim); white-space: nowrap; }
.as-row-time { margin-left: auto; font-size: 12px; color: var(--as-text-dim); white-space: nowrap; font-variant-numeric: tabular-nums; }
.as-row-ask { flex-basis: 100%; font-size: 13px; color: var(--as-text-secondary); overflow-wrap: anywhere; }

/* resume button (#35) */
.as-resume {
  min-height: 28px; padding: 0 10px; border: 1px solid var(--as-border); border-radius: 6px;
  background: var(--as-surface-raised); color: var(--as-text); font: inherit; font-size: 12px;
  cursor: pointer; white-space: nowrap;
}
.as-resume:hover:not(:disabled) { border-color: var(--as-text-dim); }
.as-resume:disabled { opacity: 0.6; cursor: not-allowed; }

/* auto-recover toggle (#35) */
.as-auto-recover { width: 16px; height: 16px; accent-color: var(--as-primary); cursor: pointer; }

/* intervention log (#37) */
.as-row-autoresumed {
  padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--as-bucket-resolved) 30%, transparent);
  background: color-mix(in srgb, var(--as-bucket-resolved) 10%, var(--as-surface));
  font-size: 11px; color: var(--as-text-secondary);
}
.as-card-autoresumed {
  padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--as-bucket-resolved) 26%, transparent);
  font-size: 12px; color: var(--as-text-secondary);
}
/* PR-waiting heuristic (#38) */
.as-chip.as-pr-waiting { border-color: color-mix(in srgb, var(--as-bucket-needs) 22%, transparent); }
.as-card-pr-waiting {
  padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--as-bucket-needs) 30%, transparent);
  background: color-mix(in srgb, var(--as-bucket-needs) 10%, var(--as-surface));
  font-size: 12px; color: var(--as-text-secondary);
}
.as-row-pr {
  padding: 2px 8px; border-radius: 999px; white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--as-bucket-needs) 26%, transparent);
  font-size: 11px; color: var(--as-text-secondary);
}
.as-interventions { display: flex; flex-direction: column; gap: 6px; }
.as-interventions[hidden] { display: none; }
.as-interventions-toggle {
  align-self: flex-start; min-height: 28px; padding: 2px 10px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--as-bucket-resolved) 26%, transparent);
  background: var(--as-surface); color: var(--as-text-secondary);
  font: inherit; font-size: 12px; cursor: pointer;
}
.as-interventions-toggle:hover { border-color: var(--as-text-dim); color: var(--as-text); }
.as-interventions-list {
  margin: 0; padding: 8px 12px; list-style: none;
  border: 1px solid var(--as-border-subtle); border-radius: 10px; background: var(--as-surface);
  display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto;
}
.as-interventions-list[hidden] { display: none; }
.as-interventions-item {
  display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline;
  font-size: 12px; color: var(--as-text-secondary);
}
.as-interventions-title {
  flex: 1 1 12rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--as-text);
}
.as-interventions-project { color: var(--as-text-muted); }
.as-interventions-time { margin-left: auto; color: var(--as-text-dim); font-variant-numeric: tabular-nums; }

/* multi-stage workflows (#36) */
.as-wf { margin-top: 12px; border-top: 1px solid var(--as-border-subtle); padding-top: 10px; }
.as-wf-status { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; font-size: 13px; color: var(--as-text-secondary); }
.as-wf-stage-name { font-weight: 600; color: var(--as-text); }
.as-wf-progress { font-size: 12px; color: var(--as-text-dim); font-variant-numeric: tabular-nums; }
.as-wf-note { font-size: 12px; color: var(--as-text-dim); }
.as-wf-error { font-size: 12px; color: var(--as-bucket-needs); overflow-wrap: anywhere; }
.as-wf-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
.as-wf-primary {
  min-height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 8px;
  background: var(--as-primary); color: var(--as-on-primary); font: inherit; font-size: 13px;
  font-weight: 600; cursor: pointer; white-space: nowrap;
}
.as-wf-primary:disabled { opacity: 0.6; cursor: not-allowed; }
.as-wf-toggle-label { display: flex; gap: 6px; align-items: center; font-size: 13px; color: var(--as-text-muted); }
.as-wf-auto { width: 16px; height: 16px; accent-color: var(--as-primary); cursor: pointer; }
.as-wf-edit {
  min-height: 28px; padding: 0 10px; border: 1px solid var(--as-border); border-radius: 6px;
  background: var(--as-surface-raised); color: var(--as-text); font: inherit; font-size: 12px;
  cursor: pointer; margin-left: auto;
}
.as-wf-editor { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.as-wf-stage-row { display: flex; flex-direction: column; gap: 4px; padding: 8px; border: 1px solid var(--as-border-subtle); border-radius: 8px; background: var(--as-surface-raised); }
.as-wf-stage-line { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.as-wf-input, .as-wf-textarea {
  border: 1px solid var(--as-border); border-radius: 6px; background: var(--as-surface);
  color: var(--as-text); font: inherit; font-size: 13px; padding: 4px 8px;
}
.as-wf-input { flex: 1 1 10rem; min-width: 0; min-height: 30px; }
.as-wf-textarea { width: 100%; min-height: 52px; resize: vertical; }
.as-wf-input::placeholder, .as-wf-textarea::placeholder { color: var(--as-text-dim); }
.as-wf-mini {
  min-height: 28px; padding: 0 8px; border: 1px solid var(--as-border); border-radius: 6px;
  background: var(--as-surface); color: var(--as-text-secondary); font: inherit; font-size: 12px; cursor: pointer;
}
.as-wf-mini:disabled { opacity: 0.5; cursor: not-allowed; }
.as-wf-mini.as-danger { color: var(--as-bucket-needs); }
/* VB-3: .as-wf-mini is defined after .as-wf-primary at equal specificity,
   so the later rule would win every conflicting property. This two-class
   rule (defined after both) restores the gold primary recipe on combined
   mini+primary buttons. */
.as-wf-mini.as-wf-primary {
  min-height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 8px;
  background: var(--as-primary); color: var(--as-on-primary); font-size: 13px;
  font-weight: 600; white-space: nowrap;
}
.as-wf-mini.as-wf-primary:disabled { opacity: 0.6; }
.as-wf-editor-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.as-wf-hint { font-size: 12px; color: var(--as-text-dim); margin: 0; }
.as-wf-template-hint { color: var(--as-text-secondary); font-weight: 600; }

/* error / empty / skeleton */
.as-panel {
  border: 1px solid color-mix(in srgb, var(--as-danger) 40%, transparent); border-radius: 12px;
  background: var(--as-surface); padding: 24px; text-align: center;
  display: flex; flex-direction: column; gap: 8px; align-items: center;
}
.as-panel-title { font-size: 15px; font-weight: 600; color: var(--as-text); margin: 0; }
.as-panel-detail { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 12px; color: var(--as-text-muted); margin: 0; overflow-wrap: anywhere; }
.as-panel-hint { font-size: 13px; color: var(--as-text-muted); margin: 0; }
.as-empty { border: 1px solid var(--as-border-subtle); border-radius: 12px; background: var(--as-surface); padding: 32px 24px; text-align: center; display: flex; flex-direction: column; gap: 4px; }
.as-card-error { padding: 12px 4px; font-size: 13px; color: var(--as-text-muted); }
.as-skeleton { border-radius: 8px; background: var(--as-surface-raised); animation: as-pulse 1.2s ease-in-out infinite; }
.as-skeleton-chip { display: inline-block; width: 110px; height: 36px; }
.as-skeleton-card { height: 72px; margin-bottom: 8px; }
@keyframes as-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }

.as-footer { font-size: 12px; color: var(--as-text-dim); }

@media (prefers-reduced-motion: reduce) {
  .agent-status-root *, .agent-status-root *::before, .agent-status-root *::after {
    transition: none;
    animation: none;
  }
}
`;

// ---------------------------------------------------------------------------
// classify — canonical classifier (pure), architecture §5.1 rules 1–11
// ---------------------------------------------------------------------------

function classify(row) {
  const status = typeof row.executionStatus === "string" ? row.executionStatus : null;
  const resolved = row.resolved === "user" || row.resolved === "auto" ? row.resolved : null;
  const turn = row.turn === "asking" || row.turn === "finished" ? row.turn : null;

  switch (status) {
    case "deleting":
      return "other"; // rule 1
    case "running":
      return "working"; // rule 2
    case "stuck":
      return "stalled"; // rule 3 (diverges from server needs_you by design)
    case "error":
      return "stalled"; // rule 4
    case "waiting_for_confirmation":
      return "needs_you"; // rule 5
    case "paused":
      return "needs_you"; // rule 6
    case "finished":
      if (resolved) return "resolved"; // rule 8 (before 7: resolved wins over asking)
      if (turn === "asking") return "needs_you"; // rule 7
      return "idle"; // rule 9
    case "idle":
      return "idle"; // rule 10
    case "starting":
    case "init":
      return "working"; // defensive: future agent-server versions (§5.3)
    default:
      return "other"; // rule 11
  }
}

// ---------------------------------------------------------------------------
// normalize — tolerant response parsing (pure), architecture §6.4
// ---------------------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Read a list from a response object tolerantly: first present array among keys. */
function pickArray(obj, keys) {
  if (Array.isArray(obj)) return obj;
  if (!isPlainObject(obj)) return null;
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key];
  }
  return null;
}

function str(value) {
  return typeof value === "string" ? value : null;
}

function capAsk(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null; // B1: empty/whitespace → null
  return trimmed.length > ASK_DISPLAY_CAP ? `${trimmed.slice(0, ASK_DISPLAY_CAP)}…` : trimmed;
}

function normalizeProjectConversation(raw, { isCoordinator = false } = {}) {
  if (!isPlainObject(raw)) return null;
  const id = str(raw.conversation_id);
  if (!id) return null;
  const row = {
    id,
    title: str(raw.title) ?? "(untitled)",
    executionStatus: str(raw.execution_status),
    resolved: raw.resolved === "user" || raw.resolved === "auto" ? raw.resolved : null,
    turn: raw.turn === "asking" || raw.turn === "finished" ? raw.turn : null,
    ask: capAsk(str(raw.ask)),
    updatedAt: str(raw.updated_at),
    pullRequests: Array.isArray(raw.pull_requests) ? raw.pull_requests : [],
    isCoordinator,
    projectId: null,
  };
  row.bucket = classify(row);
  return row;
}

function normalizeSearchItem(raw) {
  if (!isPlainObject(raw)) return null;
  const id = str(raw.id);
  if (!id) return null;
  const tags = isPlainObject(raw.tags) ? raw.tags : {};
  const row = {
    id,
    title: str(raw.title) ?? "(untitled)",
    executionStatus: str(raw.execution_status),
    resolved: tags.resolved === "user" || tags.resolved === "auto" ? tags.resolved : null,
    turn: tags.turn === "asking" || tags.turn === "finished" ? tags.turn : null,
    ask: capAsk(str(tags.ask)), // B1: ask comes from tags.ask in fallback mode
    updatedAt: str(raw.updated_at),
    pullRequests: [], // search items carry no pull_requests on 1.64.1
    isCoordinator: false, // coordinators are not flagged in fallback mode (RA1)
    projectId: str(tags.project),
  };
  row.bucket = classify(row);
  return row;
}

function normalizeProject(raw) {
  if (!isPlainObject(raw)) return null;
  const id = str(raw.id);
  if (!id) return null;
  return {
    id,
    name: str(raw.name) ?? id,
    description: str(raw.description) ?? "",
    coordinatorConversationId: str(raw.coordinator_conversation_id),
  };
}

// GitHub repo links (#33): the projects API exposes no repository field on
// 1.64.1, but ProjectConversation rows carry pull_requests:
// [{owner, repo, number}]. The first well-formed entry names the repo the
// project's agents actually work in; null when none is present (badge hides).
function projectRepo(rows) {
  for (const row of rows) {
    const prs = Array.isArray(row.pullRequests) ? row.pullRequests : [];
    for (const pr of prs) {
      if (!isPlainObject(pr)) continue;
      const owner = str(pr.owner);
      const repo = str(pr.repo);
      if (owner && repo) return { owner, repo };
    }
  }
  return null;
}

// Agent progress (#33): share of conversations that are settled
// (resolved/idle) vs the rest. This is agent-state progress, NOT GitHub
// issue burndown — the local API exposes no issue data (see projectRepo).
function agentProgress(counts, total) {
  if (!total) return null;
  const settled = (counts.resolved ?? 0) + (counts.idle ?? 0);
  return settled / total;
}

// ---------------------------------------------------------------------------
// Filtering / sorting (#34) — pure helpers, no DOM, no state
// ---------------------------------------------------------------------------

function matchesQuery(row, query) {
  if (!query) return true;
  return (row.title ?? "").toLowerCase().includes(query);
}

// Rows matching the bucket filter (bucket id, or "all" for none) AND the
// case-insensitive title substring. Sort order is fixed: severity first
// (needs-you/stalled top), most recent activity first as tiebreak; rows with
// no valid timestamp sort last within their severity.
function filterSortRows(rows, { bucket = "all", query = "" } = {}) {
  const q = query.trim().toLowerCase();
  const matched = rows.filter(
    (row) => (bucket === "all" || row.bucket === bucket) && matchesQuery(row, q),
  );
  return matched.sort((a, b) => {
    const sev = (ROW_SEVERITY[a.bucket] ?? 5) - (ROW_SEVERITY[b.bucket] ?? 5);
    if (sev !== 0) return sev;
    const ta = Date.parse(a.updatedAt ?? "");
    const tb = Date.parse(b.updatedAt ?? "");
    const aValid = !Number.isNaN(ta);
    const bValid = !Number.isNaN(tb);
    if (aValid && bValid) return tb - ta;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return 0;
  });
}

// Projects whose rows contain at least one match (or that match the search
// by name), then sorted by the selected rule. The "unassigned" pseudo-project
// (fallback mode) sorts last in every rule.
function filterSortProjects(projects, { bucket = "all", query = "", sort = DEFAULT_CARD_SORT } = {}) {
  const q = query.trim().toLowerCase();
  const filterActive = bucket !== "all" || q !== "";
  const decorated = projects
    .map((project) => {
      const rows = [];
      if (project.coordinator) rows.push(project.coordinator);
      rows.push(...project.members);
      const nameMatch = q !== "" && ((project.name ?? "").toLowerCase().includes(q)
        || rows.some((r) => (r.title ?? "").toLowerCase().includes(q)));
      const matchedRows = filterSortRows(rows, { bucket, query });
      return { project, rows, matchedRows, nameMatch };
    })
    .filter(({ matchedRows, nameMatch, project }) => {
      // Error projects are structural, not filter results: they always
      // stay visible. Row-less projects only survive when no filter is
      // active (with a filter, "no matches" is the honest answer).
      if (project.error) return true;
      const rowCount = (project.coordinator ? 1 : 0) + project.members.length;
      if (rowCount === 0) return !filterActive;
      return matchedRows.length > 0 || nameMatch;
    });

  const isUnassigned = (p) => p.project.id === "unassigned";
  const byName = (a, b) => (a.project.name ?? "").localeCompare(b.project.name ?? "");
  const byLastActive = (a, b) => {
    const ta = Date.parse(lastActivityIso(a.rows) ?? "");
    const tb = Date.parse(lastActivityIso(b.rows) ?? "");
    const aValid = !Number.isNaN(ta);
    const bValid = !Number.isNaN(tb);
    if (aValid && bValid) return tb - ta;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return byName(a, b);
  };
  const countBucket = (a, b, bucketId) => {
    const ca = a.rows.filter((r) => r.bucket === bucketId).length;
    const cb = b.rows.filter((r) => r.bucket === bucketId).length;
    if (cb !== ca) return cb - ca; // more first
    return byLastActive(a, b);
  };

  decorated.sort((a, b) => {
    if (isUnassigned(a) !== isUnassigned(b)) return isUnassigned(a) ? 1 : -1;
    switch (sort) {
      case "stalled_first":
        return countBucket(a, b, "stalled");
      case "last_active":
        return byLastActive(a, b);
      case "name":
        return byName(a, b);
      case "needs_first":
      default:
        return countBucket(a, b, "needs_you");
    }
  });
  return decorated.map(({ project, matchedRows }) => ({ ...project, matchedRows }));
}

// ---------------------------------------------------------------------------
// fetchData — mode detection + paging + assembly (async), architecture §6
// ---------------------------------------------------------------------------

async function requestJson(host, path) {
  // Root-relative paths only; the host resolves origin and auth.
  return host.agentServer.request({ method: "GET", path });
}

// Resume/restart (#35): the only write path the app may ever take, and only
// behind the explicit per-project toggle. Evidence: agent-server 1.66.0
// conversation_router POST /conversations/{id}/run →
// StartConversationRequest; a stopped conversation restarts with an empty
// body (agent_settings defaults), an errored one is refused — the UI offers
// the button only for stopped rows.
const RESUME_DEBOUNCE_MS = 1500; // per-conversation, one in-flight at a time
const RESUME_MAX_PER_TICK = 5; // guardrail: bounded fan-out per auto-recover tick

async function requestResume(host, conversationId) {
  return host.agentServer.request({
    method: "POST",
    path: `/api/conversations/${encodeURIComponent(conversationId)}/run`,
    body: {},
  });
}

// ---------------------------------------------------------------------------
// Multi-stage workflows (#36) — stage CRUD, transitions, kickoff
// ---------------------------------------------------------------------------

// Storage: one JSON object per project per backend, key
// `${STORAGE_PREFIX}${backendId}::workflow::<projectId>`, shape
// { stages: [{id, title, prompt}], current: number, autoKickoff: boolean }.
// The auto-kickoff toggle is persisted inside the same object so a project's
// whole workflow state lives under one key.

// Kickoff creation endpoint (evidence: agent-server 1.66.0, installed at
// /usr/local/lib/python3.13/site-packages/openhands/agent_server):
//   conversation_router.py line 336: @conversation_router.post("") on the
//   APIRouter(prefix="/conversations") → POST /api/conversations, body
//   StartConversationRequest (openhands/sdk/conversation/request.py:438),
//   201 on create. `workspace` (LocalWorkspace {kind, working_dir}) is
//   REQUIRED; `initial_message` is a SendMessageRequest
//   {role:"user", content:[{type:"text",text}], run:true} which auto-runs.
//   An agent source is REQUIRED too (launch.py:164 "The start request has no
//   agent source" → 422): the app sends `agent_profile_id` resolved from
//   GET /api/agent-profiles → active_agent_profile_id (agent_profiles_router
//   guarantees some profile is always active, seeding "default" from the
//   server's own settings — the same resolution the UI's New conversation
//   uses). The profile carries the server-side LLM key, so no secret ever
//   passes through this app.
// CAVEAT (project_service.py:616/785, conversation_router.py:176): a project
// member conversation can ONLY be started by the project's coordinator
// server-side — a client POST with a `project` tag naming a live project is
// refused with 422 ("_refuse_project_member"). There is no client-reachable
// endpoint to add a member. Kickoff conversations are therefore created
// WITHOUT the project tag: they land in Unassigned, not on the project card.
// The kickoff prompt tells the new agent which project/stage it continues.

const KICKOFF_MAX_PER_TICK = 2; // guardrail: bounded fan-out per refresh sweep
const KICKOFF_DEBOUNCE_MS = 5000; // per-project back-off after a failed kickoff

function isStage(value) {
  return (
    isPlainObject(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.title === "string" &&
    typeof value.prompt === "string"
  );
}

/** Parse a persisted workflow blob tolerantly; null when unusable. */
function parseWorkflow(raw) {
  if (typeof raw !== "string" || !raw) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.stages)) return null;
  const stages = parsed.stages.filter(isStage);
  if (stages.length !== parsed.stages.length) return null; // reject partial junk
  const current =
    Number.isInteger(parsed.current) && parsed.current >= 0 && parsed.current < stages.length
      ? parsed.current
      : 0;
  return {
    stages,
    current,
    autoKickoff: parsed.autoKickoff === true,
    currentConversationId:
      typeof parsed.currentConversationId === "string" ? parsed.currentConversationId : null,
  };
}

function serializeWorkflow(workflow) {
  return JSON.stringify({
    stages: workflow.stages,
    current: workflow.current,
    autoKickoff: workflow.autoKickoff,
    currentConversationId: workflow.currentConversationId ?? null,
  });
}

function newStageId() {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// #39 — the default workflow template: the standard OpenHands delivery
// pipeline, grouped into 8 stages. A constant in the bundle; never persisted
// on its own. The editor pre-populates a draft from it for projects without
// a saved workflow, and "Reset to default" re-populates an existing editor
// with it (unsaved until the user confirms). Stage ids are stable so a
// template draft survives render() rebuilds; they are replaced with fresh
// ids only when the user's version is saved over an existing definition.
const DEFAULT_WORKFLOW_STAGES = [
  {
    title: "Research",
    prompt:
      "Analyse the project goal, the existing codebase, and the environment. Write findings, risks, and open questions with cited evidence and file paths to .agents/research.md. Do not change production code.",
  },
  {
    title: "Architect & review",
    prompt:
      "Design the target architecture for the researched problem space; justify choices, risks, and alternatives in .agents/architecture.md. Then challenge the proposal (and the research) for correctness and completeness in .agents/review.md. Read-only on production code.",
  },
  {
    title: "Product plan",
    prompt:
      "Turn the reviewed design into a delivery plan: deliverable requirements, acceptance criteria, and an exhaustive coding work list in .agents/requirements.md. Materialise the backlog on the issue tracker before any code is written.",
  },
  {
    title: "Design",
    prompt:
      "Produce a concrete design brief from the delivery plan and keep the repo's standing visual standard (DESIGN.md) current: layout, states, tokens, accessibility. Write .agents/design.md. Read-only on production code.",
  },
  {
    title: "Implement",
    prompt:
      "Implement every work-list item from .agents/requirements.md. Single self-contained code, no new dependencies unless the plan says so, tests alongside the code. Record what was built and how it was validated in .agents/implementation.md.",
  },
  {
    title: "Verify",
    prompt:
      "Run the verification pass: comprehensive test review (.agents/qa.md), security review of the change surface (.agents/security.md), and a visual review of the actual UI (.agents/visual-review.md). Classify every finding Blocking or risk-accepted; fix Blockings before shipping.",
  },
  {
    title: "Ship",
    prompt:
      "Finalise the release: ops plan and rollback notes (.agents/ops.md), the full documentation pack under docs/, version bump, changelog, and the release tag. Verify the shipped artefacts install and run cleanly.",
  },
  {
    title: "Report",
    prompt:
      "Write the terminal status report: what shipped, test counts, validation results, known limitations, and next steps. Record durable lessons in the project memory bank so the next run starts smarter.",
  },
];

/**
 * A fresh draft seeded from the default template. Returns a NEW object each
 * call (stable ids per position, but never shared mutable state), shaped
 * exactly like a stored workflow so the editor and sweep treat it alike.
 */
function defaultWorkflowDraft() {
  return {
    stages: DEFAULT_WORKFLOW_STAGES.map((stage, index) => ({
      id: `tpl${index}`,
      title: stage.title,
      prompt: stage.prompt,
    })),
    current: 0,
    autoKickoff: false,
    currentConversationId: null,
  };
}

/**
 * The stage that is "done" for auto-advance: finished AND resolved (the
 * classifier's Resolved bucket). Pure so tests can drive it directly.
 */
function stageComplete(row) {
  return !!row && row.bucket === "resolved";
}

/**
 * Kickoff body for a stage. Root-relative, minimal viable StartConversation-
 * Request: required workspace + agent profile + an initial message that
 * auto-runs. No project tag — see the caveat above; the stage context rides
 * in the prompt text.
 */
function buildKickoffBody({ projectName, stage, agentProfileId }) {
  const text = [
    `You are continuing the multi-stage workflow for project "${projectName}", stage: ${stage.title}.`,
    "",
    stage.prompt,
  ].join("\n");
  const body = {
    workspace: { kind: "LocalWorkspace", working_dir: "workspace/conversations" },
    initial_message: {
      role: "user",
      content: [{ type: "text", text }],
      run: true,
    },
  };
  if (agentProfileId) body.agent_profile_id = agentProfileId;
  return body;
}

async function requestKickoff(host, body) {
  return host.agentServer.request({ method: "POST", path: "/api/conversations", body });
}

/**
 * Resolve the server's active Agent Profile id (GET /api/agent-profiles).
 * Cached per controller mount; null when the endpoint is unavailable (the
 * kickoff then goes out without a profile and the server refuses it with a
 * visible 422 — an honest failure, not a silent one).
 */
async function resolveAgentProfileId(host) {
  const body = await requestJson(host, "/api/agent-profiles");
  const id = isPlainObject(body) && typeof body.active_agent_profile_id === "string"
    ? body.active_agent_profile_id
    : null;
  return id;
}

async function fetchProjectsMode(host, projectsRaw) {
  const projects = (pickArray(projectsRaw, ["projects", "items"]) ?? [])
    .map(normalizeProject)
    .filter(Boolean);

  const results = await Promise.allSettled(
    projects.map((project) =>
      requestJson(host, `/api/projects/${encodeURIComponent(project.id)}/conversations`),
    ),
  );

  return projects.map((project, index) => {
    const result = results[index];
    if (result.status === "rejected") {
      const reason = result.reason;
      return {
        ...project,
        coordinator: null,
        members: [],
        error: reason instanceof Error ? reason.message : "request failed",
      };
    }
    const body = result.value;
    const coordinatorRaw = isPlainObject(body) && isPlainObject(body.coordinator) ? body.coordinator : null;
    const memberRaw = pickArray(body, ["conversations", "items"]) ?? [];

    // RA7: the row set is [coordinator flagged] + conversations[], each
    // conversation counted exactly once — the coordinator is skipped when its
    // id already appears in conversations[].
    const memberIds = new Set();
    const members = [];
    for (const raw of memberRaw) {
      const row = normalizeProjectConversation(raw);
      if (!row || memberIds.has(row.id)) continue;
      memberIds.add(row.id);
      members.push(row);
    }
    let coordinator = null;
    if (coordinatorRaw) {
      const row = normalizeProjectConversation(coordinatorRaw, { isCoordinator: true });
      if (row && !memberIds.has(row.id)) coordinator = row;
    }
    return { ...project, coordinator, members, repo: projectRepo([coordinator, ...members].filter(Boolean)), error: null };
  });
}

async function fetchFallbackMode(host) {
  const seen = new Set();
  const rows = [];
  let truncated = false;
  let brokenCount = 0;
  let cursor = null;
  let pagesFetched = 0;

  while (pagesFetched < FALLBACK_MAX_PAGES) {
    const params = new URLSearchParams({
      limit: String(FALLBACK_PAGE_LIMIT),
      sort_order: "UPDATED_AT_DESC",
    });
    if (cursor) params.set("page_id", cursor);
    const body = await requestJson(host, `/api/conversations/search?${params.toString()}`);
    pagesFetched += 1;

    const items = pickArray(body, ["items", "conversations"]) ?? [];
    for (const raw of items) {
      const row = normalizeSearchItem(raw);
      if (!row) continue;
      if (seen.has(row.id)) continue; // B2: inclusive cursor dedupe by id
      seen.add(row.id);
      rows.push(row);
    }
    if (Array.isArray(body?.broken_items)) brokenCount += body.broken_items.length;

    const next = str(body?.next_page_id);
    if (!next) break;
    if (
      pagesFetched >= FALLBACK_MAX_PAGES ||
      seen.size >= FALLBACK_MAX_UNIQUE ||
      seen.size + items.length > FALLBACK_MAX_UNIQUE
    ) {
      truncated = true;
      break;
    }
    cursor = next;
  }

  // Group client-side by tags.project; no-tag → Unassigned pseudo-project.
  const byProject = new Map();
  const unassigned = [];
  for (const row of rows) {
    if (row.projectId) {
      if (!byProject.has(row.projectId)) {
        byProject.set(row.projectId, {
          id: row.projectId,
          name: row.projectId,
          description: "",
          coordinatorConversationId: null,
          coordinator: null,
          members: [],
          error: null,
          isFallbackCard: true,
        });
      }
      byProject.get(row.projectId).members.push(row);
    } else {
      unassigned.push(row);
    }
  }

  return {
    projects: [...byProject.values()],
    unassigned,
    truncated,
    uniqueCount: seen.size,
    brokenCount,
  };
}

async function fetchData(host) {
  let projectsRaw;
  try {
    projectsRaw = await requestJson(host, "/api/projects");
  } catch (error) {
    if (error && error.status === 404) {
      // The projects router raises 404 when the experimental flag is off
      // (research §3.5) — canonical fallback signal. A 404 from a different
      // resource is not a mode signal and is rethrown.
      const detail = error.body && typeof error.body.detail === "string" ? error.body.detail.toLowerCase() : "";
      if (detail && !detail.includes("project")) {
        throw Object.assign(new Error(`projects API unavailable: ${error.body.detail}`), { kind: "http" });
      }
      const fallback = await fetchFallbackMode(host);
      return { mode: "fallback", ...fallback };
    }
    throw error;
  }
  const projects = await fetchProjectsMode(host, projectsRaw);
  return { mode: "projects", projects, unassigned: [], truncated: false, uniqueCount: 0, brokenCount: 0 };
}

// ---------------------------------------------------------------------------
// createController — state + poll loop + render + dispose (§7–§9)
// ---------------------------------------------------------------------------

const BUCKET_COLOR_VAR = {
  needs_you: "--as-bucket-needs",
  stalled: "--as-bucket-stalled",
  working: "--as-bucket-working",
  idle: "--as-bucket-idle",
  resolved: "--as-bucket-resolved",
  other: "--as-bucket-other",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function formatClock(date) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatRelative(iso, now = Date.now()) {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// Project last-activity (#32): the most recent updated_at across the
// project's rows (coordinator + members). Junk/missing timestamps are
// ignored; null when nothing parseable exists.
function lastActivityIso(rows) {
  let latest = null;
  let latestTime = -Infinity;
  for (const row of rows) {
    const iso = row && typeof row.updatedAt === "string" ? row.updatedAt : null;
    if (!iso) continue;
    const time = Date.parse(iso);
    if (Number.isNaN(time) || time <= latestTime) continue;
    latestTime = time;
    latest = iso;
  }
  return latest;
}

// Auto-recover intervention log (#37): bounded recent-history of the
// conversations the app's automatic sweep restarted. Persisted per backend
// under `${backendId}::interventions` (last INTERVENTION_LOG_MAX entries,
// newest first). Restore is whitelist-validated: junk entries are dropped.
const INTERVENTION_LOG_MAX = 50;
const INTERVENTION_TTL_MS = 24 * 60 * 60 * 1000; // entries age out after 24h

function isIntervention(entry) {
  return (
    isPlainObject(entry) &&
    typeof entry.conversationId === "string" &&
    entry.conversationId.length > 0 &&
    typeof entry.title === "string" &&
    typeof entry.project === "string" &&
    typeof entry.at === "string" &&
    !Number.isNaN(Date.parse(entry.at))
  );
}

function parseInterventions(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of raw) {
    if (!isIntervention(entry)) continue;
    if (seen.has(entry.conversationId)) continue;
    seen.add(entry.conversationId);
    out.push({
      conversationId: entry.conversationId,
      title: entry.title,
      project: entry.project,
      at: entry.at,
    });
    if (out.length >= INTERVENTION_LOG_MAX) break;
  }
  return out;
}

function appendIntervention(log, entry, max = INTERVENTION_LOG_MAX) {
  const next = [entry, ...log.filter((e) => e.conversationId !== entry.conversationId)];
  return next.slice(0, max);
}

function freshInterventions(log, now = Date.now()) {
  return log.filter((entry) => {
    const time = Date.parse(entry.at);
    return !Number.isNaN(time) && now - time <= INTERVENTION_TTL_MS;
  });
}

function pollLabel(ms) {
  const choice = POLL_CHOICES.find((c) => c.value === String(ms));
  return choice ? choice.label : `${Math.round(ms / 1000)}s`;
}

function countRows(rows) {
  const counts = Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]));
  for (const row of rows) counts[row.bucket] = (counts[row.bucket] ?? 0) + 1;
  return counts;
}

// ---------------------------------------------------------------------------
// PR-waiting heuristic (#38) — additive flag, NOT a new attention bucket.
// A project is flagged "Waiting for PR" when one of its conversations posted
// a GitHub PR link in its recent events AND that conversation is no longer
// running (idle/finished — the agent posted the PR and stopped on it).
// Simple by design (user-approved): false positives/negatives are accepted
// and documented. Events come from GET /api/conversations/{id}/events/search
// (agent-server 1.66.0 event_router: {items: [...], next_page_id}); entries
// are scanned tolerantly (any string field, incl. nested, is regexed).
// ---------------------------------------------------------------------------

const PR_URL_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;
const PR_SCAN_LIMIT = 50; // events fetched per conversation per scan
const PR_SCAN_MAX_PER_TICK = 10; // guardrail: bounded fan-out per refresh tick
const PR_SCAN_INTERVAL_MS = 60_000; // re-check a cached conversation at most this often

function extractPrLinks(text) {
  if (typeof text !== "string") return [];
  const links = [];
  const re = new RegExp(PR_URL_RE.source, "g");
  let match;
  let guard = 0;
  while ((match = re.exec(text)) !== null && links.length < 3) {
    const link = match[0];
    if (!links.includes(link)) links.push(link);
    if (++guard > text.length) break; // pathological-input guard
  }
  return links;
}

function scanEventsForPr(body) {
  // Tolerant of shape variation: {items: [...]} (real shape), {events: [...]},
  // or a bare array. Entries are scanned recursively — PR links ride in
  // nested fields (action.message, observation, tool-call args, …) whose
  // exact shape varies across agent-server versions.
  const list = Array.isArray(body)
    ? body
    : isPlainObject(body)
      ? (Array.isArray(body.items) ? body.items : Array.isArray(body.events) ? body.events : [])
      : [];
  const links = [];
  const seen = new Set();
  function walk(value, depth) {
    if (links.length >= 3 || depth > 6) return;
    if (typeof value === "string") {
      for (const link of extractPrLinks(value)) {
        if (!seen.has(link)) {
          seen.add(link);
          links.push(link);
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (isPlainObject(value)) {
      for (const nested of Object.values(value)) walk(nested, depth + 1);
    }
  }
  for (const entry of list) walk(entry, 0);
  return links;
}

function prScanCandidates(rows) {
  // Only conversations that have stopped working: idle or finished. Running
  // conversations are still mid-task, so their PR links are not "waiting".
  return rows.filter((row) => {
    const status = row.executionStatus;
    return status === "idle" || status === "finished";
  });
}

function allRowsOf(snapshot) {
  const rows = [...snapshot.unassigned];
  for (const project of snapshot.projects) {
    if (project.coordinator) rows.push(project.coordinator);
    rows.push(...project.members);
  }
  return rows;
}

function createController(host, root, storage) {
  const backendId = host.backend && str(host.backend.id) ? host.backend.id : "unknown";
  const pollKey = `${STORAGE_PREFIX}${backendId}::poll`;
  const expandedKey = `${STORAGE_PREFIX}${backendId}::expanded`;
  const filterKey = `${STORAGE_PREFIX}${backendId}::filter`;
  const searchKey = `${STORAGE_PREFIX}${backendId}::search`;
  const sortKey = `${STORAGE_PREFIX}${backendId}::sort`;
  const autoRecoverKey = `${STORAGE_PREFIX}${backendId}::auto_recover`;
  const interventionsKey = `${STORAGE_PREFIX}${backendId}::interventions`;

  // Per-mount ownership (§9): generation counter, disposer chain, no module state.
  let generation = 0;
  let disposed = false;
  let timer = null;
  let inFlight = false;

  let snapshot = null; // last good snapshot
  let lastUpdated = null; // Date of last success
  let pageError = null; // { kind, message } when no snapshot exists
  let staleError = null; // { message } when a snapshot exists but a refresh failed
  let loading = true;

  let pollMs = readPoll();
  const expanded = readExpanded();

  // Auto-recover (#35): opt-in, default off. Only stopped conversations are
  // restarted, at most RESUME_MAX_PER_TICK per tick, per-conversation
  // debounce; failures are silent and retried next tick.
  let autoRecover = readAutoRecover();
  const resumeInFlight = new Set(); // conversation ids with a pending POST
  const resumeCooldown = new Map(); // conversation id → epoch ms until retry allowed

  // Auto-recover intervention log (#37): bounded recent-history of the
  // conversations the automatic sweep restarted. Restored from storage
  // (whitelist-validated), aged out after INTERVENTION_TTL_MS, persisted on
  // every successful automatic restart. Manual Resume presses are NOT logged.
  let interventions = readInterventions();
  let interventionsExpanded = false;

  // Multi-stage workflows (#36): per-project definitions + stage tracking,
  // persisted under `${backendId}::workflow::<projectId>`. Kickoff guardrails
  // mirror the auto-recover machinery: one in-flight POST per project, a
  // per-project failure back-off, and a hard cap per refresh sweep.
  const workflowPrefix = `${STORAGE_PREFIX}${backendId}::workflow::`;
  const workflows = new Map(); // projectId → { stages, current, autoKickoff }
  const kickoffInFlight = new Set(); // projectIds with a pending POST
  const kickoffCooldown = new Map(); // projectId → epoch ms until retry allowed
  const kickoffErrors = new Map(); // projectId → last error message (visible in UI)
  const wfEditorOpen = new Set(); // projectIds with the editor expanded
  const wfTemplateDismissed = new Set(); // projectIds that chose "Start from scratch"
  const wfSavedThisMount = new Set(); // projectIds whose draft was persisted in this mount
  let kickoffTick = 0; // guardrail counter, reset each refresh sweep
  let agentProfileId; // cached active Agent Profile id (undefined = not yet tried)

  function workflowKey(projectId) {
    return `${workflowPrefix}${projectId}`;
  }

  function readWorkflow(projectId) {
    if (workflows.has(projectId)) return workflows.get(projectId);
    let parsed = null;
    try {
      parsed = parseWorkflow(storage.getItem(workflowKey(projectId)));
    } catch {
      parsed = null; // storage unavailable
    }
    if (parsed) {
      // `currentConversationId` may be absent on blobs written before the
      // field existed; normalize to null.
      if (typeof parsed.currentConversationId !== "string") {
        parsed.currentConversationId = null;
      }
      workflows.set(projectId, parsed);
      // A blob found in storage at first read is a saved workflow (vs a
      // draft built in this mount) — the editor uses this to decide whether
      // to show the setup (Done) or edit (Reset/Delete) action set.
      wfSavedThisMount.add(projectId);
    }
    return parsed;
  }

  function persistWorkflow(projectId, draft) {
    const workflow = draft ?? workflows.get(projectId);
    if (!workflow) return;
    // Cache the draft while its editor is open so the next render reads the
    // mutated definition back instead of re-seeding an empty one.
    // Keep the cache in step with what was written so the next render
    // reads the mutated definition back (the editor mutates a draft that
    // may not be cached yet).
    workflows.set(projectId, workflow);
    try {
      storage.setItem(workflowKey(projectId), serializeWorkflow(workflow));
    } catch {
      // persistence is best-effort
    }
  }

  function deleteWorkflow(projectId) {
    workflows.delete(projectId);
    // RA-Q31: discarding a draft also clears the template dismissal, so a
    // reopened editor re-offers the template instead of staying blank.
    wfTemplateDismissed.delete(projectId);
    try {
      storage.removeItem(workflowKey(projectId));
    } catch {
      // best-effort
    }
  }

  // Filter/sort state (#34), namespaced per backend like the poll choice.
  let filterBucket = "all";
  let filterQuery = "";
  let cardSort = DEFAULT_CARD_SORT;
  try {
    const rawFilter = storage.getItem(filterKey);
    if (FILTER_VALUES.includes(rawFilter)) filterBucket = rawFilter;
    const rawSearch = storage.getItem(searchKey);
    if (typeof rawSearch === "string") filterQuery = rawSearch;
    const rawSort = storage.getItem(sortKey);
    if (CARD_SORT_CHOICES.some((c) => c.value === rawSort)) cardSort = rawSort;
  } catch {
    // storage unavailable — defaults
  }

  function readPoll() {
    try {
      const value = storage.getItem(pollKey);
      if (value !== null && POLL_CHOICES.some((c) => c.value === value)) return Number(value);
    } catch {
      // storage unavailable (private mode etc.) — fall through to default
    }
    return DEFAULT_POLL_MS;
  }

  function readAutoRecover() {
    try {
      return storage.getItem(autoRecoverKey) === "1"; // default off; only "1" enables
    } catch {
      return false;
    }
  }

  function persistAutoRecover() {
    try {
      storage.setItem(autoRecoverKey, autoRecover ? "1" : "0");
    } catch {
      // persistence is best-effort
    }
  }

  function readInterventions() {
    try {
      const value = storage.getItem(interventionsKey);
      if (value === null) return [];
      const parsed = JSON.parse(value);
      // Whitelist-validated restore: junk entries and duplicates dropped,
      // aged-out entries removed, bounded to INTERVENTION_LOG_MAX.
      const entries = parseInterventions(Array.isArray(parsed) ? parsed : null);
      return freshInterventions(entries);
    } catch {
      return [];
    }
  }

  function persistInterventions() {
    try {
      storage.setItem(interventionsKey, JSON.stringify(interventions));
    } catch {
      // persistence is best-effort
    }
  }

  function logIntervention(row, projectName) {
    const entry = {
      conversationId: row.id,
      title: row.title,
      project: projectName || "Unassigned",
      at: new Date().toISOString(),
    };
    interventions = appendIntervention(interventions, entry);
    persistInterventions();
  }

  function readExpanded() {
    try {
      const value = storage.getItem(expandedKey);
      if (value !== null) {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return new Set(parsed.filter((id) => typeof id === "string"));
      }
    } catch {
      // ignore malformed persisted state
    }
    return new Set(); // default: cards collapsed
  }

  function persistExpanded() {
    try {
      storage.setItem(expandedKey, JSON.stringify([...expanded]));
    } catch {
      // persistence is best-effort
    }
  }

  function isStale() {
    return staleError !== null && snapshot !== null;
  }

  // Resume/restart (#35) — the app's only write path. Guarded: stopped rows
  // only, one in-flight POST per conversation, per-conversation cooldown on
  // failure, and (auto path) a hard cap per tick. Silent failure: the row
  // simply stays stopped and the next tick/refresh retries.
  async function resumeConversation(row, { auto = false, projectName = "" } = {}) {
    if (disposed) return;
    if (!row || row.executionStatus !== "stopped") return;
    if (resumeInFlight.has(row.id)) return;
    const cooldownUntil = resumeCooldown.get(row.id) ?? 0;
    if (Date.now() < cooldownUntil) return;
    if (auto) {
      if (!autoRecover) return;
      if (resumeInFlight.size >= RESUME_MAX_PER_TICK) return;
    }
    const gen = generation;
    resumeInFlight.add(row.id);
    render(); // reflect the pending state on the button
    try {
      await requestResume(host, row.id);
      // Intervention log (#37): only automatic restarts are recorded — a
      // manual Resume is the user's own action, not an app intervention.
      if (auto && !disposed && gen === generation) {
        logIntervention(row, projectName);
        render();
      }
    } catch {
      // silent: back off this conversation for one debounce window
      if (!disposed && gen === generation) {
        resumeCooldown.set(row.id, Date.now() + RESUME_DEBOUNCE_MS);
      }
    } finally {
      resumeInFlight.delete(row.id);
      if (!disposed && gen === generation) render();
    }
  }

  // Auto-recover sweep (#35): called after every successful refresh while the
  // toggle is on. Collects stopped rows (members + unassigned) and restarts
  // up to RESUME_MAX_PER_TICK of them. Coordinators are excluded by role
  // (RA-S12): the automatic sweep never restarts them; the manual Resume
  // button can still resume a stopped coordinator.
  // PR-waiting scan (#38): in-memory cache keyed by conversationId.
  // Entry: { checkedAt, updatedAt, links } — links [] means "scanned, none".
  const prCache = new Map();
  let prScanInFlight = new Set();
  let prWaiting = new Map(); // projectId -> [{conversationId, title, link}]

  function prScanDue(row) {
    const cached = prCache.get(row.id);
    if (!cached) return true;
    if (cached.updatedAt !== (row.updatedAt ?? null)) return true; // conversation moved
    return Date.now() - cached.checkedAt >= PR_SCAN_INTERVAL_MS;
  }

  async function prScanConversation(row) {
    prScanInFlight.add(row.id);
    let links = null;
    try {
      const body = await requestJson(
        host,
        `/api/conversations/${encodeURIComponent(row.id)}/events/search?limit=${PR_SCAN_LIMIT}`,
      );
      links = scanEventsForPr(body);
    } catch {
      // Degrade silently: endpoint missing/404/network — no flag, no error UI.
      links = null;
    }
    if (disposed) return;
    if (links !== null) {
      prCache.set(row.id, { checkedAt: Date.now(), updatedAt: row.updatedAt ?? null, links });
    }
    prScanInFlight.delete(row.id);
    recomputePrWaiting();
    render(); // flag appears when data arrives; never blocks the main render
  }

  function recomputePrWaiting() {
    if (!snapshot || snapshot.mode !== "projects") return;
    const waiting = new Map();
    for (const project of snapshot.projects) {
      const rows = [];
      if (project.coordinator) rows.push(project.coordinator);
      rows.push(...project.members);
      const found = [];
      for (const row of rows) {
        if (!prScanCandidates([row]).length) continue; // running/stopped/etc.
        const cached = prCache.get(row.id);
        if (cached && cached.links.length > 0) {
          found.push({ conversationId: row.id, title: row.title, link: cached.links[0] });
        }
      }
      if (found.length > 0) waiting.set(project.id, found);
    }
    prWaiting = waiting;
  }

  function prScanSweep() {
    if (disposed || !snapshot || snapshot.mode !== "projects") return;
    let budget = PR_SCAN_MAX_PER_TICK;
    for (const project of snapshot.projects) {
      const rows = [];
      if (project.coordinator) rows.push(project.coordinator);
      rows.push(...project.members);
      for (const row of rows) {
        if (!prScanCandidates([row]).length) continue; // running/stopped/etc.
        const cached = prCache.get(row.id);
        if (cached && cached.links.length > 0) continue; // already flagged
        if (cached && !prScanDue(row)) continue; // cached miss, still fresh
        if (prScanInFlight.has(row.id)) continue;
        if (budget > 0) {
          budget -= 1;
          prScanConversation(row); // async; flag appears on arrival
        }
      }
    }
    recomputePrWaiting();
  }

  function autoRecoverSweep() {
    if (!autoRecover || disposed || !snapshot) return;
    // In projects mode rows carry no projectId, so resolve the project name
    // by scanning each project's row set; unassigned rows log as "Unassigned".
    const nameByRowId = new Map();
    for (const project of snapshot.projects) {
      const name = project.name ?? project.id;
      if (project.coordinator) nameByRowId.set(project.coordinator.id, name);
      for (const member of project.members) nameByRowId.set(member.id, name);
    }
    const rows = allRowsOf(snapshot);
    let started = 0;
    for (const row of rows) {
      if (started >= RESUME_MAX_PER_TICK) break;
      if (row.isCoordinator) continue; // RA-S12: auto-recover skips coordinators
      if (row.executionStatus !== "stopped") continue;
      if (resumeInFlight.has(row.id)) continue;
      if (Date.now() < (resumeCooldown.get(row.id) ?? 0)) continue;
      started += 1;
      resumeConversation(row, { auto: true, projectName: nameByRowId.get(row.id) ?? "" });
    }
  }

  // Intervention log (#37): the freshest entries (aged out after
  // INTERVENTION_TTL_MS), newest first.
  function activeInterventions() {
    const fresh = freshInterventions(interventions);
    if (fresh.length !== interventions.length) {
      interventions = fresh;
      persistInterventions();
    }
    return interventions;
  }

  function interventionFor(conversationId) {
    return activeInterventions().find((entry) => entry.conversationId === conversationId) ?? null;
  }

  function interventionCountFor(projectId) {
    const entries = activeInterventions();
    const name = projectId === "unassigned" ? "Unassigned" : projectId;
    let count = 0;
    for (const entry of entries) {
      if (entry.project === name) count += 1;
    }
    return count;
  }

  // Multi-stage workflows (#36) — controller-side operations.

  /**
   * The conversation assigned to the project's current stage. Searched
   * across the WHOLE board (not just the project's rows): kickoff-created
   * conversations carry no project tag (server caveat) and land in
   * Unassigned, yet they still represent the stage. Null until assigned or
   * when the assigned conversation disappeared from the board.
   */
  function stageConversation(projectId) {
    const workflow = readWorkflow(projectId);
    if (!workflow || workflow.stages.length === 0) return null;
    const convId = workflow.currentConversationId;
    if (!convId) return null;
    if (!snapshot) return null;
    return allRowsOf(snapshot).find((row) => row.id === convId) ?? null;
  }

  /**
   * Advance to the next stage: persist the new index, clear the assigned
   * conversation, and (auto mode) kick off the next stage's conversation.
   * Returns the advanced workflow, or null when there was nothing to advance.
   */
  function advanceStage(projectId, projectName) {
    const workflow = readWorkflow(projectId);
    if (!workflow || workflow.stages.length === 0) return null;
    if (workflow.current >= workflow.stages.length - 1) {
      // Last stage finished: the workflow is complete. Keep the definition
      // (stages stay editable) but mark it done via current = length.
      workflow.current = workflow.stages.length;
      workflow.currentConversationId = null;
      persistWorkflow(projectId);
      render();
      return workflow;
    }
    workflow.current += 1;
    workflow.currentConversationId = null;
    persistWorkflow(projectId);
    if (workflow.autoKickoff) {
      startStageKickoff(projectId, projectName, { auto: true });
    }
    render();
    return workflow;
  }

  /**
   * Create the next stage's conversation via POST /api/conversations.
   * Guardrails: one in-flight POST per project, per-project failure back-off,
   * cap per refresh sweep on the auto path. Exactly-once per transition: the
   * stage index only advances once, and `kickoffInFlight` blocks a second
   * POST for the same stage while one is pending; after success the stage's
   * conversation is recorded as `currentConversationId` so the stage is never
   * re-kicked-off.
   */
  async function startStageKickoff(projectId, projectName, { auto = false } = {}) {
    if (disposed) return;
    const workflow = readWorkflow(projectId);
    if (!workflow || workflow.stages.length === 0) return;
    const stage = workflow.stages[workflow.current];
    if (!stage) return;
    if (auto) {
      if (!workflow.autoKickoff) return;
      if (kickoffTick >= KICKOFF_MAX_PER_TICK) return;
    }
    if (kickoffInFlight.has(projectId)) return;
    if (Date.now() < (kickoffCooldown.get(projectId) ?? 0)) return;
    const gen = generation;
    kickoffInFlight.add(projectId);
    kickoffErrors.delete(projectId);
    if (auto) kickoffTick += 1;
    render(); // reflect the transient "Starting stage…" state
    try {
      if (agentProfileId === undefined) {
        try {
          agentProfileId = await resolveAgentProfileId(host);
        } catch {
          agentProfileId = null; // send without a profile; the server's 422 surfaces
        }
      }
      if (disposed || gen !== generation) return; // late profile response
      const body = buildKickoffBody({ projectName, stage, agentProfileId });
      const info = await requestKickoff(host, body);
      if (disposed || gen !== generation) return; // late response after remount
      const fresh = readWorkflow(projectId);
      if (fresh && fresh.stages[workflow.current] === stage) {
        const createdId = isPlainObject(info) && typeof info.id === "string" ? info.id : null;
        fresh.currentConversationId = createdId;
        persistWorkflow(projectId);
      }
      kickoffErrors.delete(projectId);
    } catch (error) {
      if (!disposed && gen === generation) {
        kickoffCooldown.set(projectId, Date.now() + KICKOFF_DEBOUNCE_MS);
        const detail =
          error && error.body && typeof error.body.detail === "string"
            ? error.body.detail
            : error instanceof Error
              ? error.message
              : "request failed";
        kickoffErrors.set(projectId, detail);
      }
    } finally {
      kickoffInFlight.delete(projectId);
      if (!disposed && gen === generation) render();
    }
  }

  /**
   * Auto-kickoff sweep: called after every successful refresh. For each
   * project with a workflow whose current stage's assigned conversation is
   * Resolved (finished + resolved), advance and — when auto-kickoff is on —
   * start the next stage. Bounded by KICKOFF_MAX_PER_TICK per sweep.
   */
  function workflowSweep() {
    if (disposed || !snapshot) return;
    // Do NOT short-circuit on `workflows.size === 0`: the Map is populated
    // lazily by readWorkflow, and on the first refresh after mount nothing
    // has read the stored definitions yet. readWorkflow(project.id) below
    // loads each project's blob from storage on demand.
    kickoffTick = 0;
    const projects = [...snapshot.projects];
    if (snapshot.unassigned.length > 0) {
      projects.push({
        id: "unassigned",
        name: "Unassigned",
        members: snapshot.unassigned,
        coordinator: null,
      });
    }
    for (const project of projects) {
      const workflow = readWorkflow(project.id);
      if (!workflow || workflow.stages.length === 0) continue;
      if (workflow.current >= workflow.stages.length) continue; // complete
      if (!workflow.autoKickoff) continue; // manual mode: button only
      const conv = stageConversation(project.id);
      if (!conv || !stageComplete(conv)) continue;
      advanceStage(project.id, project.name);
    }
  }

  function buildDom() {
    root.replaceChildren();
    root.classList.add("agent-status-root");

    const header = el("header", "as-header");
    const heading = el("div");
    heading.append(el("h1", "as-title", "Agent status"));
    heading.append(el("p", "as-subtitle", "Read-only board of every conversation, grouped by project."));
    const updatedLine = el("p", "as-updated");
    heading.append(updatedLine);

    const controls = el("div", "as-controls");
    const refreshButton = el("button", "as-refresh", "Refresh now");
    refreshButton.type = "button";
    const pollLabelEl = el("label", "as-poll-label", "Poll");
    const pollSelect = el("select", "as-poll-select");
    pollSelect.setAttribute("aria-label", "Refresh interval");
    for (const choice of POLL_CHOICES) {
      const option = el("option", null, choice.label);
      option.value = choice.value;
      pollSelect.append(option);
    }
    pollSelect.value = String(pollMs);
    pollLabelEl.append(pollSelect);
    // Auto-recover toggle (#35): opt-in, default off, persisted per backend.
    const autoLabel = el("label", "as-poll-label", "Auto-recover");
    const autoCheckbox = el("input", "as-auto-recover");
    autoCheckbox.type = "checkbox";
    autoCheckbox.checked = autoRecover;
    autoCheckbox.setAttribute("aria-label", "Auto-recover stopped conversations");
    autoCheckbox.title =
      "On refresh, automatically restart stopped conversations (max 5 per refresh). Off by default.";
    autoCheckbox.addEventListener("change", () => {
      autoRecover = autoCheckbox.checked;
      persistAutoRecover();
      if (autoRecover) autoRecoverSweep();
      render();
    });
    autoLabel.append(autoCheckbox);
    controls.append(refreshButton, pollLabelEl, autoLabel);
    header.append(heading, controls);

    const staleBanner = el("div", "as-banner as-stale");
    staleBanner.hidden = true;
    const truncationBanner = el("div", "as-banner");
    truncationBanner.hidden = true;
    const flagOffBanner = el("div", "as-banner");
    flagOffBanner.hidden = true;
    flagOffBanner.textContent =
      "Projects API is off — showing tag-based fallback. Enable it under Settings → Experimental features → Projects.";

    const summary = el("div", "as-summary");
    summary.setAttribute("role", "region");
    summary.setAttribute("aria-label", "Global status counts");

    // PR-waiting count (#38): projects whose agents posted a PR and stopped.
    // Additive to the attention buckets — kept OUT of the summary region so
    // the bucket chips stay the only children there; hidden when zero.
    const prChip = el("span", "as-chip as-pr-waiting");
    prChip.hidden = true;
    prChip.title =
      "Projects with a conversation that posted a GitHub PR and is no longer running (heuristic — may miss or over-count)";
    prChip.append(el("span", "as-chip-emoji", "⏳"));
    prChip.append(el("span", null, "PR review"));
    prChip.append(el("span", "as-chip-count", "0"));

    // Intervention line (#37): global count of recent auto-recover restarts
    // plus a compact expandable list. Hidden entirely when the log is empty.
    const interventionLine = el("div", "as-interventions");
    const interventionToggle = el("button", "as-interventions-toggle");
    interventionToggle.type = "button";
    interventionToggle.addEventListener("click", () => {
      interventionsExpanded = !interventionsExpanded;
      render();
    });
    const interventionList = el("ul", "as-interventions-list");
    interventionList.hidden = true;
    interventionLine.append(interventionToggle, interventionList);

    // Filter bar (#34): bucket chips double as filter buttons, plus a
    // status select, a title search, a card-sort select and a clear button.
    const filterBar = el("div", "as-filter-bar");
    filterBar.setAttribute("role", "region");
    filterBar.setAttribute("aria-label", "Filter and sort");

    const statusLabel = el("label", "as-filter-label", "Status");
    const statusSelect = el("select", "as-filter-select");
    statusSelect.setAttribute("aria-label", "Filter by status");
    {
      const allOption = el("option", null, "All statuses");
      allOption.value = "all";
      statusSelect.append(allOption);
      for (const bucket of BUCKETS) {
        if (bucket === "other") continue; // added dynamically when the bucket is non-zero
        const option = el("option", null, BUCKET_META[bucket].label);
        option.value = bucket;
        statusSelect.append(option);
      }
      statusSelect.value = FILTER_VALUES.includes(filterBucket) ? filterBucket : "all";
    }
    statusLabel.append(statusSelect);

    const searchInput = el("input", "as-search-input");
    searchInput.type = "search";
    searchInput.placeholder = "Search titles…";
    searchInput.setAttribute("aria-label", "Search conversation titles");
    searchInput.value = filterQuery;

    const sortLabel = el("label", "as-filter-label", "Sort cards");
    const sortSelect = el("select", "as-filter-select");
    sortSelect.setAttribute("aria-label", "Sort project cards");
    for (const choice of CARD_SORT_CHOICES) {
      const option = el("option", null, choice.label);
      option.value = choice.value;
      sortSelect.append(option);
    }
    sortSelect.value = cardSort;
    sortLabel.append(sortSelect);

    const filterIndicator = el("span", "as-filter-indicator");
    filterIndicator.hidden = true;
    const filterIndicatorText = el("span", "as-filter-indicator-text");
    const clearButton = el("button", "as-filter-clear", "Clear filter");
    clearButton.type = "button";
    clearButton.hidden = true;
    clearButton.addEventListener("click", () => {
      filterBucket = "all";
      filterQuery = "";
      persistFilter();
      persistSearch();
      searchInput.value = "";
      render();
    });
    filterIndicator.append(filterIndicatorText, clearButton);
    filterBar.append(statusLabel, searchInput, sortLabel, filterIndicator);

    const content = el("div", "as-cards");
    const footer = el("footer", "as-footer");

    root.append(header, staleBanner, truncationBanner, flagOffBanner, summary, prChip, interventionLine, filterBar, content, footer);

    refreshButton.addEventListener("click", () => {
      refresh();
    });
    pollSelect.addEventListener("change", () => {
      pollMs = Number(pollSelect.value);
      try {
        storage.setItem(pollKey, String(pollMs));
      } catch {
        // best-effort
      }
      scheduleNext();
      render();
    });
    statusSelect.addEventListener("change", () => {
      const value = statusSelect.value;
      filterBucket = FILTER_VALUES.includes(value) ? value : "all";
      persistFilter();
      render();
    });
    searchInput.addEventListener("input", () => {
      filterQuery = searchInput.value;
      persistSearch();
      render();
    });
    sortSelect.addEventListener("change", () => {
      const value = sortSelect.value;
      cardSort = CARD_SORT_CHOICES.some((c) => c.value === value) ? value : DEFAULT_CARD_SORT;
      persistSort();
      render();
    });

    const dom = {
      header, updatedLine, refreshButton, pollSelect, autoCheckbox, staleBanner,
      truncationBanner, flagOffBanner, summary, prChip, interventionLine, interventionToggle,
      interventionList, filterBar, statusSelect, searchInput,
      sortSelect, filterIndicator, filterIndicatorText, clearButton, content, footer,
    };
    return dom;
  }

  function persistFilter() {
    try {
      storage.setItem(filterKey, filterBucket);
    } catch {
      // best-effort
    }
  }
  function persistSearch() {
    try {
      storage.setItem(searchKey, filterQuery);
    } catch {
      // best-effort
    }
  }
  function persistSort() {
    try {
      storage.setItem(sortKey, cardSort);
    } catch {
      // best-effort
    }
  }

  const dom = buildDom();

  function renderChips(container, rows, { emphasized }) {
    container.replaceChildren();
    const counts = countRows(rows);
    for (const bucket of BUCKET_ORDER) {
      const count = counts[bucket];
      if (bucket === "other" && count === 0) continue; // design §4.2: Other hidden at zero
      const chip = el("button", "as-chip");
      chip.type = "button";
      chip.style.setProperty("--bucket-color", `var(${BUCKET_COLOR_VAR[bucket]})`);
      // design.md §4.1: tint fill only for needs/stalled when count > 0.
      if (count > 0 && (bucket === "needs_you" || bucket === "stalled")) chip.classList.add("as-tinted");
      if (bucket === "needs_you") chip.classList.add("as-needs");
      if (bucket === "stalled") chip.classList.add("as-stalled");
      if (emphasized && (bucket === "needs_you" || bucket === "stalled")) chip.classList.add("as-emphasized");
      if (count === 0) chip.classList.add("as-dim");
      // #34: chips double as bucket-filter buttons (aria-pressed toggle).
      const isActive = filterBucket === bucket;
      chip.setAttribute("aria-pressed", String(isActive));
      chip.setAttribute("aria-label", `Filter by ${BUCKET_META[bucket].label} (${count})`);
      chip.title = isActive ? "Clear this filter" : `Filter by ${BUCKET_META[bucket].label}`;
      chip.addEventListener("click", () => {
        filterBucket = filterBucket === bucket ? "all" : bucket;
        persistFilter();
        render();
      });
      chip.append(el("span", "as-chip-emoji", BUCKET_META[bucket].emoji));
      chip.append(el("span", null, BUCKET_META[bucket].label));
      chip.append(el("span", "as-chip-count", String(count)));
      container.append(chip);
    }
  }

  // Intervention line (#37): "Auto-resumed: N (last: Xm ago)" with a compact
  // expandable list of recent entries. Hidden entirely when the log is empty;
  // entries age out after INTERVENTION_TTL_MS.
  function renderPrChip() {
    const count = prWaiting.size;
    dom.prChip.hidden = count === 0;
    dom.prChip.querySelector(".as-chip-count").textContent = String(count);
    dom.prChip.setAttribute(
      "aria-label",
      count === 0 ? "No projects waiting for PR review" : `${count} project${count === 1 ? "" : "s"} waiting for PR review`,
    );
  }

  function renderInterventions() {
    const entries = activeInterventions();
    if (entries.length === 0) {
      dom.interventionLine.hidden = true;
      dom.interventionToggle.replaceChildren();
      dom.interventionList.replaceChildren();
      dom.interventionList.hidden = true;
      return;
    }
    dom.interventionLine.hidden = false;
    const last = entries[0];
    dom.interventionToggle.textContent =
      `↻ Auto-resumed: ${entries.length} (last: ${formatRelative(last.at)})`;
    dom.interventionToggle.setAttribute(
      "aria-expanded",
      String(interventionsExpanded),
    );
    dom.interventionToggle.setAttribute(
      "aria-label",
      `Auto-recover restarted ${entries.length} conversation${entries.length === 1 ? "" : "s"} recently. ${interventionsExpanded ? "Hide" : "Show"} details.`,
    );
    dom.interventionList.replaceChildren();
    dom.interventionList.hidden = !interventionsExpanded;
    if (interventionsExpanded) {
      for (const entry of entries) {
        const item = el("li", "as-interventions-item");
        item.append(
          el("span", "as-interventions-title", entry.title),
          el("span", "as-interventions-project", entry.project),
          el("span", "as-interventions-time", formatRelative(entry.at)),
        );
        item.title = `Restarted at ${entry.at}`;
        dom.interventionList.append(item);
      }
    }
  }

  function renderSkeleton() {
    const chips = el("div", "as-summary");
    chips.setAttribute("role", "region");
    chips.setAttribute("aria-label", "Global status counts");
    for (let i = 0; i < 6; i += 1) chips.append(el("span", "as-skeleton as-skeleton-chip"));
    const cards = el("div", "as-cards");
    cards.append(el("div", "as-skeleton as-skeleton-card"), el("div", "as-skeleton as-skeleton-card"));
    dom.summary.replaceWith(chips);
    dom.content.replaceWith(cards);
    dom.summary = chips;
    dom.content = cards;
  }

  function renderRow(row, projectId) {
    const rowEl = el("div", "as-row");
    if (row.bucket === "needs_you") rowEl.classList.add("as-tinted-needs");
    if (row.bucket === "stalled") rowEl.classList.add("as-tinted-stalled");

    // Multi-stage workflows (#36): when this project has a workflow and the
    // row is not yet assigned to the current stage, a small "Set as stage"
    // button assigns it (the stage's conversation). Assignment is a local
    // state change only — no server write.
    const wf = projectId ? readWorkflow(projectId) : null;
    if (
      wf &&
      wf.stages.length > 0 &&
      wf.current < wf.stages.length &&
      wf.currentConversationId !== row.id
    ) {
      const assignButton = el("button", "as-wf-mini", "Set as stage");
      assignButton.type = "button";
      assignButton.setAttribute("aria-label", `Assign conversation ${row.title} to stage ${wf.current + 1}`);
      assignButton.title = "Mark this conversation as running the current workflow stage";
      assignButton.addEventListener("click", (event) => {
        event.stopPropagation();
        wf.currentConversationId = row.id;
        persistWorkflow(projectId);
        render();
      });
      rowEl.append(assignButton);
    }

    const link = el("a", "as-row-title", row.title);
    link.href = `/conversations/${encodeURIComponent(row.id)}`;
    link.title = row.title;

    const bucket = el("span", "as-row-bucket");
    bucket.style.setProperty("--bucket-color", `var(${BUCKET_COLOR_VAR[row.bucket]})`);
    bucket.append(el("span", "as-chip-count", BUCKET_META[row.bucket].emoji));
    bucket.append(el("span", null, BUCKET_META[row.bucket].label));

    const status = el("span", "as-row-status", row.executionStatus ?? "unknown");
    const time = el("span", "as-row-time", formatRelative(row.updatedAt));

    rowEl.append(link, bucket, status, time);

    // Intervention badge (#37): shown while a fresh log entry exists for this
    // conversation — the app's auto-recover restarted it. Clears naturally
    // when the entry ages out of the log (24h). Full timestamp on hover.
    const intervention = interventionFor(row.id);
    if (intervention) {
      const badge = el(
        "span",
        "as-row-autoresumed",
        `↻ auto-resumed ${formatRelative(intervention.at)}`,
      );
      badge.title = `Auto-recover restarted this conversation at ${intervention.at}`;
      rowEl.append(badge);
    }

    // PR-posted marker (#38): this conversation posted a PR and is no longer
    // running. Cheap: pure cache lookup, no extra requests.
    for (const [pid, entries] of prWaiting) {
      void pid;
      const hit = entries.find((w) => w.conversationId === row.id);
      if (hit) {
        const marker = el("span", "as-row-pr", "⏳ PR posted");
        marker.title = hit.link;
        rowEl.append(marker);
        break;
      }
    }

    // Resume button (#35): stopped conversations only. The app's sole write
    // path; pending state is reflected via aria-busy + disabled.
    if (row.executionStatus === "stopped") {
      const pending = resumeInFlight.has(row.id);
      const resumeButton = el(
        "button",
        "as-resume",
        pending ? "Resuming…" : "Resume",
      );
      resumeButton.type = "button";
      resumeButton.disabled = pending;
      resumeButton.setAttribute("aria-busy", String(pending));
      resumeButton.setAttribute(
        "aria-label",
        `Resume conversation ${row.title}`,
      );
      resumeButton.title = "Restart this stopped conversation";
      resumeButton.addEventListener("click", (event) => {
        event.stopPropagation();
        resumeConversation(row);
      });
      rowEl.append(resumeButton);
    }

    if (row.bucket === "needs_you" && row.ask) {
      rowEl.append(el("span", "as-row-ask", row.ask));
    }
    return rowEl;
  }

  // #34: `matchedRows` (already filtered+sorted) replaces the raw row list
  // when a filter is active; counts/chips/progress always reflect ALL rows
  // of the project so the summary bar stays a global view.
  function renderCard(project, mode, matchedRows) {
    const card = el("section", "as-card");
    const rows = [];
    if (project.coordinator) rows.push(project.coordinator);
    rows.push(...project.members);
    const counts = countRows(rows);
    const filterActive = filterBucket !== "all" || filterQuery.trim() !== "";
    const shownRows = matchedRows ?? rows;
    // A row-less project is structural, not a filter result.
    const emptyProject = rows.length === 0;

    const toggle = el("button", "as-card-toggle");
    toggle.type = "button";
    // #34: auto-expand cards that carry matches while a filter is active.
    const isExpanded = filterActive && !emptyProject ? shownRows.length > 0 : expanded.has(project.id);
    toggle.setAttribute("aria-expanded", String(isExpanded));

    const nameEl = el("h2", "as-card-name", project.name);
    if (mode === "fallback" || project.id === project.name) nameEl.classList.add("as-mono");
    toggle.append(nameEl);

    if (project.description) toggle.append(el("p", "as-card-desc", project.description));
    if (project.coordinator) toggle.append(el("span", "as-badge", "Coordinator"));

    const lastActive = lastActivityIso(rows);
    const lastActiveEl = el(
      "span",
      "as-card-last-active",
      lastActive ? `Last active: ${formatRelative(lastActive)}` : "No activity",
    );
    if (lastActive) lastActiveEl.title = lastActive;
    toggle.append(lastActiveEl);

    // Intervention count (#37): recent auto-recover restarts for this
    // project's conversations. Hidden when zero. Matched by project NAME:
    // the log stores names, and rows in projects mode carry no projectId.
    const autoResumes = interventionCountFor(project.name ?? project.id);
    if (autoResumes > 0) {
      const countEl = el(
        "span",
        "as-card-autoresumed",
        `${autoResumes} auto-resume${autoResumes === 1 ? "" : "s"}`,
      );
      countEl.title = "Times the app's auto-recover restarted this project's conversations recently (last 24h)";
      toggle.append(countEl);
    }

    // PR-waiting flag (#38): additive, not an attention bucket. Shown when
    // one of this project's conversations posted a PR and is no longer
    // running. Hover reveals which conversation/PR.
    const prWaitingHere = prWaiting.get(project.id);
    if (prWaitingHere && prWaitingHere.length > 0) {
      const prChip = el("span", "as-card-pr-waiting", "⏳ PR review");
      prChip.title = prWaitingHere
        .map((w) => `${w.title}: ${w.link}`)
        .join("\n");
      toggle.append(prChip);
    }

    // GitHub repo badge (#33): derived from pull_requests on the rows; a
    // plain deep-link to github.com, opened in a new tab. Hidden when no
    // row carries a well-formed owner/repo (the common case on 1.64.1
    // until agents open PRs).
    const repo = project.repo ?? projectRepo(rows);
    if (repo) {
      const repoLink = el(
        "a",
        "as-card-repo",
        `${repo.owner}/${repo.repo} ↗`,
      );
      repoLink.href = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/issues`;
      repoLink.target = "_blank";
      repoLink.rel = "noopener noreferrer";
      repoLink.addEventListener("click", (event) => event.stopPropagation());
      toggle.append(repoLink);
    }

    const cardCounts = el("span", "as-card-counts");
    for (const bucket of BUCKET_ORDER) {
      const count = counts[bucket];
      if (count === 0) continue;
      const chip = el("span", "as-count-chip");
      chip.style.setProperty("--bucket-color", `var(${BUCKET_COLOR_VAR[bucket]})`);
      chip.title = BUCKET_META[bucket].label;
      chip.setAttribute("aria-label", `${BUCKET_META[bucket].label}: ${count}`);
      chip.append(el("span", null, BUCKET_META[bucket].emoji));
      chip.append(el("span", null, String(count)));
      cardCounts.append(chip);
    }
    toggle.append(cardCounts);
    toggle.append(el("span", "as-chevron", isExpanded ? "▾" : "▸"));

    // Agent progress bar (#33): settled (resolved+idle) share of the
    // project's conversations. Hidden for empty or failed cards.
    const progress = agentProgress(counts, rows.length);
    let bar = null;
    if (progress !== null && !project.error) {
      const pct = Math.round(progress * 100);
      bar = el("div", "as-card-progress");
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      bar.setAttribute("aria-valuenow", String(pct));
      bar.setAttribute("aria-label", `Agent progress: ${pct}% settled`);
      bar.title = `Agent progress: ${pct}% settled (resolved + idle of ${rows.length})`;
      const fill = el("span", "as-card-progress-fill");
      fill.style.width = `${pct}%`;
      bar.append(fill);
    }

    const body = el("div", "as-card-body");
    body.hidden = !isExpanded;
    toggle.addEventListener("click", () => {
      const nowExpanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(nowExpanded));
      body.hidden = !nowExpanded;
      toggle.querySelector(".as-chevron").textContent = nowExpanded ? "▾" : "▸";
      if (nowExpanded) expanded.add(project.id);
      else expanded.delete(project.id);
      persistExpanded();
    });

    if (project.error) {
      body.append(el("p", "as-card-error", `Could not load this project (${project.error}) — will retry on next refresh.`));
    } else if (rows.length === 0) {
      body.append(el("p", "as-card-error", "No conversations in this project."));
    } else if (filterActive && shownRows.length === 0) {
      body.append(el("p", "as-card-error", "No conversations match the current filter."));
    } else {
      for (const row of shownRows) body.append(renderRow(row, project.id));
    }

    // #36: the workflow section lives INSIDE the collapsible body so it
    // survives re-renders (render() rebuilds cards from scratch).
    card.append(toggle);
    if (bar) card.append(bar);
    card.append(body);
    body.append(renderWorkflow(project, rows));
    return card;
  }

  // Multi-stage workflows (#36): the per-project section below the rows.
  // Shows current stage, progress, the auto-kickoff toggle, a manual
  // "Start next stage" button, and a compact editor. Mounted-only: nothing
  // runs while this page is closed.
  function renderWorkflow(project, rows) {
    const workflow = readWorkflow(project.id);
    const section = el("div", "as-wf");

    if (!workflow) {
      const editButton = el("button", "as-wf-edit", "Set up workflow");
      editButton.type = "button";
      editButton.addEventListener("click", () => {
        if (wfEditorOpen.has(project.id)) {
          wfEditorOpen.delete(project.id);
          // Closing an empty or still-template draft discards it (nothing
          // was ever saved); an edited draft stays cached for Done.
          const cached = workflows.get(project.id);
          const unconfirmed =
            cached &&
            (cached.stages.length === 0 ||
              cached.stages.every((st) => st.id.startsWith("tpl")));
          if (unconfirmed) deleteWorkflow(project.id);
        } else {
          wfEditorOpen.add(project.id);
        }
        render();
      });
      section.append(editButton);
      if (wfEditorOpen.has(project.id)) {
        // The draft is cached immediately so editor mutations survive the
        // full rebuild; the section only flips to the existing-workflow
        // branch once stages exist. A project with no saved workflow starts
        // from the default template (#39) unless the user dismissed it.
        const seeded =
          !wfTemplateDismissed.has(project.id) && !readWorkflow(project.id);
        const draft = readWorkflow(project.id) ?? (seeded ? defaultWorkflowDraft() : {
          stages: [],
          current: 0,
          autoKickoff: false,
          currentConversationId: null,
        });
        if (!workflows.has(project.id)) workflows.set(project.id, draft);
        section.append(renderWorkflowEditor(project, draft, true, { template: seeded }));
      }
      return section;
    }

    const total = workflow.stages.length;
    const complete = workflow.current >= total;
    // While the setup editor is open the section always renders the editor
    // (with Done), even once a draft has stages — otherwise the first Add
    // would flip the card into the existing-workflow view mid-setup.
    if (wfEditorOpen.has(project.id)) {
      // A draft whose stages still carry template ids (reset-to-default
      // pending, or a fresh template seed) is unconfirmed: render the setup
      // editor with the template hint until Done persists the user's version.
      const fromTemplate =
        workflow.stages.length > 0 &&
        workflow.stages.every((st) => st.id.startsWith("tpl"));
      const editButton = el("button", "as-wf-edit", "Set up workflow");
      editButton.type = "button";
      editButton.addEventListener("click", () => {
        wfEditorOpen.delete(project.id);
        const unconfirmed =
          workflow.stages.length === 0 ||
          workflow.stages.every((st) => st.id.startsWith("tpl"));
        if (unconfirmed) deleteWorkflow(project.id);
        render();
      });
      section.append(editButton);
      // isNew while the definition is unconfirmed (tpl draft) OR was never
      // saved (a draft built from scratch in this mount — no stored blob).
      // An existing saved workflow being edited keeps the non-isNew editor
      // (which carries Reset to default / Delete workflow).
      // A draft persisted in a previous mount (present in storage before
      // this mount touched it) is a saved workflow; a draft built in this
      // mount is still being set up. wfSavedThisMount records the former;
      // readWorkflow's cache cannot tell them apart on its own.
      const saved = wfSavedThisMount.has(project.id);
      const isNewView = fromTemplate || !saved;
      section.append(
        renderWorkflowEditor(project, workflow, isNewView, { template: fromTemplate }),
      );
      return section;
    }
    const statusLine = el("div", "as-wf-status");
    if (total === 0) {
      statusLine.append(el("span", "as-wf-note", "Workflow defined but empty — add a stage."));
    } else if (complete) {
      statusLine.append(el("span", "as-wf-stage-name", "Workflow complete"));
      statusLine.append(el("span", "as-wf-progress", `${total}/${total} stages`));
    } else {
      const stage = workflow.stages[workflow.current];
      statusLine.append(el("span", "as-wf-progress", `Stage ${workflow.current + 1}/${total}:`));
      statusLine.append(el("span", "as-wf-stage-name", stage.title));
      const conv = stageConversation(project.id);
      if (conv) {
        statusLine.append(
          el("span", "as-wf-note", `Running: ${conv.title}${stageComplete(conv) ? " (resolved)" : ""}`),
        );
      } else if (workflow.currentConversationId) {
        statusLine.append(el("span", "as-wf-note", "Stage conversation not on this board"));
      } else {
        statusLine.append(el("span", "as-wf-note", "No conversation assigned to this stage"));
      }
    }
    section.append(statusLine);

    const errorText = kickoffErrors.get(project.id);
    if (errorText) {
      section.append(el("p", "as-wf-error", `Stage kickoff failed: ${errorText}`));
    }

    const actions = el("div", "as-wf-actions");
    const pending = kickoffInFlight.has(project.id);
    const nextStage = !complete && total > 0 ? workflow.stages[workflow.current] : null;
    // The stage's conversation is already assigned: the stage is under way,
    // so no start button — the user marks it done (manual) or the sweep
    // advances it (auto). A pending kickoff keeps the button visible in its
    // disabled "Starting stage…" state so the transient action is visible.
    const stageUnderWay = !!workflow.currentConversationId && !pending;

    if (nextStage && !stageUnderWay) {
      const startButton = el(
        "button",
        "as-wf-primary",
        pending ? "Starting stage…" : `Start next stage: ${nextStage.title}`,
      );
      startButton.type = "button";
      startButton.disabled = pending;
      startButton.setAttribute("aria-busy", String(pending));
      startButton.title =
        "Creates a new conversation carrying this stage's prompt. It lands in Unassigned — the server only lets a project's coordinator add members.";
      startButton.addEventListener("click", () => {
        startStageKickoff(project.id, project.name);
      });
      actions.append(startButton);
    }
    if (nextStage && !workflow.autoKickoff) {
      const markButton = el("button", "as-wf-mini", "Mark stage done");
      markButton.type = "button";
      markButton.title = "Advance to the next stage without starting a conversation";
      markButton.addEventListener("click", () => {
        advanceStage(project.id, project.name);
      });
      actions.append(markButton);
    }

    // Auto-kickoff toggle: per project, default off, persisted with the
    // workflow. When on, a resolved stage conversation auto-advances on
    // refresh; when off, the button above is the only path.
    const autoLabel = el("label", "as-wf-toggle-label", "Auto-kickoff");
    const autoCheckbox = el("input", "as-wf-auto");
    autoCheckbox.type = "checkbox";
    autoCheckbox.checked = workflow.autoKickoff;
    autoCheckbox.setAttribute("aria-label", `Auto-kickoff next stage for ${project.name}`);
    autoCheckbox.title =
      "When the current stage's conversation is resolved, automatically start the next stage. Only while this page is open.";
    autoCheckbox.addEventListener("change", () => {
      workflow.autoKickoff = autoCheckbox.checked;
      persistWorkflow(project.id);
      render();
    });
    autoLabel.append(autoCheckbox);
    actions.append(autoLabel);

    const editButton = el("button", "as-wf-edit", "Edit workflow");
    editButton.type = "button";
    editButton.addEventListener("click", () => {
      if (wfEditorOpen.has(project.id)) wfEditorOpen.delete(project.id);
      else wfEditorOpen.add(project.id);
      render();
    });
    actions.append(editButton);
    section.append(actions);

    if (wfEditorOpen.has(project.id)) {
      section.append(renderWorkflowEditor(project, workflow, false));
    }
    return section;
  }

  // The compact editor: one row per stage (title + prompt inputs, up/down/
  // remove), plus add/delete actions. Edits persist immediately on change,
  // so no save button is needed.
  function renderWorkflowEditor(project, workflow, isNew, opts = {}) {
    const editor = el("div", "as-wf-editor");
    editor.append(
      el("p", "as-wf-hint", "Stages run in order. Stored in this browser only, per backend."),
    );
    if (opts.template) {
      editor.append(
        el("p", "as-wf-hint as-wf-template-hint", "Default template — edit before saving."),
      );
    }

    workflow.stages.forEach((stage, index) => {
      const row = el("div", "as-wf-stage-row");
      const line = el("div", "as-wf-stage-line");

      const titleInput = el("input", "as-wf-input");
      titleInput.type = "text";
      titleInput.value = stage.title;
      titleInput.placeholder = "Stage title";
      titleInput.setAttribute("aria-label", `Stage ${index + 1} title`);
      titleInput.addEventListener("change", () => {
        stage.title = titleInput.value.trim() || `Stage ${index + 1}`;
        titleInput.value = stage.title;
        persistWorkflow(project.id, workflow);
        render();
      });

      const upButton = el("button", "as-wf-mini", "↑");
      upButton.type = "button";
      upButton.disabled = index === 0;
      upButton.setAttribute("aria-label", `Move stage ${index + 1} up`);
      upButton.addEventListener("click", () => {
        [workflow.stages[index - 1], workflow.stages[index]] = [
          workflow.stages[index],
          workflow.stages[index - 1],
        ];
        // Keep `current` pointing at the same stage when it moves.
        if (workflow.current === index) workflow.current -= 1;
        else if (workflow.current === index - 1) workflow.current += 1;
        persistWorkflow(project.id, workflow);
        render();
      });

      const downButton = el("button", "as-wf-mini", "↓");
      downButton.type = "button";
      downButton.disabled = index === workflow.stages.length - 1;
      downButton.setAttribute("aria-label", `Move stage ${index + 1} down`);
      downButton.addEventListener("click", () => {
        [workflow.stages[index + 1], workflow.stages[index]] = [
          workflow.stages[index],
          workflow.stages[index + 1],
        ];
        if (workflow.current === index) workflow.current += 1;
        else if (workflow.current === index + 1) workflow.current -= 1;
        persistWorkflow(project.id, workflow);
        render();
      });

      const removeButton = el("button", "as-wf-mini as-danger", "Remove");
      removeButton.type = "button";
      removeButton.setAttribute("aria-label", `Remove stage ${index + 1}`);
      removeButton.addEventListener("click", () => {
        workflow.stages.splice(index, 1);
        if (workflow.stages.length === 0) {
          // Empty definition = no workflow; close the editor with it.
          deleteWorkflow(project.id);
          wfEditorOpen.delete(project.id);
        } else {
          if (workflow.current >= workflow.stages.length) {
            workflow.current = workflow.stages.length - 1;
          } else if (workflow.current > index) {
            workflow.current -= 1;
          }
          persistWorkflow(project.id, workflow);
        }
        render();
      });

      line.append(titleInput, upButton, downButton, removeButton);
      row.append(line);

      const promptInput = el("textarea", "as-wf-textarea");
      promptInput.value = stage.prompt;
      promptInput.placeholder = "Prompt / instructions for this stage";
      promptInput.setAttribute("aria-label", `Stage ${index + 1} prompt`);
      promptInput.addEventListener("change", () => {
        stage.prompt = promptInput.value;
        persistWorkflow(project.id, workflow);
      });
      row.append(promptInput);
      editor.append(row);
    });

    const editorActions = el("div", "as-wf-editor-actions");
    const addButton = el("button", "as-wf-mini", "Add stage");
    addButton.type = "button";
    addButton.addEventListener("click", () => {
      workflow.stages.push({
        id: newStageId(),
        title: `Stage ${workflow.stages.length + 1}`,
        prompt: "",
      });
      if (isNew && workflow.current >= workflow.stages.length) workflow.current = 0;
      persistWorkflow(project.id, workflow);
      render();
    });
    editorActions.append(addButton);

    if (isNew) {
      if (opts.template && workflow.stages.length > 0) {
        // Template-seeded editor (fresh seed or reset-to-default pending):
        // the user confirms the template ("Use default" = keep it and save)
        // or clears it for a blank start ("Start from scratch"). Nothing is
        // stored until one of these or Done is pressed.
        const useDefault = el("button", "as-wf-mini as-wf-primary", "Use default");
        useDefault.type = "button";
        useDefault.addEventListener("click", () => {
          if (workflow.stages.every((st) => st.id.startsWith("tpl"))) {
            workflow.stages = workflow.stages.map((st) => ({ ...st, id: newStageId() }));
          }
          persistWorkflow(project.id, workflow);
          wfSavedThisMount.add(project.id); // RA-Q30: confirmed save
          wfEditorOpen.delete(project.id);
          render();
        });
        editorActions.append(useDefault);
        const scratch = el("button", "as-wf-mini", "Start from scratch");
        scratch.type = "button";
        scratch.title = "Clear the template and add your own stages";
        scratch.addEventListener("click", () => {
          wfTemplateDismissed.add(project.id);
          workflow.stages = [];
          workflow.current = 0;
          render();
        });
        editorActions.append(scratch);
      }
      const doneButton = el("button", "as-wf-mini", "Done");
      doneButton.type = "button";
      doneButton.addEventListener("click", () => {
        if (workflow.stages.length === 0) {
          deleteWorkflow(project.id);
        } else {
          // A confirmed template draft gets fresh stage ids: tpl ids mark
          // the unconfirmed editor state, not a saved definition.
          if (workflow.stages.every((st) => st.id.startsWith("tpl"))) {
            workflow.stages = workflow.stages.map((st) => ({ ...st, id: newStageId() }));
          }
          persistWorkflow(project.id, workflow);
          // RA-Q30: a confirmed save marks the definition saved for this
          // mount, so re-opening shows the edit action set (Reset to
          // default / Delete workflow), not the setup one (Done). Mid-setup
          // persists (Add stage) deliberately do NOT mark it saved.
          wfSavedThisMount.add(project.id);
        }
        wfEditorOpen.delete(project.id);
        render();
      });
      editorActions.append(doneButton);
    } else {
      const resetButton = el("button", "as-wf-mini", "Reset to default");
      resetButton.type = "button";
      resetButton.title =
        "Re-populate the editor with the default template. Nothing is stored until you confirm with Done.";
      resetButton.addEventListener("click", () => {
        // Swap the stored definition for an unconfirmed template draft:
        // tpl ids mark it as "not yet saved", and the existing-workflow
        // branch keeps the editor open (with the template hint) until Done
        // persists the user's version. autoKickoff carries over; the stage
        // progress does not (the stage list was replaced).
        const seeded = defaultWorkflowDraft();
        seeded.autoKickoff = workflow.autoKickoff;
        wfEditorOpen.add(project.id);
        workflows.set(project.id, seeded);
        render();
      });
      editorActions.append(resetButton);
      const deleteButton = el("button", "as-wf-mini as-danger", "Delete workflow");
      deleteButton.type = "button";
      deleteButton.addEventListener("click", () => {
        deleteWorkflow(project.id);
        wfEditorOpen.delete(project.id);
        kickoffErrors.delete(project.id);
        render();
      });
      editorActions.append(deleteButton);
    }
    editor.append(editorActions);
    return editor;
  }

  function renderUnassignedCard(rows) {
    const pseudo = {
      id: "unassigned",
      name: "Unassigned",
      description: "",
      coordinator: null,
      members: rows,
      error: null,
    };
    return renderCard(pseudo, "fallback");
  }

  function renderErrorPanel() {
    dom.summary.replaceChildren();
    dom.content.replaceChildren();
    const panel = el("div", "as-panel");
    panel.append(el("p", "as-panel-title", "Can't reach the agent server"));
    panel.append(el("p", "as-panel-detail", `${pageError.kind}: ${pageError.message}`));
    panel.append(el("p", "as-panel-hint", "Check that the Agent Canvas backend is running, then retry."));
    const retry = el("button", "as-refresh", "Retry");
    retry.type = "button";
    retry.addEventListener("click", () => {
      refresh();
    });
    panel.append(retry);
    dom.content.append(panel);
  }

  function renderEmpty(mode) {
    dom.content.replaceChildren();
    const empty = el("div", "as-empty");
    empty.append(
      el("p", "as-panel-title", mode === "fallback" ? "No conversations found" : "No projects yet"),
    );
    empty.append(el("p", "as-panel-hint", "Start a conversation in Agent Canvas to see it here."));
    dom.content.append(empty);
  }

  // #34: distinct empty state when filters hide everything.
  function renderEmptyFilter() {
    dom.content.replaceChildren();
    const empty = el("div", "as-empty-filter");
    empty.append(el("p", "as-panel-title", "No conversations match the current filter"));
    empty.append(el("p", "as-panel-hint", "Try a different status, a shorter search, or clear the filter."));
    const clear = el("button", "as-filter-clear", "Clear filter");
    clear.type = "button";
    clear.addEventListener("click", () => {
      filterBucket = "all";
      filterQuery = "";
      persistFilter();
      persistSearch();
      dom.searchInput.value = "";
      render();
    });
    empty.append(clear);
    dom.content.append(empty);
  }

  function render() {
    if (disposed) return;

    dom.updatedLine.textContent = lastUpdated
      ? `Updated ${formatClock(lastUpdated)} · every ${pollLabel(pollMs)}`
      : pollMs === 0
        ? "Auto-refresh off"
        : "Loading…";
    dom.refreshButton.disabled = inFlight;

    dom.staleBanner.hidden = !isStale();
    if (isStale()) {
      dom.staleBanner.textContent = `Last updated ${
        lastUpdated ? formatClock(lastUpdated) : "unknown"
      } — refresh failed. Showing the last good snapshot.`;
    }
    dom.truncationBanner.hidden = !(snapshot && snapshot.truncated);
    if (snapshot && snapshot.truncated) {
      dom.truncationBanner.textContent = `Showing the ${snapshot.uniqueCount} most recently updated conversations (cap 1,000).`;
    }
    dom.flagOffBanner.hidden = !(snapshot && snapshot.mode === "fallback");

    // Filter bar state (#34): keep the status select in sync with chip
    // clicks; offer "Other" only when that bucket is non-zero.
    const filterActive = filterBucket !== "all" || filterQuery.trim() !== "";
    dom.statusSelect.value = filterBucket;
    const otherOption = dom.statusSelect.querySelector('option[value="other"]');
    if (snapshot) {
      const otherCount = countRows(allRowsOf(snapshot)).other;
      if (otherCount === 0 && filterBucket === "other") {
        filterBucket = "all";
        persistFilter();
        dom.statusSelect.value = "all";
      }
      const hasOther = otherCount > 0;
      if (hasOther && !otherOption) {
        const option = el("option", null, BUCKET_META.other.label);
        option.value = "other";
        dom.statusSelect.append(option);
      } else if (!hasOther && otherOption) {
        otherOption.remove();
      }
    }
    dom.filterIndicator.hidden = !filterActive;
    dom.clearButton.hidden = !filterActive;
    if (filterActive) {
      const parts = [];
      if (filterBucket !== "all") parts.push(`status: ${BUCKET_META[filterBucket].label}`);
      if (filterQuery.trim() !== "") parts.push(`search: “${filterQuery.trim()}”`);
      dom.filterIndicatorText.textContent = `Filtered — ${parts.join(" · ")}`;
    }

    if (loading && !snapshot) {
      renderSkeleton();
      dom.footer.textContent = "";
      return;
    }

    if (!snapshot) {
      renderErrorPanel();
      dom.footer.textContent = "";
      return;
    }

    const rows = allRowsOf(snapshot);
    renderChips(dom.summary, rows, { emphasized: true });
    renderPrChip();
    renderInterventions();

    dom.content.replaceChildren();
    const projects = [...snapshot.projects];
    if (snapshot.unassigned.length > 0) {
      projects.push({
        id: "unassigned",
        name: "Unassigned",
        description: "",
        coordinator: null,
        members: snapshot.unassigned,
        error: null,
      });
    }
    const sorted = filterSortProjects(projects, {
      bucket: filterBucket,
      query: filterQuery,
      sort: cardSort,
    });
    // Failed projects always stay visible (see filterSortProjects).
    const shown = sorted;
    if (snapshot.projects.length === 0 && snapshot.unassigned.length === 0) {
      renderEmpty(snapshot.mode); // truly empty board, not a filter artifact
    } else if (shown.length === 0) {
      renderEmptyFilter();
    } else {
      for (const project of shown) {
        dom.content.append(renderCard(project, snapshot.mode, project.matchedRows));
      }
    }

    dom.footer.textContent =
      `Updated ${lastUpdated ? formatClock(lastUpdated) : "—"} · mode: ${
        snapshot.mode === "fallback" ? "fallback (tags)" : "projects API"
      }`;
  }

  function isCurrent(gen) {
    return !disposed && gen === generation;
  }

  async function refresh() {
    if (disposed || inFlight) return; // single-flight
    inFlight = true;
    const gen = generation;
    render();
    let result;
    let error = null;
    try {
      result = await fetchData(host);
    } catch (err) {
      error = err;
    }
    if (!isCurrent(gen)) return; // late response after dispose/remount: drop
    inFlight = false;
    if (error) {
      pageError = {
        kind: error.status ? `HTTP ${error.status}` : error instanceof TypeError ? "network" : "error",
        message: error.message ?? String(error),
      };
      loading = false;
      if (snapshot) {
        staleError = { message: pageError.message };
        pageError = null;
      }
    } else {
      snapshot = result;
      lastUpdated = new Date();
      staleError = null;
      pageError = null;
      loading = false;
      autoRecoverSweep(); // #35: opt-in restart of stopped conversations
      workflowSweep(); // #36: opt-in per-project stage auto-advance
      prScanSweep(); // #38: bounded PR-waiting event scan (projects mode)
    }
    render();
    scheduleNext();
  }

  function scheduleNext() {
    if (disposed) return;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pollMs === 0 || document.hidden) return; // off, or hidden-tab pause
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, pollMs);
  }

  function onVisibilityChange() {
    if (document.hidden) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    } else {
      refresh(); // immediate refresh when the tab becomes visible again
    }
  }
  document.addEventListener("visibilitychange", onVisibilityChange);

  function dispose() {
    if (disposed) return;
    disposed = true;
    generation += 1; // invalidate in-flight handlers (§9 order)
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    document.removeEventListener("visibilitychange", onVisibilityChange);
    root.replaceChildren();
    root.classList.remove("agent-status-root");
  }

  refresh(); // first paint: loading skeleton, then data
  render();

  return { dispose, refresh, get snapshot() { return snapshot; } };
}

// ---------------------------------------------------------------------------
// mountStatus — build DOM skeleton, inject <style>, start controller
// ---------------------------------------------------------------------------

function mountStatus(host, { container }) {
  const root = document.createElement("div");
  container.append(root);

  const style = document.createElement("style");
  style.setAttribute("data-agent-status", "");
  style.textContent = STYLES;
  document.head.append(style);

  let storage;
  try {
    storage = window.localStorage;
  } catch {
    storage = { getItem: () => null, setItem: () => {} };
  }

  const controller = createController(host, root, storage);
  return () => {
    controller.dispose();
    style.remove(); // disposer chain step 3 (§9)
    container.replaceChildren(); // step 4
  };
}

// ---------------------------------------------------------------------------
// activate
// ---------------------------------------------------------------------------

// Test-only surface (R-12): lets the test suites exercise the pure layers
// directly. The host contract itself is unchanged; nothing here reads or
// writes module state.
export const __test = {
  classify,
  normalizeProjectConversation,
  normalizeSearchItem,
  normalizeProject,
  lastActivityIso,
  formatRelative,
  projectRepo,
  agentProgress,
  fetchData,
  fetchFallbackMode,
  fetchProjectsMode,
  capAsk,
  pickArray,
  filterSortRows,
  filterSortProjects,
  requestResume,
  isIntervention,
  parseInterventions,
  appendIntervention,
  freshInterventions,
  INTERVENTION_LOG_MAX,
  INTERVENTION_TTL_MS,
  parseWorkflow,
  serializeWorkflow,
  isStage,
  DEFAULT_WORKFLOW_STAGES,
  defaultWorkflowDraft,
  stageComplete,
  buildKickoffBody,
  requestKickoff,
  KICKOFF_MAX_PER_TICK,
  KICKOFF_DEBOUNCE_MS,
  RESUME_DEBOUNCE_MS,
  RESUME_MAX_PER_TICK,
  extractPrLinks,
  scanEventsForPr,
  prScanCandidates,
  PR_URL_RE,
  PR_SCAN_LIMIT,
  PR_SCAN_MAX_PER_TICK,
  PR_SCAN_INTERVAL_MS,
  CARD_SORT_CHOICES,
  FILTER_VALUES,
  DEFAULT_CARD_SORT,
  ROW_SEVERITY,
  BUCKETS,
  BUCKET_ORDER,
  BUCKET_META,
  POLL_CHOICES,
  DEFAULT_POLL_MS,
  STORAGE_PREFIX,
  ASK_DISPLAY_CAP,
};

export function activate(host) {
  if (!host || host.apiVersion !== "1") {
    throw new Error("agent-status requires Canvas host API version 1");
  }
  const unregister = host.registerPage("status", (ctx) => mountStatus(host, ctx));
  return unregister;
}