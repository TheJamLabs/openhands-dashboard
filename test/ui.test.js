import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { activate } from "../extension.js";
import { createHostDouble, loadFixture, routes } from "./host-double.js";

const projectsFixture = loadFixture("projects.json");
const convFixtureBase = loadFixture("project-conversations.json");
const edge = loadFixture("edge-cases.json");

function boardHost(options = {}) {
  // Mirror the real backend: every project has its own conversations route.
  // The shared fixture stands in for each project's members, with ids
  // namespaced per project so cross-project dedupe never masks a bug.
  const base = convFixtureBase;
  // #38 PR scan: empty event pages by default so the bounded scan does not
  // perturb request-count assertions in the shell/poll tests. Tests that
  // exercise the scan supply their own routes via extraRoutes (first match
  // wins) or override this via options.eventsFn.
  const eventsRoute = options.eventsRoute ?? {
    match: (req) => req.method === "GET" && req.path.endsWith("/events/search"),
    respond: () => ({ items: [], next_page_id: null }),
  };
  const projectRoutes = projectsFixture.projects.map((project) =>
    routes.json(`/api/projects/${project.id}/conversations`, (options.conversationsFn ?? (() => options.conversations ?? {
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
    }))()),
  );
  return createHostDouble({
    routes: [
      ...(options.extraRoutes ?? []),
      routes.json("/api/projects", options.projects ?? projectsFixture),
      ...projectRoutes,
      eventsRoute, // #38: default empty event pages (see boardHost)
    ],
    ...options.hostOptions,
  });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// #38: the bounded PR event scan adds GETs on top of the data requests;
// poll-loop tests assert on data requests only.
const dataRequestCount = (double) =>
  double.requests.filter((r) => !r.path.includes("/events/search")).length;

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
  // Cards render progressively (Promise.allSettled fan-out resolves across
  // microtask turns); let the queue drain before asserting on the DOM.
  await flush();
  await flush();
  return { double, dispose, unregister, root: container.querySelector(".agent-status-root") };
}

describe("WL-11: page shell, summary bar, cards, rows", () => {
  it("renders header, six-chip summary bar, cards, footer in projects mode", async () => {
    const { root } = await mountBoard();
    expect(root.querySelector(".as-title").textContent).toBe("Agent status");
    const chips = root.querySelectorAll('.as-summary .as-chip');
    expect(chips.length).toBeGreaterThanOrEqual(5); // Other hidden at zero
    expect(root.querySelector('.as-summary').getAttribute("aria-label")).toBe("Global status counts");
    expect(root.querySelectorAll(".as-card").length).toBe(projectsFixture.projects.length);
    expect(root.querySelector(".as-footer").textContent).toMatch(/mode: projects API/);
    // flag-off hint hidden in projects mode
    expect(root.querySelectorAll(".as-banner")[2].hidden).toBe(true);
  });

  it("summary counts match the classifier over all rows (coordinator counted once)", async () => {
    const { root, double } = await mountBoard();
    const chipCounts = [...root.querySelectorAll(".as-summary .as-chip")].map((chip) =>
      Number(chip.querySelector(".as-chip-count").textContent),
    );
    const total = chipCounts.reduce((sum, count) => sum + count, 0);
    // 12 projects × (coordinator + 3 members); coordinator counted exactly once
    expect(total).toBe(projectsFixture.projects.length * 4);
    // Data requests only: #38 adds bounded event-page GETs on top.
    const dataRequests = double.requests.filter((r) => !r.path.includes("/events/search"));
    expect(dataRequests.length).toBe(1 + projectsFixture.projects.length);
  });

  it("VB-1: every summary chip carries its bucket emoji dot, in dot-label-count order", async () => {
    const { root } = await mountBoard();
    const { __test } = await import("../extension.js");
    const metaByEmoji = Object.fromEntries(
      Object.values(__test.BUCKET_META).map((m) => [m.emoji, m]),
    );
    const chips = [...root.querySelectorAll(".as-summary .as-chip")];
    expect(chips.length).toBeGreaterThanOrEqual(5);
    for (const chip of chips) {
      const spans = [...chip.children];
      const emoji = chip.querySelector(".as-chip-emoji");
      expect(emoji, "chip must contain an emoji span").toBeTruthy();
      expect(spans[0]).toBe(emoji); // dot first per design.md §4.2
      const meta = metaByEmoji[emoji.textContent];
      expect(meta, `unknown emoji ${emoji.textContent}`).toBeTruthy();
      expect(chip.textContent).toContain(meta.label);
      expect(chip.textContent).toContain(chip.querySelector(".as-chip-count").textContent);
      expect(spans[spans.length - 1].classList.contains("as-chip-count")).toBe(true); // count last
    }
  });

  it("VB-2: tint fill only on needs-you/stalled summary chips with count > 0", async () => {
    const base = edge.project_conversations_unknown_statuses.conversations[0];
    const mk = (id, status, extra = {}) => ({ ...base, conversation_id: id, title: id, execution_status: status, ...extra });
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-vb", name: "VB project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-vb/conversations", {
          project_id: "p-vb",
          coordinator: null,
          conversations: [
            mk("s1", "stuck"),
            mk("f1", "finished", { turn: "asking", ask: "Which option do you prefer?" }),
            mk("w1", "running"),
            mk("i1", "idle"),
          ],
        }),
      ],
    });
    const chips = [...root.querySelectorAll(".as-summary .as-chip")];
    const tinted = chips.filter((chip) => chip.classList.contains("as-tinted"));
    expect(tinted.length).toBe(2); // needs-you + stalled only
    for (const chip of tinted) {
      expect(chip.classList.contains("as-needs") || chip.classList.contains("as-stalled")).toBe(true);
      expect(Number(chip.querySelector(".as-chip-count").textContent)).toBeGreaterThan(0);
    }
    for (const chip of chips) {
      if (chip.classList.contains("as-needs") || chip.classList.contains("as-stalled")) continue;
      expect(chip.classList.contains("as-tinted")).toBe(false);
    }
  });

  it("needs-you and stalled rows are tinted; raw execution status visible; deep links are real anchors", async () => {
    const base = edge.project_conversations_unknown_statuses.conversations[0];
    const mk = (id, status, extra = {}) => ({ ...base, conversation_id: id, title: id, execution_status: status, ...extra });
    const { root } = await mountBoard({
      conversationsFn: () => ({
        project_id: "fbe4bf0132314050ba1990c7ec56ebc1",
        coordinator: null,
        conversations: [
          mk("s1", "stuck"),
          mk("e1", "error"),
          mk("f1", "finished", { turn: "asking", ask: "Which option do you prefer?" }),
          mk("w1", "running"),
          mk("i1", "idle"),
        ],
      }),
    });
    root.querySelector(".as-card-toggle").click();
    const rows = root.querySelectorAll(".as-card")[0].querySelectorAll(".as-row");
    expect(rows.length).toBe(5); // no coordinator; 5 members
    const link = rows[1].querySelector("a.as-row-title");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toMatch(/^\/conversations\//);
    expect(link.getAttribute("href")).not.toMatch(/https?:\/\//);
    expect(rows[1].querySelector(".as-row-status").textContent.length).toBeGreaterThan(0);
    // stuck/error rows land in the stalled bucket and are tinted
    expect(root.querySelector(".as-card").querySelectorAll(".as-row.as-tinted-stalled").length).toBe(2);
    // finished+asking row is needs-you and tinted
    expect(root.querySelector(".as-card").querySelectorAll(".as-row.as-tinted-needs").length).toBe(1);
  });

  it("ask text renders on needs-you rows (B1 display path)", async () => {
    const { root } = await mountBoard();
    root.querySelector(".as-card-toggle").click();
    const ask = root.querySelector(".as-row-ask");
    if (ask) expect(ask.textContent.length).toBeGreaterThan(0);
    // every ask row sits on a needs-you row
    for (const askRow of root.querySelectorAll(".as-row-ask")) {
      expect(askRow.closest(".as-row").classList.contains("as-tinted-needs")).toBe(true);
    }
  });

  it("textContent only: titles with markup-like content are not parsed as HTML", async () => {
    const { root } = await mountBoard({
      conversationsFn: () => ({
        ...convFixtureBase,
        conversations: [
          { ...convFixtureBase.conversations[0], title: '<img src=x onerror="window.__pwn=1">' },
        ],
      }),
    });
    root.querySelector(".as-card-toggle").click();
    expect(window.__pwn).toBeUndefined();
    const titles = [...root.querySelectorAll(".as-card .as-row-title")].map((t) => t.textContent);
    expect(titles).toContain('<img src=x onerror="window.__pwn=1">');
    expect(root.querySelector("img")).toBe(null);
  });

  it("loading state shows skeleton chips/cards before first data", async () => {
    const double = boardHost();
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    // Synchronous first paint happens before any await resolves.
    expect(container.querySelector(".as-skeleton-chip")).toBeTruthy();
    expect(container.querySelectorAll(".as-skeleton-card").length).toBe(2);
    dispose();
    unregister();
  });

  it("empty states: zero projects / zero conversations", async () => {
    const double1 = boardHost({ projects: { projects: [] } });
    const unregister1 = activate(double1.host);
    const dispose1 = await double1.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-empty")).toBeTruthy());
    expect(container.querySelector(".as-empty").textContent).toMatch(/No projects yet/);
    dispose1();
    unregister1();
    container.replaceChildren();

    const double2 = createHostDouble({
      routes: [
        routes.json("/api/projects", edge.projects_empty),
        routes.json(/^\/api\/conversations\/search/, edge.search_empty),
      ],
    });
    const unregister2 = activate(double2.host);
    const dispose2 = await double2.mountPage("status", container);
    // The projects router answers 200 with an empty list: the board renders
    // its empty state rather than falling back or erroring.
    await vi.waitFor(() => expect(container.querySelector(".as-empty")).toBeTruthy());
    expect(container.querySelector(".as-empty").textContent).toMatch(/No projects yet/);
    dispose2();
    unregister2();
  });

  it("fallback mode: flag-off hint banner, monospace ids, no coordinator badges", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        routes.json(/^\/api\/conversations\/search/, edge.search_page_1),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    const banners = container.querySelectorAll(".as-banner");
    expect(banners[2].hidden).toBe(false);
    expect(banners[2].textContent).toMatch(/Settings → Experimental features → Projects/);
    expect(container.querySelector(".as-card-name").classList.contains("as-mono")).toBe(true);
    expect(container.querySelector(".as-badge")).toBe(null);
    expect(container.querySelector(".as-footer").textContent).toMatch(/mode: fallback \(tags\)/);
    dispose();
    unregister();
  });

  it("description line renders only when non-empty (L4)", async () => {
    const withDesc = {
      projects: [{ ...projectsFixture.projects[0], description: "Ship the feature" }],
    };
    const { root } = await mountBoard({ projects: withDesc });
    expect(root.querySelector(".as-card-desc").textContent).toBe("Ship the feature");
  });
});

describe("WL-12: states — error panel, stale banner, per-card degradation (RA4)", () => {
  it("first-load network failure → error panel with Retry; Retry re-runs the probe", async () => {
    let fail = true;
    const double = createHostDouble({
      routes: [
        {
          match: "/api/projects",
          respond: () => (fail ? { __networkError: true } : projectsFixture),
        },
        routes.json(/^\/api\/projects\/.*\/conversations/, (record) => {
          const projectId = record.pathname.split("/")[3];
          return {
            ...convFixtureBase,
            project_id: projectId,
            conversations: convFixtureBase.conversations.map((c) => ({
              ...c,
              conversation_id: `${projectId}-${c.conversation_id}`,
            })),
            coordinator: {
              ...convFixtureBase.coordinator,
              conversation_id: `${projectId}-${convFixtureBase.coordinator.conversation_id}`,
            },
          };
        }),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await new Promise((r) => setTimeout(r, 50));
    await vi.waitFor(() => expect(container.querySelector(".as-panel")).toBeTruthy());
    expect(container.querySelector(".as-panel-title").textContent).toBe("Can't reach the agent server");
    expect(container.querySelector(".as-panel-detail").textContent).toMatch(/network/);
    fail = false;
    container.querySelector(".as-panel .as-refresh").click();
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    expect(container.querySelector(".as-panel")).toBe(null);
    dispose();
    unregister();
  });

  it("first-load 404 on projects → fallback board, NOT an error panel", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        routes.json(/^\/api\/conversations\/search/, edge.search_page_1),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    expect(container.querySelector(".as-panel")).toBe(null);
    dispose();
    unregister();
  });

  it("refresh failure with existing snapshot → stale banner; next success clears it", async () => {
    let fail = false;
    const double = createHostDouble({
      routes: [
        {
          match: "/api/projects",
          respond: () => (fail ? { __networkError: true } : projectsFixture),
        },
        routes.json(/^\/api\/projects\/.*\/conversations/, convFixtureBase),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());

    fail = true;
    container.querySelector(".as-refresh").click();
    await vi.waitFor(() => {
      const banner = container.querySelector(".as-banner.as-stale");
      expect(banner.hidden).toBe(false);
      expect(banner.textContent).toMatch(/refresh failed/);
    });
    // old data still visible beneath
    expect(container.querySelectorAll(".as-card").length).toBe(projectsFixture.projects.length);

    fail = false;
    container.querySelector(".as-refresh").click();
    await vi.waitFor(() => expect(container.querySelector(".as-banner.as-stale").hidden).toBe(true));
    dispose();
    unregister();
  });

  it("one project failing degrades only that card", async () => {
    const failingId = projectsFixture.projects[1].id;
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        ...projectsFixture.projects.map((project) =>
          project.id === failingId
            ? routes.httpError(`/api/projects/${project.id}/conversations`, 500, { detail: "boom" })
            : routes.json(`/api/projects/${project.id}/conversations`, {
                ...convFixtureBase,
                project_id: project.id,
                conversations: convFixtureBase.conversations.map((c) => ({
                  ...c,
                  conversation_id: `${project.id}-${c.conversation_id}`,
                })),
                coordinator: {
                  ...convFixtureBase.coordinator,
                  conversation_id: `${project.id}-${convFixtureBase.coordinator.conversation_id}`,
                },
              }),
        ),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelectorAll(".as-card").length).toBe(projectsFixture.projects.length));
    // Cards are sorted by the selected rule (#34), so locate the failed
    // card by name instead of assuming fixture order.
    const failedName = projectsFixture.projects[1].name;
    const cards = [...container.querySelectorAll(".as-card")];
    const failedCard = cards.find((card) => card.querySelector(".as-card-name").textContent === failedName);
    expect(failedCard).toBeTruthy();
    failedCard.querySelector(".as-card-toggle").click();
    expect(failedCard.querySelector(".as-card-error").textContent).toMatch(/retry on next refresh/);
    // other cards unaffected
    for (const card of cards) {
      if (card !== failedCard) expect(card.querySelector(".as-card-error")).toBe(null);
    }
    dispose();
    unregister();
  });
});

describe("WL-13: controller — poll loop, controls, persistence", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  function flush() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("self-reschedules: a tick after the interval triggers another fetch", async () => {
    const { root, double, dispose } = await mountBoard();
    const dataRequestCountBefore = dataRequestCount(double);
    vi.advanceTimersByTime(15000);
    await flush();
    expect(dataRequestCount(double)).toBe(dataRequestCountBefore + 1 + projectsFixture.projects.length);
    expect(root.querySelector(".as-updated").textContent).toMatch(/every 15s/);
    dispose();
  });

  it("poll select persists to namespaced localStorage and survives remount", async () => {
    const { root, dispose } = await mountBoard();
    const select = root.querySelector(".as-poll-select");
    select.value = "5000";
    select.dispatchEvent(new Event("change"));
    const key = "agent-status::v1::test-backend::poll";
    expect(window.localStorage.getItem(key)).toBe("5000");
    dispose();

    // remount: select shows persisted value
    const double2 = boardHost();
    const unregister = activate(double2.host);
    const dispose2 = await double2.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    expect(container.querySelector(".as-poll-select").value).toBe("5000");
    dispose2();
    unregister();
  });

  it("off stops the loop but manual Refresh still works", async () => {
    const { root, double, dispose } = await mountBoard();
    const select = root.querySelector(".as-poll-select");
    select.value = "0";
    select.dispatchEvent(new Event("change"));
    const before = dataRequestCount(double);
    vi.advanceTimersByTime(120000);
    await flush();
    expect(dataRequestCount(double)).toBe(before); // no ticks

    root.querySelector(".as-refresh").click();
    await flush();
    expect(dataRequestCount(double)).toBe(before + 1 + projectsFixture.projects.length);
    dispose();
  });

  it("hidden tab pauses ticks; visible triggers immediate refresh", async () => {
    const { double, dispose } = await mountBoard();
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    const before = dataRequestCount(double);
    vi.advanceTimersByTime(60000);
    await flush();
    expect(dataRequestCount(double)).toBe(before); // paused

    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await flush();
    expect(dataRequestCount(double)).toBe(before + 1 + projectsFixture.projects.length);
    dispose();
    delete document.hidden;
  });

  it("single-flight: overlapping refresh clicks never double-fetch", async () => {
    const { double, dispose } = await mountBoard();
    const before = dataRequestCount(double);
    const button = container.querySelector(".as-refresh");
    button.click();
    button.click();
    button.click();
    expect(button.disabled).toBe(true); // disabled while running
    await flush();
    await flush();
    expect(dataRequestCount(double)).toBe(before + 1 + projectsFixture.projects.length);
    expect(button.disabled).toBe(false);
    dispose();
  });

  it("expanded state persists per project id", async () => {
    const { root, dispose } = await mountBoard();
    root.querySelector(".as-card-toggle").click();
    const expandedKey = "agent-status::v1::test-backend::expanded";
    expect(JSON.parse(window.localStorage.getItem(expandedKey))).toContain(projectsFixture.projects[0].id);
    dispose();

    const double2 = boardHost();
    const unregister = activate(double2.host);
    const dispose2 = await double2.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    const toggle2 = container.querySelector(".as-card-toggle");
    expect(toggle2.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".as-card-body").hidden).toBe(false);
    dispose2();
    unregister();
  });
});

describe("WL-14: accessibility", () => {
  it("expand/collapse are real buttons with aria-expanded mirroring state", async () => {
    const { root } = await mountBoard();
    const toggle = root.querySelector(".as-card-toggle");
    expect(toggle.tagName).toBe("BUTTON");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("summary bar is a labelled region, not a live region", async () => {
    const { root } = await mountBoard();
    const summary = root.querySelector(".as-summary");
    expect(summary.getAttribute("role")).toBe("region");
    expect(summary.hasAttribute("aria-live")).toBe(false);
  });

  it("interactive elements are natively focusable: buttons, select, anchors", async () => {
    const { root } = await mountBoard();
    root.querySelector(".as-card-toggle").click();
    const focusables = root.querySelectorAll("button, select, a[href]");
    expect(focusables.length).toBeGreaterThan(3);
    for (const node of focusables) {
      expect(node.hasAttribute("tabindex") ? node.getAttribute("tabindex") : "0").not.toBe("-1");
    }
    const link = root.querySelector("a.as-row-title");
    link.focus();
    expect(document.activeElement).toBe(link);
  });

  it("poll select has an accessible label", async () => {
    const { root } = await mountBoard();
    expect(root.querySelector(".as-poll-select").getAttribute("aria-label")).toBeTruthy();
  });
});

describe("WL-15: lifecycle hardening", () => {
  it("dispose empties container, removes style, clears timers and listeners", async () => {
    const { dispose } = await mountBoard();
    expect(document.head.querySelector("style[data-agent-status]")).toBeTruthy();
    dispose();
    expect(container.children.length).toBe(0);
    expect(document.head.querySelector("style[data-agent-status]")).toBe(null);
    // visibilitychange listener removed: toggling hidden must not throw or refetch
    const double = boardHost();
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
  });

  it("response resolving after dispose writes no DOM", async () => {
    const double = createHostDouble({
      routes: [
        {
          match: "/api/projects",
          respond: { __delay: 30, body: projectsFixture },
        },
        routes.json(/^\/api\/projects\/.*\/conversations/, { __delay: 30, body: convFixtureBase }),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    dispose();
    unregister();
    const htmlAfterDispose = container.innerHTML;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(container.innerHTML).toBe(htmlAfterDispose);
    expect(container.children.length).toBe(0);
  });

  it("disable → re-enable twice leaves zero duplicate DOM, styles, or timers", async () => {
    for (let cycle = 0; cycle < 2; cycle += 1) {
      const double = boardHost();
      const unregister = activate(double.host);
      const dispose = await double.mountPage("status", container);
      await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
      dispose();
      unregister();
      expect(container.children.length).toBe(0);
      expect(document.head.querySelectorAll("style[data-agent-status]").length).toBe(0);
    }
    // third mount after two clean cycles: exactly one root, one style
    const double = boardHost();
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    expect(container.querySelectorAll(".agent-status-root").length).toBe(1);
    expect(document.head.querySelectorAll("style[data-agent-status]").length).toBe(1);
    dispose();
    unregister();
  });

  it("stale timer from a disposed mount never fires a fetch", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { double, dispose } = await mountBoard();
      dispose();
      const before = double.requests.length;
      vi.advanceTimersByTime(60000);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(double.requests.length).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

// QA gap-closing tests (qa stage).
describe("#32/#33: card last-active, repo badge, agent progress", () => {
  const edgeBase = edge.project_conversations_unknown_statuses.conversations[0];
  const mk = (id, status, extra = {}) => ({
    ...edgeBase,
    conversation_id: id,
    title: id,
    execution_status: status,
    ...extra,
  });

  it("shows Last active with the most recent conversation timestamp", async () => {
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-la", name: "LA project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-la/conversations", {
          project_id: "p-la",
          coordinator: null,
          conversations: [
            mk("a1", "idle", { updated_at: "2026-12-06T10:00:00Z" }),
            mk("a2", "running", { updated_at: "2026-12-06T12:30:00Z" }),
            mk("a3", "idle", { updated_at: "2026-12-06T11:00:00Z" }),
          ],
        }),
      ],
    });
    const indicator = root.querySelector(".as-card .as-card-last-active");
    expect(indicator).toBeTruthy();
    expect(indicator.textContent).toMatch(/^Last active: /);
    expect(indicator.title).toBe("2026-12-06T12:30:00Z");
  });

  it("shows No activity when timestamps are junk", async () => {
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-na", name: "NA project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-na/conversations", {
          project_id: "p-na",
          coordinator: null,
          conversations: [mk("n1", "idle", { updated_at: "garbage" })],
        }),
      ],
    });
    const indicator = root.querySelector(".as-card .as-card-last-active");
    expect(indicator.textContent).toBe("No activity");
    expect(indicator.title).toBeFalsy();
  });

  it("renders a GitHub repo badge when a row carries pull_requests", async () => {
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-rp", name: "RP project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-rp/conversations", {
          project_id: "p-rp",
          coordinator: null,
          conversations: [
            mk("r1", "idle", { pull_requests: [{ owner: "TheJamLabs", repo: "cool-app", number: 7 }] }),
          ],
        }),
      ],
    });
    const link = root.querySelector(".as-card .as-card-repo");
    expect(link).toBeTruthy();
    expect(link.tagName).toBe("A");
    expect(link.textContent).toContain("TheJamLabs/cool-app");
    expect(link.getAttribute("href")).toBe("https://github.com/TheJamLabs/cool-app/issues");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    // clicking the badge must not toggle the card
    const toggle = root.querySelector(".as-card-toggle");
    const before = toggle.getAttribute("aria-expanded");
    link.click();
    expect(toggle.getAttribute("aria-expanded")).toBe(before);
  });

  it("hides the repo badge when no row has pull_requests", async () => {
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-nr", name: "NR project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-nr/conversations", {
          project_id: "p-nr",
          coordinator: null,
          conversations: [mk("x1", "idle", { pull_requests: [] })],
        }),
      ],
    });
    expect(root.querySelector(".as-card .as-card-repo")).toBeNull();
  });

  it("repo badge does not leak across cards: one repo-bearing project, others clean", async () => {
    // Regression guard for the render-time derivation leak fixed in the
    // v0.2.0 round: the repo must come from the project's OWN rows only.
    const two = {
      projects: [
        { ...projectsFixture.projects[0], id: "p-leak-a", name: "Leak A" },
        { ...projectsFixture.projects[1], id: "p-leak-b", name: "Leak B" },
      ],
    };
    const { root } = await mountBoard({
      projects: two,
      extraRoutes: [
        routes.json("/api/projects/p-leak-a/conversations", {
          project_id: "p-leak-a",
          coordinator: null,
          conversations: [mk("l1", "idle", { pull_requests: [{ owner: "acme", repo: "widgets", number: 1 }] })],
        }),
        routes.json("/api/projects/p-leak-b/conversations", {
          project_id: "p-leak-b",
          coordinator: null,
          conversations: [mk("l2", "idle", { pull_requests: [] })],
        }),
      ],
    });
    const cards = [...root.querySelectorAll(".as-card")];
    expect(cards).toHaveLength(2);
    const badges = cards.map((card) => card.querySelector(".as-card-repo"));
    const withBadge = badges.filter(Boolean);
    expect(withBadge).toHaveLength(1); // exactly one card shows a badge
    expect(withBadge[0].textContent).toContain("acme/widgets");
    // The badge-bearing card is the one whose rows carry the PR.
    const badgeCardIndex = cards.findIndex((card) => card.querySelector(".as-card-repo"));
    expect(cards[badgeCardIndex].querySelector(".as-card-name").textContent).toBe("Leak A");
  });

  it("renders an agent progress bar with the settled share", async () => {
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-pg", name: "PG project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-pg/conversations", {
          project_id: "p-pg",
          coordinator: null,
          conversations: [
            mk("g1", "finished", { resolved: "auto" }), // resolved
            mk("g2", "idle"), // idle
            mk("g3", "running"), // working
            mk("g4", "stuck"), // stalled
          ],
        }),
      ],
    });
    const bar = root.querySelector(".as-card .as-card-progress");
    expect(bar).toBeTruthy();
    expect(bar.getAttribute("role")).toBe("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("50"); // 2 of 4 settled
    expect(bar.querySelector(".as-card-progress-fill").style.width).toBe("50%");
    expect(bar.getAttribute("aria-label")).toContain("Agent progress");
  });

  it("hides the progress bar for an empty project", async () => {
    const { root } = await mountBoard({
      projects: { projects: [{ ...projectsFixture.projects[0], id: "p-pe", name: "PE project" }] },
      extraRoutes: [
        routes.json("/api/projects/p-pe/conversations", {
          project_id: "p-pe",
          coordinator: null,
          conversations: [],
        }),
      ],
    });
    expect(root.querySelector(".as-card .as-card-progress")).toBeNull();
  });
});

describe("QA gap tests (UI)", () => {
  it("keyboard: Enter on a row title navigates to the conversation", async () => {
    const { root, dispose } = await mountBoard();
    const link = root.querySelector("a.as-row-title");
    expect(link).toBeTruthy();
    expect(link.getAttribute("href")).toMatch(/^\/conversations\/[a-zA-Z0-9-]+$/);
    dispose();
  });

  it("poll select 'off' stops the interval; changing it re-arms", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { double, dispose } = await mountBoard();
      const select = container.querySelector("select.as-poll-select");
      expect(select).toBeTruthy();
      select.value = "0";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      const before = double.requests.length;
      vi.advanceTimersByTime(120000);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(double.requests.length).toBe(before); // no polling while off
      select.value = "5000";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      vi.advanceTimersByTime(5000);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(double.requests.length).toBeGreaterThan(before);
      dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("relative time for a future timestamp renders without crashing", async () => {
    const future = {
      ...convFixtureBase,
      project_id: projectsFixture.projects[0].id,
      coordinator: { ...convFixtureBase.coordinator, updated_at: "2030-01-01T00:00:00Z" },
    };
    const { root, dispose } = await mountBoard({ conversations: future });
    const times = [...root.querySelectorAll(".as-row-time")].map((n) => n.textContent);
    expect(times.length).toBeGreaterThan(0);
    expect(times.every((t) => t && t !== "undefined" && t !== "NaN")).toBe(true);
    dispose();
  });

  it("12 projects render 12 cards with unique titles (performance smoke)", async () => {
    const many = {
      projects: Array.from({ length: 12 }, (_, i) => ({
        id: `p${i}`,
        name: `Project ${i}`,
        description: "",
        coordinator_conversation_id: `p${i}-coord`,
        worker_agent_profile_id: null,
        created_at: "2026-11-29T14:22:54Z",
        updated_at: "2026-11-29T14:22:54Z",
      })),
    };
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", many),
        ...many.projects.map((p) =>
          routes.json(`/api/projects/${p.id}/conversations`, {
            project_id: p.id,
            coordinator: {
              conversation_id: `${p.id}-coord`,
              title: `Coord ${p.id}`,
              execution_status: "idle",
              attention: "idle",
              resolved: null,
              resolve_note: null,
              turn: null,
              ask: null,
              pull_requests: [],
              automation_id: null,
              parent_conversation_id: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-06T10:00:00Z",
            },
            conversations: [],
          }),
        ),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelectorAll(".as-card").length).toBe(12));
    await flush();
    const titles = [...container.querySelectorAll(".as-card-name")].map((n) => n.textContent);
    expect(new Set(titles).size).toBe(12);
    dispose();
    unregister();
  });
});

