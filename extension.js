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

/* summary bar */
.as-summary { display: flex; flex-wrap: wrap; gap: 8px; }
.as-chip {
  display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 4px 12px;
  border: 1px solid color-mix(in srgb, var(--as-bucket-other) 22%, transparent);
  border-radius: 8px; background: var(--as-surface); font-size: 13px; font-weight: 500;
  color: var(--as-text-secondary);
}
.as-chip .as-chip-count { font-weight: 600; color: var(--as-text); }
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

// ---------------------------------------------------------------------------
// fetchData — mode detection + paging + assembly (async), architecture §6
// ---------------------------------------------------------------------------

async function requestJson(host, path) {
  // Root-relative paths only; the host resolves origin and auth.
  return host.agentServer.request({ method: "GET", path });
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
    return { ...project, coordinator, members, error: null };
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

function createController(host, root, storage) {
  return null; // placeholder, filled in by WL-11..WL-15
}

// ---------------------------------------------------------------------------
// mountStatus — build DOM skeleton, inject <style>, start controller
// ---------------------------------------------------------------------------

function mountStatus({ container }) {
  return () => {}; // placeholder, filled in by WL-11..WL-15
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
  fetchData,
  fetchFallbackMode,
  fetchProjectsMode,
  capAsk,
  pickArray,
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
  const unregister = host.registerPage("status", mountStatus);
  return unregister;
}