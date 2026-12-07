import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { activate, __test } from "../extension.js";
import { createHostDouble, loadFixture, routes } from "./host-double.js";

const { filterSortRows, filterSortProjects, CARD_SORT_CHOICES, DEFAULT_CARD_SORT } = __test;

const projectsFixture = loadFixture("projects.json");
const convFixtureBase = loadFixture("project-conversations.json");

function boardHost(options = {}) {
  const base = convFixtureBase;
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
      routes.json("/api/projects", options.projects ?? projectsFixture),
      ...projectRoutes,
      ...(options.extraRoutes ?? []),
    ],
    ...options.hostOptions,
  });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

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
  const mountContainer = options?.container ?? container;
  const unregister = activate(double.host);
  const dispose = await double.mountPage("status", mountContainer);
  await vi.waitFor(() => expect(mountContainer.querySelector(".as-card")).toBeTruthy());
  await flush();
  await flush();
  return { double, dispose, unregister, root: mountContainer.querySelector(".agent-status-root") };
}

function row(id, { bucket = "idle", title = `Row ${id}`, updatedAt = "2026-12-01T12:00:00Z" } = {}) {
  return { id, title, bucket, updatedAt };
}

function project(id, name, rows, extra = {}) {
  const coordinator = rows.find((r) => r.isCoordinator) ?? null;
  const members = rows.filter((r) => r !== coordinator);
  return {
    id,
    name,
    description: "",
    coordinator,
    members,
    rows,
    matchedRows: null,
    error: null,
    ...extra,
  };
}

const names = (sorted) => sorted.map((p) => p.name);

describe("#34: filterSortRows (pure)", () => {
  it("no filter returns every row, severity first then most recent", () => {
    const rows = [
      row("a", { bucket: "idle", updatedAt: "2026-12-01T10:00:00Z" }),
      row("b", { bucket: "needs_you", updatedAt: "2026-12-01T08:00:00Z" }),
      row("c", { bucket: "needs_you", updatedAt: "2026-12-01T09:00:00Z" }),
      row("d", { bucket: "stalled", updatedAt: "2026-12-01T07:00:00Z" }),
    ];
    const out = filterSortRows(rows, {});
    expect(out.map((r) => r.id)).toEqual(["c", "b", "d", "a"]);
  });

  it("rows with no valid timestamp sort last within their severity", () => {
    const rows = [
      row("a", { bucket: "working", updatedAt: null }),
      row("b", { bucket: "working", updatedAt: "2026-12-01T10:00:00Z" }),
    ];
    expect(filterSortRows(rows, {}).map((r) => r.id)).toEqual(["b", "a"]);
  });

  it("bucket filter keeps only that bucket", () => {
    const rows = [row("a", { bucket: "needs_you" }), row("b", { bucket: "idle" })];
    expect(filterSortRows(rows, { bucket: "needs_you" }).map((r) => r.id)).toEqual(["a"]);
  });

  it("query is a case-insensitive title substring", () => {
    const rows = [
      row("a", { title: "Ship the Dashboard" }),
      row("b", { title: "docs update" }),
    ];
    expect(filterSortRows(rows, { query: "DASH" }).map((r) => r.id)).toEqual(["a"]);
  });

  it("bucket and query combine (AND)", () => {
    const rows = [
      row("a", { bucket: "needs_you", title: "alpha" }),
      row("b", { bucket: "idle", title: "alpha" }),
    ];
    const out = filterSortRows(rows, { bucket: "needs_you", query: "alpha" });
    expect(out.map((r) => r.id)).toEqual(["a"]);
  });

  it("input array is not mutated", () => {
    const rows = [row("a", { bucket: "idle" }), row("b", { bucket: "needs_you" })];
    const before = rows.map((r) => r.id);
    filterSortRows(rows, {});
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});

describe("#34: filterSortProjects (pure)", () => {
  const pA = project("pa", "Alpha", [row("1", { bucket: "idle", title: "one" })]);
  const pB = project("pb", "Beta", [row("2", { bucket: "needs_you", title: "two" })]);
  const pC = project("pc", "Gamma", [row("3", { bucket: "idle", title: "three" })]);

  it("no filter keeps every project", () => {
    expect(filterSortProjects([pA, pB, pC], {})).toHaveLength(3);
  });

  it("drops projects with no matching rows or name match", () => {
    const out = filterSortProjects([pA, pB, pC], { bucket: "needs_you" });
    expect(names(out)).toEqual(["Beta"]);
  });

  it("name match keeps a project even without row matches", () => {
    const out = filterSortProjects([pA, pB], { query: "gam" });
    expect(out).toHaveLength(0);
    const out2 = filterSortProjects([pA, pB], { query: "alp" });
    expect(names(out2)).toEqual(["Alpha"]);
  });

  it("row-title match keeps a project even under a bucket filter", () => {
    const out = filterSortProjects([pA, pB], { bucket: "needs_you", query: "one" });
    expect(names(out)).toEqual(["Alpha"]);
  });

  it("error projects always stay visible, even under a filter", () => {
    const broken = project("px", "Broken", [], { error: "500" });
    const out = filterSortProjects([pA, broken], { bucket: "needs_you" });
    expect(names(out)).toEqual(["Broken"]);
  });

  it("row-less projects survive without a filter but drop under one", () => {
    const empty = project("pe", "Empty", []);
    expect(filterSortProjects([pA, empty], {}).map((p) => p.name)).toContain("Empty");
    expect(filterSortProjects([pA, empty], { bucket: "idle" }).map((p) => p.name)).not.toContain("Empty");
  });

  it("matchedRows carries only matching rows; rows stays complete", () => {
    const mixed = project("pm", "Mixed", [
      row("m1", { bucket: "needs_you", title: "keep" }),
      row("m2", { bucket: "idle", title: "drop" }),
    ]);
    const [entry] = filterSortProjects([mixed], { bucket: "needs_you" });
    expect(entry.matchedRows.map((r) => r.id)).toEqual(["m1"]);
    expect(entry.rows).toHaveLength(2);
  });

  it("sort=needs_first puts needs-you projects ahead", () => {
    const out = filterSortProjects([pA, pB], { sort: "needs_first" });
    expect(names(out)).toEqual(["Beta", "Alpha"]);
  });

  it("sort=name is A–Z regardless of input order", () => {
    const out = filterSortProjects([pC, pA, pB], { sort: "name" });
    expect(names(out)).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("sort=last_active uses the newest row timestamp", () => {
    const old = project("po", "Older", [row("o", { updatedAt: "2026-11-01T10:00:00Z" })]);
    const fresh = project("pf", "Fresher", [row("f", { updatedAt: "2026-12-05T10:00:00Z" })]);
    expect(names(filterSortProjects([old, fresh], { sort: "last_active" }))).toEqual(["Fresher", "Older"]);
  });

  it("unassigned pseudo-project sorts last in every rule", () => {
    const unassigned = project("unassigned", "Unassigned", [row("u", { bucket: "needs_you" })]);
    for (const choice of CARD_SORT_CHOICES) {
      const out = filterSortProjects([unassigned, pA], { sort: choice.value });
      expect(out[out.length - 1].id).toBe("unassigned");
    }
  });

  it("DEFAULT_CARD_SORT is needs_first", () => {
    expect(DEFAULT_CARD_SORT).toBe("needs_first");
  });
});

describe("#34: UI — filter bar, indicator, clear, persistence", () => {
  it("renders status filter, title search and card-sort controls", async () => {
    const { root } = await mountBoard();
    expect(root.querySelector(".as-filter-select[aria-label='Filter by status']")).toBeTruthy();
    expect(root.querySelector(".as-search-input")).toBeTruthy();
    expect(root.querySelector(".as-filter-select[aria-label='Sort project cards']")).toBeTruthy();
    const bar = root.querySelector('.as-filter-bar[aria-label="Filter and sort"]');
    expect(bar).toBeTruthy();
  });

  it("status filter shows only matching conversations", async () => {
    const { root } = await mountBoard();
    const select = root.querySelector(".as-filter-select[aria-label='Filter by status']");
    select.value = "working";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    // Cards are auto-expanded while a filter is active, so every visible
    // row title must be a running conversation from the fixture.
    const titles = [...root.querySelectorAll("a.as-row-title")].map((a) => a.textContent);
    expect(titles.length).toBeGreaterThan(0);
    const running = convFixtureBase.conversations.filter((c) => c.execution_status === "running");
    for (const title of titles) {
      expect(running.some((c) => c.title === title.replace(" (coordinator)", ""))).toBe(true);
    }
    // Summary counts still reflect ALL rows, not the filtered view.
    const totalChip = root.querySelector('.as-summary .as-chip');
    expect(totalChip.textContent).not.toBe(String(titles.length));
  });

  it("search matches titles case-insensitively", async () => {
    const { root } = await mountBoard();
    const input = root.querySelector(".as-search-input");
    const firstTitle = root.querySelector("a.as-row-title").textContent.replace(" (coordinator)", "");
    input.value = firstTitle.slice(0, 5).toUpperCase();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    const visible = [...root.querySelectorAll("a.as-row-title")].map((a) => a.textContent);
    expect(visible.length).toBeGreaterThan(0);
    for (const title of visible) expect(title.toLowerCase()).toContain(firstTitle.slice(0, 5).toLowerCase());
  });

  it("filter indicator appears with description and clear button resets everything", async () => {
    const { root } = await mountBoard();
    const select = root.querySelector(".as-filter-select[aria-label='Filter by status']");
    select.value = "working";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    const indicator = root.querySelector(".as-filter-indicator");
    expect(indicator.hidden).toBe(false);
    expect(indicator.textContent).toMatch(/status: Working/i);
    const clear = root.querySelector(".as-filter-clear");
    expect(clear.hidden).toBe(false);
    clear.click();
    await flush();
    expect(root.querySelector(".as-filter-indicator").hidden).toBe(true);
    expect(root.querySelector(".as-filter-select[aria-label='Filter by status']").value).toBe("all");
    expect(root.querySelectorAll("a.as-row-title").length).toBeGreaterThan(1);
  });

  it("no-match filter shows the empty-filter panel with its own clear button", async () => {
    const { root } = await mountBoard();
    const input = root.querySelector(".as-search-input");
    input.value = "zzz-no-such-title";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(root.querySelector(".as-empty-filter")).toBeTruthy();
    const clear = root.querySelector(".as-empty-filter .as-filter-clear");
    clear.click();
    await flush();
    expect(root.querySelector(".as-empty-filter")).toBe(null);
    expect(root.querySelectorAll(".as-card").length).toBe(projectsFixture.projects.length);
  });

  it("filter, search and sort persist per backend and restore on remount", async () => {
    const first = await mountBoard();
    const select = first.root.querySelector(".as-filter-select[aria-label='Filter by status']");
    select.value = "working";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const sort = first.root.querySelector(".as-filter-select[aria-label='Sort project cards']");
    sort.value = "name";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    const input = first.root.querySelector(".as-search-input");
    input.value = "r1";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    first.dispose();
    first.unregister();

    // The restored view may legitimately be empty; the controls must
    // still restore their values.
    const secondContainer = document.createElement("div");
    document.body.append(secondContainer);
    const second = await mountBoard({ container: secondContainer });
    expect(second.root.querySelector(".as-filter-select[aria-label='Filter by status']").value).toBe("working");
    expect(second.root.querySelector(".as-filter-select[aria-label='Sort project cards']").value).toBe("name");
    expect(second.root.querySelector(".as-search-input").value).toBe("r1");
    expect(second.root.querySelector(".as-filter-indicator").hidden).toBe(false);
    second.dispose();
    second.unregister();
    secondContainer.remove();
  });

  it("card sort reorders project cards", async () => {
    const { root } = await mountBoard();
    const sort = root.querySelector(".as-filter-select[aria-label='Sort project cards']");
    sort.value = "name";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    const shown = [...root.querySelectorAll(".as-card-name")].map((h) => h.textContent);
    const sorted = [...shown].sort((a, b) => a.localeCompare(b));
    expect(shown).toEqual(sorted);
  });
});

// QA gap-closing tests (v0.3.0 pass).
describe("#34 QA gaps: junk storage, chip toggles, Other option, late responses", () => {
  it("junk localStorage values fall back to defaults without crashing", async () => {
    window.localStorage.setItem("agent-status::v1::test-backend::filter", "not-a-bucket");
    window.localStorage.setItem("agent-status::v1::test-backend::sort", "chaotic");
    window.localStorage.setItem("agent-status::v1::test-backend::search", "   ");
    const { root } = await mountBoard();
    expect(root.querySelector(".as-filter-select[aria-label='Filter by status']").value).toBe("all");
    expect(root.querySelector(".as-filter-select[aria-label='Sort project cards']").value).toBe(
      DEFAULT_CARD_SORT,
    );
    expect(root.querySelector(".as-search-input").value).toBe("   ");
    // A whitespace-only search is not an active filter.
    expect(root.querySelector(".as-filter-indicator").hidden).toBe(true);
    expect(root.querySelectorAll(".as-card").length).toBe(projectsFixture.projects.length);
  });

  it("whitespace-only search does not activate filtering", async () => {
    const { root } = await mountBoard();
    const input = root.querySelector(".as-search-input");
    input.value = "   ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flush();
    expect(root.querySelector(".as-filter-indicator").hidden).toBe(true);
    expect(root.querySelector(".as-empty-filter")).toBeNull();
    expect(root.querySelectorAll(".as-card").length).toBe(projectsFixture.projects.length);
  });

  it("summary chips toggle the bucket filter and sync the status select", async () => {
    const { root } = await mountBoard();
    const chip = [...root.querySelectorAll(".as-summary .as-chip")].find((c) =>
      c.getAttribute("aria-label")?.startsWith("Filter by Working"),
    );
    expect(chip).toBeTruthy();
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    chip.click();
    await flush();
    const after = [...root.querySelectorAll(".as-summary .as-chip")].find((c) =>
      c.getAttribute("aria-label")?.startsWith("Filter by Working"),
    );
    expect(after.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector(".as-filter-select[aria-label='Filter by status']").value).toBe("working");
    // Clicking the same chip again clears the filter.
    after.click();
    await flush();
    const cleared = [...root.querySelectorAll(".as-summary .as-chip")].find((c) =>
      c.getAttribute("aria-label")?.startsWith("Filter by Working"),
    );
    expect(cleared.getAttribute("aria-pressed")).toBe("false");
    expect(root.querySelector(".as-filter-select[aria-label='Filter by status']").value).toBe("all");
  });

  it("Other option is absent at zero, present when Other is non-zero, and a vanished Other resets to all", async () => {
    // Fixture has no broken_items → no Other chip and no Other option.
    const first = await mountBoard();
    expect(
      first.root.querySelector(".as-filter-select[aria-label='Filter by status'] option[value='other']"),
    ).toBeNull();
    first.dispose();
    first.unregister();

    const container2 = document.createElement("div");
    document.body.append(container2);
    const second = await mountBoard({
      container: container2,
      conversationsFn: () => ({
        ...convFixtureBase,
        project_id: convFixtureBase.project_id,
        conversations: convFixtureBase.conversations.map((c, i) => ({
          ...c,
          conversation_id: `${convFixtureBase.project_id}-${c.conversation_id}`,
          execution_status: i === 0 ? "deleting" : c.execution_status,
        })),
        coordinator: {
          ...convFixtureBase.coordinator,
          conversation_id: `${convFixtureBase.project_id}-${convFixtureBase.coordinator.conversation_id}`,
        },
      }),
    });
    const otherOption = second.root.querySelector(
      ".as-filter-select[aria-label='Filter by status'] option[value='other']",
    );
    expect(otherOption).toBeTruthy();
    // Selecting Other, then making the bucket vanish again, resets to "all".
    const select = second.root.querySelector(".as-filter-select[aria-label='Filter by status']");
    select.value = "other";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(select.value).toBe("other");
    second.dispose();
    second.unregister();
    container2.remove();

    const container3 = document.createElement("div");
    document.body.append(container3);
    const third = await mountBoard({ container: container3 });
    expect(third.root.querySelector(".as-filter-select[aria-label='Filter by status']").value).toBe("all");
    third.dispose();
    third.unregister();
    container3.remove();
  });

  it("late async response after a filter change does not clobber filter state", async () => {
    // First fetch is slow; the user sets a filter while it is in flight.
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        ...projectsFixture.projects.map((p) =>
          routes.delayed(`/api/projects/${p.id}/conversations`, {
            ...convFixtureBase,
            project_id: p.id,
            conversations: convFixtureBase.conversations.map((c) => ({
              ...c,
              conversation_id: `${p.id}-${c.conversation_id}`,
              parent_conversation_id:
                c.parent_conversation_id === convFixtureBase.coordinator.conversation_id
                  ? `${p.id}-${convFixtureBase.coordinator.conversation_id}`
                  : c.parent_conversation_id,
            })),
            coordinator: {
              ...convFixtureBase.coordinator,
              conversation_id: `${p.id}-${convFixtureBase.coordinator.conversation_id}`,
            },
          }, 40),
        ),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    const root = container.querySelector(".agent-status-root");
    // Filter while the initial fetch is still in flight.
    const select = root.querySelector(".as-filter-select[aria-label='Filter by status']");
    select.value = "working";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 120)); // let the slow fetch land
    expect(select.value).toBe("working");
    expect(root.querySelector(".as-filter-indicator").hidden).toBe(false);
    // And the rendered rows obey the filter.
    const titles = [...root.querySelectorAll("a.as-row-title")].map((a) => a.textContent);
    expect(titles.length).toBeGreaterThan(0);
    const running = convFixtureBase.conversations.filter((c) => c.execution_status === "running");
    for (const title of titles) {
      expect(running.some((c) => c.title === title.replace(" (coordinator)", ""))).toBe(true);
    }
    dispose();
    unregister();
  });

  it("fallback mode: filter works and unassigned card sorts last", async () => {
    const searchBody = {
      items: convFixtureBase.conversations.map((c) => ({
        id: c.conversation_id,
        title: c.title,
        execution_status: c.execution_status,
        created_at: c.created_at,
        updated_at: c.updated_at,
        tags: {},
        parent_conversation_id: null,
        sub_conversation_ids: [],
      })),
      broken_items: 0,
      next_page_id: null,
    };
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        routes.json(/^\/api\/conversations\/search/, searchBody),
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flush();
    await flush();
    const root = container.querySelector(".agent-status-root");
    // Fallback: one Unassigned card, no filter active.
    expect(root.querySelectorAll(".as-card")).toHaveLength(1);
    expect(root.querySelector(".as-card-name").textContent).toBe("Unassigned");
    // Apply a status filter that matches nothing in the fixture rows.
    const select = root.querySelector(".as-filter-select[aria-label='Filter by status']");
    select.value = "stalled";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    // Fixture rows: none stalled → empty-filter panel.
    expect(root.querySelector(".as-empty-filter")).toBeTruthy();
    const clear = root.querySelector(".as-empty-filter .as-filter-clear");
    clear.click();
    await flush();
    expect(root.querySelector(".as-card-name").textContent).toBe("Unassigned");
    dispose();
    unregister();
  });
});