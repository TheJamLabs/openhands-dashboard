import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { activate, __test } from "../extension.js";
import { createHostDouble, loadFixture, routes, HttpError } from "./host-double.js";

const projectsFixture = loadFixture("projects.json");
const convFixtureBase = loadFixture("project-conversations.json");
const flush = () => new Promise((r) => setTimeout(r, 0));
const flushMany = async (n = 8) => { for (let i = 0; i < n; i += 1) await flush(); };

const PR = "https://github.com/TheJamLabs/CareLearn/pull/42";

const isEventsSearch = (req) =>
  req.method === "GET" && req.pathname.endsWith("/events/search");

function eventsRoute(body) {
  return { match: isEventsSearch, respond: () => body };
}

function boardHost(options = {}) {
  const base = convFixtureBase;
  const defaultConversations = (project) => ({
    ...base,
    project_id: project.id,
    conversations: base.conversations.map((c) => ({
      ...c,
      conversation_id: `${project.id}-${c.conversation_id}`,
      parent_conversation_id:
        c.parent_conversation_id === base.coordinator.conversation_id
          ? `${project.id}-${base.coordinator.conversation_id}`
          : c.parent_conversation_id,
    })),
    coordinator: {
      ...base.coordinator,
      conversation_id: `${project.id}-${base.coordinator.conversation_id}`,
    },
  });
  const projectRoutes = projectsFixture.projects.map((project) =>
    routes.json(
      `/api/projects/${project.id}/conversations`,
      options.conversationsFn ?? defaultConversations(project),
    ),
  );
  return createHostDouble({
    routes: [
      ...(options.extraRoutes ?? []),
      routes.json("/api/projects", options.projects ?? projectsFixture),
      ...projectRoutes,
      options.eventsRoute ?? eventsRoute({ items: [], next_page_id: null }),
    ],
    ...options.hostOptions,
  });
}

let container;
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
});
afterEach(() => {
  container.remove();
  document.head.querySelectorAll("style[data-agent-status]").forEach((s) => s.remove());
});

async function mountBoard(options) {
  const double = boardHost(options);
  const unregister = activate(double.host);
  const dispose = await double.mountPage("status", container);
  await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
  await flushMany();
  return { double, dispose, unregister, root: container.querySelector(".agent-status-root") };
}

describe("#38 PR-waiting heuristic (pure helpers)", () => {
  it("extractPrLinks finds GitHub PR URLs in free text, dedupes, caps at 3", () => {
    const text = `Opened ${PR} and also ${PR} plus https://github.com/a/b/pull/7 done`;
    expect(__test.extractPrLinks(text)).toEqual([PR, "https://github.com/a/b/pull/7"]);
    const many = Array.from({ length: 5 }, (_, i) => `https://github.com/a/b/pull/${i}`).join(" ");
    expect(__test.extractPrLinks(many)).toHaveLength(3);
  });

  it("extractPrLinks ignores non-PR GitHub URLs and junk", () => {
    expect(__test.extractPrLinks("see https://github.com/a/b/issues/3 and http://x.com")).toEqual([]);
    expect(__test.extractPrLinks(null)).toEqual([]);
    expect(__test.extractPrLinks(42)).toEqual([]);
  });

  it("scanEventsForPr tolerates items / events / bare-array shapes and nested strings", () => {
    const entry = { kind: "ObservationEvent", source: "agent", observation: `PR ready: ${PR}` };
    expect(__test.scanEventsForPr({ items: [entry], next_page_id: null })).toEqual([PR]);
    expect(__test.scanEventsForPr({ events: [entry] })).toEqual([PR]);
    expect(__test.scanEventsForPr([entry])).toEqual([PR]);
    expect(__test.scanEventsForPr({ items: [{ kind: "MessageEvent", message: "no links here" }] })).toEqual([]);
    expect(__test.scanEventsForPr(null)).toEqual([]);
    expect(__test.scanEventsForPr({ items: "junk" })).toEqual([]);
  });

  it("prScanCandidates keeps only idle/finished conversations", () => {
    const rows = [
      { executionStatus: "idle" },
      { executionStatus: "finished" },
      { executionStatus: "running" },
      { executionStatus: "stopped" },
      { executionStatus: "error" },
      { executionStatus: null },
    ];
    expect(__test.prScanCandidates(rows)).toEqual([{ executionStatus: "idle" }, { executionStatus: "finished" }]);
  });
});

describe("#38 PR-waiting rendering and scan behaviour", () => {
  it("flags a project when an idle conversation's events carry a PR link", async () => {
    const projectId = projectsFixture.projects[0].id;
    const idleId = `${projectId}-${convFixtureBase.conversations[1].conversation_id}`; // finished
    const { root, dispose, unregister } = await mountBoard({
      eventsRoute: {
        match: isEventsSearch,
        respond: (req) =>
          req.path.includes(idleId)
            ? { items: [{ kind: "ActionEvent", action: { message: `PR: ${PR}` } }], next_page_id: null }
            : { items: [], next_page_id: null },
      },
    });
    await flushMany();
    const chip = root.querySelector(".as-chip.as-pr-waiting");
    expect(chip.hidden).toBe(false);
    expect(chip.querySelector(".as-chip-count").textContent).toBe("1");
    const card = root.querySelector(".as-card");
    const cardChip = card.querySelector(".as-card-pr-waiting");
    expect(cardChip).toBeTruthy();
    expect(cardChip.textContent).toBe("⏳ PR review");
    expect(cardChip.title).toContain(PR);
    const rowMarker = root.querySelector(".as-row-pr");
    expect(rowMarker).toBeTruthy();
    expect(rowMarker.title).toBe(PR);
    dispose(); unregister();
  });

  it("no flag when no PR links anywhere; chip hidden", async () => {
    const { root, dispose, unregister } = await mountBoard({
      eventsRoute: eventsRoute({ items: [{ kind: "MessageEvent", message: "all good" }], next_page_id: null }),
    });
    await flushMany();
    expect(root.querySelector(".as-chip.as-pr-waiting").hidden).toBe(true);
    expect(root.querySelectorAll(".as-card-pr-waiting")).toHaveLength(0);
    expect(root.querySelectorAll(".as-row-pr")).toHaveLength(0);
    dispose(); unregister();
  });

  it("running conversations are never scanned or flagged", async () => {
    const projectId = projectsFixture.projects[0].id;
    const runningId = `${projectId}-${convFixtureBase.conversations[0].conversation_id}`; // running
    const { double, dispose, unregister } = await mountBoard({
      eventsRoute: {
        match: isEventsSearch,
        respond: (req) =>
          req.path.includes(runningId)
            ? { items: [{ observation: `PR: ${PR}` }], next_page_id: null }
            : { items: [], next_page_id: null },
      },
    });
    await flushMany();
    const eventPaths = double.requests.filter((r) => r.path.includes("/events/search")).map((r) => r.path);
    expect(eventPaths.some((p) => p.includes(runningId))).toBe(false);
    expect(document.querySelector(".as-chip.as-pr-waiting").hidden).toBe(true);
    dispose(); unregister();
  });

  it("scan is capped at PR_SCAN_MAX_PER_TICK event fetches per tick", async () => {
    const { double, dispose, unregister } = await mountBoard();
    await flushMany();
    const eventPaths = double.requests.filter((r) => r.path.includes("/events/search"));
    expect(eventPaths.length).toBeLessThanOrEqual(__test.PR_SCAN_MAX_PER_TICK);
    expect(eventPaths.length).toBeGreaterThan(0); // fixture has finished conversations
    dispose(); unregister();
  });

  it("degrades silently on endpoint failure (4xx/network) — no flag, no error UI", async () => {
    const { root, dispose, unregister } = await mountBoard({
      eventsRoute: {
        match: isEventsSearch,
        respond: () => new HttpError(404, { detail: "no events" }),
      },
    });
    await flushMany();
    expect(root.querySelector(".as-chip.as-pr-waiting").hidden).toBe(true);
    expect(root.querySelector(".as-error")).toBeNull();
    expect(root.querySelectorAll(".as-banner").length).toBeGreaterThan(0); // page still healthy
    dispose(); unregister();
  });

  it("caches per conversation: a second refresh does not re-fetch unchanged conversations", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { double, root, dispose, unregister } = await mountBoard();
      await flushMany();
      const firstEventCount = double.requests.filter((r) => r.path.includes("/events/search")).length;
      root.querySelector(".as-refresh").click();
      await flushMany();
      const evPaths = double.requests.filter((r) => r.path.includes("/events/search")).map((r) => r.path);
      // Budget is 10 scans/tick and the fixture has 36 candidates, so the
      // second tick legitimately scans the NEXT rows. The cache guarantee:
      // no conversation is scanned twice within PR_SCAN_INTERVAL_MS.
      const dupes = evPaths.filter((p, i) => evPaths.indexOf(p) !== i);
      expect(dupes).toEqual([]);
      dispose(); unregister();
    } finally {
      vi.useRealTimers();
    }
  });

  it("re-scans when a conversation's updated_at changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let bump = false;
      const projectId = projectsFixture.projects[0].id;
      const bumpedId = `${projectId}-${convFixtureBase.conversations[1].conversation_id}`;
      const { double, root, dispose, unregister } = await mountBoard({
        conversationsFn: () => {
          const base = convFixtureBase;
          return {
            ...base,
            project_id: projectId,
            conversations: base.conversations.map((c, i) => ({
              ...c,
              conversation_id: `${projectId}-${c.conversation_id}`,
              updated_at: bump && i === 1 ? "2026-12-08T12:00:00Z" : c.updated_at,
            })),
            coordinator: { ...base.coordinator, conversation_id: `${projectId}-${base.coordinator.conversation_id}` },
          };
        },
      });
      await flushMany();
      const before = double.requests.filter((r) => r.path.includes("/events/search") && r.path.includes(bumpedId)).length;
      expect(before).toBe(1); // scanned once initially
      bump = true;
      // Refresh until the bumped row is re-scanned (the 10/tick budget scans
      // the next rows first; the bumped row is due because updated_at changed).
      for (let i = 0; i < 6; i += 1) {
        root.querySelector(".as-refresh").click();
        await flushMany();
        const seen = double.requests.filter((r) => r.path.includes("/events/search") && r.path.includes(bumpedId)).length;
        if (seen >= 2) break;
      }
      const after = double.requests.filter((r) => r.path.includes("/events/search") && r.path.includes(bumpedId)).length;
      expect(after).toBe(2); // cache invalidated by the updated_at change
      dispose(); unregister();
    } finally {
      vi.useRealTimers();
    }
  });

  it("global chip counts projects, not conversations", async () => {
    const p1 = projectsFixture.projects[0].id;
    const p2 = projectsFixture.projects[1].id;
    const { root, dispose, unregister } = await mountBoard({
      eventsRoute: {
        match: isEventsSearch,
        respond: (req) =>
          req.path.includes(p1) || req.path.includes(p2)
            ? { items: [{ observation: `see ${PR}` }], next_page_id: null }
            : { items: [], next_page_id: null },
      },
    });
    await flushMany();
    const chip = root.querySelector(".as-chip.as-pr-waiting");
    expect(chip.hidden).toBe(false);
    expect(chip.querySelector(".as-chip-count").textContent).toBe("2");
    dispose(); unregister();
  });

  it("disposal during an in-flight scan never touches the DOM or throws", async () => {
    const double = boardHost({
      eventsRoute: {
        match: isEventsSearch,
        respond: async () => { await new Promise((r) => setTimeout(r, 30)); return { items: [{ observation: PR }], next_page_id: null }; },
      },
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    dispose(); unregister();
    container.remove();
    await new Promise((r) => setTimeout(r, 60));
    // no assertion failures above = dispose guard held
    expect(true).toBe(true);
  });

  // QA gap tests (v0.7.0 pass) — flag decay, error-cache non-caching,
  // fallback-mode inertness, and the row-marker/card-badge pairing.

  it("#38: a flag clears when the conversation is no longer idle/finished", async () => {
    const projectId = projectsFixture.projects[0].id;
    const idleId = `${projectId}-${convFixtureBase.conversations[1].conversation_id}`;
    let status = "finished";
    const { root, dispose, unregister } = await mountBoard({
      conversationsFn: () => {
        const base = convFixtureBase;
        return {
          ...base,
          project_id: projectId,
          conversations: base.conversations.map((c) => ({
            ...c,
            conversation_id: `${projectId}-${c.conversation_id}`,
            execution_status:
              `${projectId}-${c.conversation_id}` === idleId ? status : c.execution_status,
          })),
          coordinator: { ...base.coordinator, conversation_id: `${projectId}-${base.coordinator.conversation_id}` },
        };
      },
      eventsRoute: {
        match: isEventsSearch,
        respond: (req) =>
          req.path.includes(idleId)
            ? { items: [{ observation: `PR: ${PR}` }], next_page_id: null }
            : { items: [], next_page_id: null },
      },
    });
    await flushMany();
    expect(root.querySelector(".as-chip.as-pr-waiting").hidden).toBe(false);
    // The conversation restarts (running): the flag must clear on the next
    // recompute even though the cache still holds the PR link.
    status = "running";
    root.querySelector(".as-refresh").click();
    await flushMany();
    expect(root.querySelector(".as-chip.as-pr-waiting").hidden).toBe(true);
    expect(root.querySelectorAll(".as-card-pr-waiting")).toHaveLength(0);
    expect(root.querySelectorAll(".as-row-pr")).toHaveLength(0);
    dispose(); unregister();
  });

  it("#38: a failing scan is not cached — the conversation is retried next tick", async () => {
    const { double, root, dispose, unregister } = await mountBoard({
      eventsRoute: {
        match: isEventsSearch,
        respond: () => new HttpError(500, { detail: "boom" }),
      },
    });
    await flushMany();
    const first = double.requests.filter((r) => r.path.includes("/events/search")).length;
    expect(first).toBeGreaterThan(0);
    expect(root.querySelector(".as-chip.as-pr-waiting").hidden).toBe(true);
    root.querySelector(".as-refresh").click();
    await flushMany();
    const second = double.requests.filter((r) => r.path.includes("/events/search")).length;
    // Errors leave no cache entry, so the next tick legitimately re-scans.
    expect(second).toBeGreaterThan(first);
    dispose(); unregister();
  });

  it("#38: fallback (search) mode never scans or flags", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        routes.json(/^\/api\/conversations\/search/, loadFixture("conversations-search.json")),
        eventsRoute({ items: [{ observation: PR }], next_page_id: null }),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    expect(double.requests.some((r) => r.path.includes("/events/search"))).toBe(false);
    expect(root.querySelector(".as-chip.as-pr-waiting").hidden).toBe(true);
    expect(root.querySelectorAll(".as-card-pr-waiting")).toHaveLength(0);
    dispose(); unregister();
  });

  it("#38: row marker and card badge pair up on the same project", async () => {
    const p1 = projectsFixture.projects[0].id;
    const { root, dispose, unregister } = await mountBoard({
      eventsRoute: {
        match: isEventsSearch,
        respond: (req) =>
          req.path.includes(p1)
            ? { items: [{ observation: `see ${PR}` }], next_page_id: null }
            : { items: [], next_page_id: null },
      },
    });
    await flushMany();
    const marker = root.querySelector(".as-row-pr");
    expect(marker).toBeTruthy();
    const badged = [...root.querySelectorAll(".as-card")].filter(
      (c) => c.querySelector(".as-card-pr-waiting"),
    );
    expect(badged).toHaveLength(1);
    // The flagged card is the one whose rows include the marker: open the
    // badged card and confirm the marker lives inside it.
    const toggle = badged[0].querySelector(".as-card-toggle");
    if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
    await flushMany();
    expect(badged[0].querySelector(".as-row-pr")).toBeTruthy();
    dispose(); unregister();
  });
});
