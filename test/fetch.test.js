import { describe, it, expect } from "vitest";
import { __test } from "../extension.js";
import { createHostDouble, HttpError, loadFixture, queryOf, routes } from "./host-double.js";

const { fetchData } = __test;

const projectsFixture = loadFixture("projects.json");
const edge = loadFixture("edge-cases.json");

function projectsHost({ extraRoutes = [] } = {}) {
  // Every project gets its own conversations route (the real backend answers
  // per project); the shared fixture stands in for each project's members.
  // extraRoutes go first: the double matches first-wins, so an override
  // (e.g. a 500 for one project) beats the default route.
  const convFixture = loadFixture("project-conversations.json");
  const defaultRoutes = [
    routes.json("/api/projects", projectsFixture),
    ...extraRoutes,
    ...projectsFixture.projects.map((project) =>
      routes.json(`/api/projects/${project.id}/conversations`, {
        ...convFixture,
        project_id: project.id,
        conversations: convFixture.conversations.map((c) => ({
          ...c,
          conversation_id: `${project.id}-${c.conversation_id}`,
          parent_conversation_id:
            c.parent_conversation_id === convFixture.coordinator.conversation_id
              ? `${project.id}-${convFixture.coordinator.conversation_id}`
              : c.parent_conversation_id,
        })),
        coordinator: {
          ...convFixture.coordinator,
          conversation_id: `${project.id}-${convFixture.coordinator.conversation_id}`,
        },
      }),
    ),
  ];
  return createHostDouble({ routes: defaultRoutes });
}

describe("fetchData: mode detection (WL-09, R-03)", () => {
  it("200 on /api/projects → projects mode", async () => {
    const double = projectsHost();
    const result = await fetchData(double.host);
    expect(result.mode).toBe("projects");
    expect(result.projects).toHaveLength(projectsFixture.projects.length);
  });

  it("404 with a projects-flavoured detail → fallback mode, NOT an error (RA4)", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        routes.json(/^\/api\/conversations\/search/, edge.search_empty),
      ],
    });
    const result = await fetchData(double.host);
    expect(result.mode).toBe("fallback");
  });

  it("404 from a non-projects resource → error, not fallback", async () => {
    const double = createHostDouble({
      routes: [routes.httpError("/api/projects", 404, { detail: "Apps support is not available" })],
    });
    await expect(fetchData(double.host)).rejects.toThrow(/projects API unavailable/);
  });

  it("network failure on the probe → error propagates", async () => {
    const double = createHostDouble({ routes: [routes.networkError("/api/projects")] });
    await expect(fetchData(double.host)).rejects.toThrow();
  });

  it("500 on the probe → error propagates", async () => {
    const double = createHostDouble({ routes: [routes.httpError("/api/projects", 500, { detail: "boom" })] });
    await expect(fetchData(double.host)).rejects.toThrow();
  });

  it("requests are root-relative GETs with no origin construction", async () => {
    const double = projectsHost();
    await fetchData(double.host);
    expect(double.requests.length).toBeGreaterThan(0);
    for (const request of double.requests) {
      expect(request.method).toBe("GET");
      expect(request.path.startsWith("/api/")).toBe(true);
      expect(request.path).not.toMatch(/https?:\/\//);
      expect(request.path).not.toMatch(/localhost/);
    }
  });
});

describe("fetchData: fallback pagination (WL-10, R-05)", () => {
  function fallbackHost(searchRoutes) {
    return createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        ...searchRoutes,
      ],
    });
  }

  it("requests limit=100 & sort_order=UPDATED_AT_DESC, follows next_page_id", async () => {
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, edge.search_page_1)]);
    // page 1's next_page_id points at "pg-a"; supply page 2 as well.
    const double2 = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => {
            const q = queryOf(request);
            return q.page_id === "pg-a" ? edge.search_page_2 : edge.search_page_1;
          },
        },
      ],
    });
    const result = await fetchData(double2.host);
    expect(result.mode).toBe("fallback");

    const first = queryOf(double2.requests.find((r) => r.pathname === "/api/conversations/search"));
    expect(first.limit).toBe("100");
    expect(first.sort_order).toBe("UPDATED_AT_DESC");
    expect(first.page_id).toBeUndefined();
    const second = queryOf(double2.requests.filter((r) => r.pathname === "/api/conversations/search")[1]);
    expect(second.page_id).toBe("pg-a");
    expect(double2.requests.filter((r) => r.pathname === "/api/conversations/search")).toHaveLength(2);
  });

  it("B2 mandatory test: two-page fixture with one overlapping item → exact counts, no double counting", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => (queryOf(request).page_id === "pg-a" ? edge.search_page_2 : edge.search_page_1),
        },
      ],
    });
    const result = await fetchData(double.host);

    // Unique conversations: pg-a, pg-b, pg-c, pg-d, pg-e, pg-f, pg-g = 7
    expect(result.uniqueCount).toBe(7);
    const all = [...result.projects.flatMap((p) => p.members), ...result.unassigned];
    const ids = all.map((row) => row.id);
    expect(new Set(ids).size).toBe(7);
    expect(ids.filter((id) => id === "pg-a")).toHaveLength(1);

    const counts = {};
    for (const row of all) counts[row.bucket] = (counts[row.bucket] ?? 0) + 1;
    // pg-a running→working, pg-b asking→needs_you, pg-c stuck→stalled,
    // pg-d error→stalled, pg-e/f/g finished+asking→needs_you (pg-f: turn tag
    // alone is enough; blank ask just renders no ask text)
    expect(counts).toEqual({ working: 1, needs_you: 4, stalled: 2 });
  });

  it("groups by tags.project; untagged → Unassigned pseudo-card", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => (queryOf(request).page_id === "pg-a" ? edge.search_page_2 : edge.search_page_1),
        },
      ],
    });
    const result = await fetchData(double.host);
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]).toMatchObject({ id: "proj-paginated", name: "proj-paginated", isFallbackCard: true });
    expect(result.projects[0].members.map((m) => m.id)).toEqual(["pg-a", "pg-b", "pg-d", "pg-e", "pg-f", "pg-g"]);
    expect(result.unassigned.map((m) => m.id)).toEqual(["pg-c"]); // no project tag
  });

  it("B1 mandatory test: fallback needs-you row carries the ask text", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        routes.json(/^\/api\/conversations\/search/, edge.search_page_1),
      ],
    });
    const result = await fetchData(double.host);
    const pgB = result.projects[0].members.find((m) => m.id === "pg-b");
    expect(pgB.bucket).toBe("needs_you");
    expect(pgB.ask).toBe("Which database should I use for the export feature?");
  });

  it("broken_items are counted (RA2)", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => (queryOf(request).page_id === "pg-a" ? edge.search_page_2 : edge.search_page_1),
        },
      ],
    });
    const result = await fetchData(double.host);
    expect(result.brokenCount).toBe(2);
  });

  it("truncation at the 10-page cap: notice value is the unique count (L2)", async () => {
    // 12 pages of 100 unique items each; cap must stop at 10 pages / 1000.
    const pages = Array.from({ length: 12 }, (_, page) => ({
      items: Array.from({ length: 100 }, (_, i) => ({
        id: `p${page}-c${i}`,
        title: `t${page}-${i}`,
        execution_status: "idle",
        updated_at: "2026-12-06T12:00:00Z",
        tags: { project: "proj-big" },
      })),
      next_page_id: page < 11 ? `cursor-${page + 1}` : null,
      broken_items: [],
    }));
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => {
            const q = queryOf(request);
            const index = q.page_id ? Number(q.page_id.split("-")[1]) : 0;
            return pages[index];
          },
        },
      ],
    });
    const result = await fetchData(double.host);
    expect(result.truncated).toBe(true);
    expect(result.uniqueCount).toBe(1000);
    // 1 probe + 10 search pages (cap), no 11th page fetched.
    expect(double.requests.filter((r) => r.pathname === "/api/conversations/search")).toHaveLength(10);
  });

  it("no truncation flag when pagination completes naturally", async () => {
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Project not found" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => (queryOf(request).page_id === "pg-a" ? edge.search_page_2 : edge.search_page_1),
        },
      ],
    });
    const result = await fetchData(double.host);
    expect(result.truncated).toBe(false);
  });

  it("empty search → zero rows, empty state inputs", async () => {
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, edge.search_empty)]);
    const result = await fetchData(double.host);
    expect(result.projects).toEqual([]);
    expect(result.unassigned).toEqual([]);
    expect(result.uniqueCount).toBe(0);
  });

  it("tolerates a body with no items key at all", async () => {
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, edge.search_missing_keys)]);
    const result = await fetchData(double.host);
    expect(result.uniqueCount).toBe(0);
    expect(result.truncated).toBe(false);
  });
});
describe("fetchData: projects mode (WL-09, R-04)", () => {
  it("fans out per-project requests with exact root-relative paths", async () => {
    const double = projectsHost();
    await fetchData(double.host);
    const paths = double.requests.map((r) => r.pathname);
    expect(paths).toContain("/api/projects");
    for (const project of projectsFixture.projects) {
      expect(paths).toContain(`/api/projects/${project.id}/conversations`);
    }
  });

  it("RA7 mandatory test: coordinator id present in both keys → counted exactly once", async () => {
    const body = edge.project_conversations_coordinator_in_both;
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", { projects: [{ id: body.project_id, name: "ProjDup", description: "" }] }),
        routes.json(`/api/projects/${body.project_id}/conversations`, body),
      ],
    });
    const result = await fetchData(double.host);
    const project = result.projects[0];
    const allRows = [...(project.coordinator ? [project.coordinator] : []), ...project.members];
    const ids = allRows.map((row) => row.id);
    expect(ids).toContain("coord-1");
    expect(new Set(ids).size).toBe(ids.length); // no duplicates
    expect(project.coordinator).toBe(null); // deduped: member copy wins, not flagged
    expect(project.members.map((m) => m.id).sort()).toEqual(["coord-1", "member-1"]);
  });

  it("coordinator row is flagged and counted when not in conversations[] (L3)", async () => {
    const double = projectsHost();
    const result = await fetchData(double.host);
    const project = result.projects[0];
    const coordId = `${projectsFixture.projects[0].id}-${loadFixture("project-conversations.json").coordinator.conversation_id}`;
    expect(project.coordinator).toMatchObject({ id: coordId, isCoordinator: true });
    expect(project.members.map((m) => m.id)).not.toContain(project.coordinator.id);
  });

  it("one project failing degrades only that card", async () => {
    const failingId = projectsFixture.projects[1].id;
    const double = projectsHost({
      extraRoutes: [routes.httpError(`/api/projects/${failingId}/conversations`, 500, { detail: "boom" })],
    });
    const result = await fetchData(double.host);
    const failed = result.projects.find((p) => p.id === failingId);
    const ok = result.projects.find((p) => p.id !== failingId);
    expect(failed.error).toBeTruthy();
    expect(failed.members).toEqual([]);
    expect(ok.error).toBe(null);
    expect(ok.members.length).toBeGreaterThan(0);
  });

  it("unknown statuses normalize without crashing (starting/init/teleported/missing)", async () => {
    const body = edge.project_conversations_unknown_statuses;
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", { projects: [{ id: body.project_id, name: "U", description: "" }] }),
        routes.json(`/api/projects/${body.project_id}/conversations`, body),
      ],
    });
    const result = await fetchData(double.host);
    const buckets = result.projects[0].members.map((m) => m.bucket);
    expect(buckets).toEqual(["working", "working", "other", "other", "other"]);
  });

  it("malformed projects entries are dropped before fan-out", async () => {
    const double = createHostDouble({
      routes: [routes.json("/api/projects", edge.projects_malformed)],
    });
    const result = await fetchData(double.host);
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0].id).toBe("ok-1");
    expect(double.requests.filter((r) => r.pathname.includes("/conversations"))).toHaveLength(1);
  });
});

// QA gap-closing tests (qa stage). Shapes verified against the live
// agent-server 1.64.1 stack in this environment on 2026-12-06.
describe("QA gap tests (fetch layer)", () => {
  function fallbackHost(searchRoutes) {
    return createHostDouble({
      routes: [routes.httpError("/api/projects", 404, { detail: "Projects are turned off" }), ...searchRoutes],
    });
  }

  it("real server detail 'Projects are turned off' selects fallback mode", async () => {
    // The 1.64.1 server raises NotFound(PROJECTS_OFF_DETAIL) with the exact
    // detail "Projects are turned off" (sdk/conversation/types.py:33).
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, edge.search_empty)]);
    const result = await fetchData(double.host);
    expect(result.mode).toBe("fallback");
  });

  it("404 with no body/detail at all still selects fallback mode", async () => {
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, edge.search_empty)]);
    double.host.agentServer; // no-op
    const double2 = createHostDouble({
      routes: [
        { match: "/api/projects", respond: () => { throw new HttpError(404, null); } },
        routes.json(/^\/api\/conversations\/search/, edge.search_empty),
      ],
    });
    const result = await fetchData(double2.host);
    expect(result.mode).toBe("fallback");
  });

  it("404 with a non-string detail still selects fallback mode (tolerant)", async () => {
    const double = createHostDouble({
      routes: [
        { match: "/api/projects", respond: () => { throw new HttpError(404, { detail: { code: "off" } }); } },
        routes.json(/^\/api\/conversations\/search/, edge.search_empty),
      ],
    });
    const result = await fetchData(double.host);
    expect(result.mode).toBe("fallback");
  });

  it("server never repeats the coordinator in conversations[] — coordinator flagged exactly once", async () => {
    // Live 1.64.1 projects_router.py:702-709: the coordinator is moved out of
    // the members list, so the realistic shape has it ONLY under `coordinator`.
    const liveShape = {
      project_id: "proj-live",
      coordinator: {
        conversation_id: "coord-live",
        title: "Live coordinator",
        execution_status: "finished",
        attention: "asking",
        resolved: null,
        resolve_note: null,
        turn: "asking",
        ask: "How should we handle the stalled worker?",
        pull_requests: [],
        automation_id: null,
        parent_conversation_id: null,
        created_at: "2026-11-29T14:22:54Z",
        updated_at: "2026-12-06T10:00:00Z",
      },
      conversations: [
        {
          conversation_id: "member-live",
          title: "Live member",
          execution_status: "running",
          attention: "working",
          resolved: null,
          resolve_note: null,
          turn: null,
          ask: null,
          pull_requests: [],
          automation_id: null,
          parent_conversation_id: "coord-live",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-06T11:00:00Z",
        },
      ],
    };
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", { projects: [{ id: "proj-live", name: "Live", description: "" }] }),
        routes.json("/api/projects/proj-live/conversations", liveShape),
      ],
    });
    const result = await fetchData(double.host);
    const project = result.projects[0];
    expect(project.coordinator).toMatchObject({ id: "coord-live", isCoordinator: true });
    expect(project.members.map((m) => m.id)).toEqual(["member-live"]);
    const allRows = [project.coordinator, ...project.members];
    expect(new Set(allRows.map((r) => r.id)).size).toBe(2);
    expect(project.coordinator.bucket).toBe("needs_you"); // finished+asking+ask
    expect(project.coordinator.ask).toBe("How should we handle the stalled worker?");
  });

  it("duplicate ids WITHIN conversations[] are counted once (member dedupe)", async () => {
    const body = edge.project_conversations_coordinator_in_both;
    const dupBody = {
      ...body,
      conversations: [...body.conversations, body.conversations[1]], // member-1 twice
    };
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", { projects: [{ id: dupBody.project_id, name: "Dup", description: "" }] }),
        routes.json(`/api/projects/${dupBody.project_id}/conversations`, dupBody),
      ],
    });
    const result = await fetchData(double.host);
    expect(result.projects[0].members.map((m) => m.id)).toEqual(["coord-1", "member-1"]);
  });

  it("search items missing ids are dropped and never counted", async () => {
    const body = {
      items: [
        { id: "ok-1", execution_status: "idle", tags: {} },
        { title: "no id", execution_status: "idle", tags: {} },
        null,
        "junk",
      ],
      next_page_id: null,
      broken_items: [],
    };
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, body)]);
    const result = await fetchData(double.host);
    expect(result.uniqueCount).toBe(1);
    expect(result.unassigned.map((r) => r.id)).toEqual(["ok-1"]);
  });

  it("broken_items accumulate across pages", async () => {
    const page1 = { ...edge.search_page_1, broken_items: [{ raw: "b1", error: "e" }] };
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Projects are turned off" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => (queryOf(request).page_id === "pg-a" ? edge.search_page_2 : page1),
        },
      ],
    });
    const result = await fetchData(double.host);
    expect(result.brokenCount).toBe(3); // 1 on page 1 + 2 on page 2
  });

  it("non-string next_page_id terminates pagination (defensive)", async () => {
    const body = { ...edge.search_empty, next_page_id: 42 };
    const double = fallbackHost([routes.json(/^\/api\/conversations\/search/, body)]);
    const result = await fetchData(double.host);
    expect(double.requests.filter((r) => r.pathname === "/api/conversations/search")).toHaveLength(1);
    expect(result.truncated).toBe(false);
  });

  it("1,000-unique cap hit before the page cap sets truncated with the unique count", async () => {
    // 11 pages: 10 × 100 unique + page 11 pushes past 1,000 → truncated at
    // the unique cap, not the page cap.
    const pages = Array.from({ length: 11 }, (_, page) => ({
      items: Array.from({ length: 100 }, (_, i) => ({
        id: `q${page}-c${i}`,
        execution_status: "idle",
        updated_at: "2026-12-06T12:00:00Z",
        tags: { project: "proj-cap" },
      })),
      next_page_id: page < 10 ? `cur-${page + 1}` : null,
      broken_items: [],
    }));
    const double = createHostDouble({
      routes: [
        routes.httpError("/api/projects", 404, { detail: "Projects are turned off" }),
        {
          match: /^\/api\/conversations\/search/,
          respond: (request) => {
            const q = queryOf(request);
            const index = q.page_id ? Number(q.page_id.split("-")[1]) : 0;
            return pages[index];
          },
        },
      ],
    });
    const result = await fetchData(double.host);
    expect(result.truncated).toBe(true);
    expect(result.uniqueCount).toBe(1000);
    expect(double.requests.filter((r) => r.pathname === "/api/conversations/search")).toHaveLength(10);
  });

  it("project ids with URL-unsafe characters are encoded in request paths", async () => {
    const weirdId = "proj with spaces/../etc";
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", { projects: [{ id: weirdId, name: "Weird", description: "" }] }),
        routes.json(/^\/api\/projects\//, { project_id: weirdId, coordinator: null, conversations: [] }),
      ],
    });
    await fetchData(double.host);
    const convRequest = double.requests.find((r) => r.pathname.includes("/conversations"));
    expect(convRequest.path).toBe(`/api/projects/${encodeURIComponent(weirdId)}/conversations`);
    expect(convRequest.path).not.toContain("../");
  });
});
