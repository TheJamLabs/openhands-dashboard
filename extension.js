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

function pollLabel(ms) {
  const choice = POLL_CHOICES.find((c) => c.value === String(ms));
  return choice ? choice.label : `${Math.round(ms / 1000)}s`;
}

function countRows(rows) {
  const counts = Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]));
  for (const row of rows) counts[row.bucket] = (counts[row.bucket] ?? 0) + 1;
  return counts;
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
  async function resumeConversation(row, { auto = false } = {}) {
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
  // toggle is on. Collects stopped rows (coordinator + members + unassigned)
  // and restarts up to RESUME_MAX_PER_TICK of them.
  function autoRecoverSweep() {
    if (!autoRecover || disposed || !snapshot) return;
    const rows = allRowsOf(snapshot);
    let started = 0;
    for (const row of rows) {
      if (started >= RESUME_MAX_PER_TICK) break;
      if (row.executionStatus !== "stopped") continue;
      if (resumeInFlight.has(row.id)) continue;
      if (Date.now() < (resumeCooldown.get(row.id) ?? 0)) continue;
      started += 1;
      resumeConversation(row, { auto: true });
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

    root.append(header, staleBanner, truncationBanner, flagOffBanner, summary, filterBar, content, footer);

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
      truncationBanner, flagOffBanner, summary, filterBar, statusSelect, searchInput,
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

  function renderRow(row) {
    const rowEl = el("div", "as-row");
    if (row.bucket === "needs_you") rowEl.classList.add("as-tinted-needs");
    if (row.bucket === "stalled") rowEl.classList.add("as-tinted-stalled");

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
      const errorRow = el("p", "as-card-error", `Could not load this project (${project.error}) — will retry on next refresh.`);
      body.append(errorRow);
    } else if (rows.length === 0) {
      body.append(el("p", "as-card-error", "No conversations in this project."));
    } else if (filterActive && shownRows.length === 0) {
      body.append(el("p", "as-card-error", "No conversations match the current filter."));
    } else {
      for (const row of shownRows) body.append(renderRow(row));
    }

    card.append(toggle);
    if (bar) card.append(bar);
    card.append(body);
    return card;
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
  RESUME_DEBOUNCE_MS,
  RESUME_MAX_PER_TICK,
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