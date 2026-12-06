import { describe, it, expect } from "vitest";
import { __test } from "../extension.js";
import { createHostDouble, loadFixture, queryOf, routes } from "./host-double.js";

const { fetchData } = __test;

const projectsFixture = loadFixture("projects.json");
const edge = loadFixture("edge-cases.json");

function projectsHost({ extraRoutes = [] } = {}) {
  const firstProject = projectsFixture.projects[0];
  const defaultRoutes = [
    routes.json("/api/projects", projectsFixture),
    routes.json(`/api/projects/${firstProject.id}/conversations`, loadFixture("project-conversations.json")),
    ...extraRoutes,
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
    expect(project.coordinator).toMatchObject({ id: "b0c2ca4195fb4174a83cf2294449c7b1", isCoordinator: true });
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