// #35 — resume/restart of stopped conversations: the app's only write path.
// Covers the request shape, the stopped-only guard, per-conversation debounce,
// silent failure, the opt-in auto-recover toggle (default off, persisted),
// and the max-5-per-tick guardrail.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { activate, __test } from "../extension.js";
import { createHostDouble, loadFixture, routes, HttpError } from "./host-double.js";

const projectsFixture = loadFixture("projects.json");
const convFixtureBase = loadFixture("project-conversations.json");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const flushMany = async (n = 6) => {
  for (let i = 0; i < n; i += 1) await flush();
};

function stoppedBody(projectId, stoppedCount) {
  const base = convFixtureBase;
  const members = base.conversations.map((c, i) => ({
    ...c,
    conversation_id: `${projectId}-m${i}`,
    execution_status: i < stoppedCount ? "stopped" : c.execution_status,
  }));
  // Pad with extra stopped members so cap tests can exceed RESUME_MAX_PER_TICK.
  while (members.length < stoppedCount) {
    const i = members.length;
    members.push({
      ...base.conversations[0],
      conversation_id: `${projectId}-m${i}`,
      execution_status: "stopped",
    });
  }
  return {
    project_id: projectId,
    coordinator: { ...base.coordinator, conversation_id: `${projectId}-coord` },
    conversations: members,
  };
}

function stoppedBoardHost({ stoppedCount = 1, resumeRespond } = {}) {
  const projectId = projectsFixture.projects[0].id;
  const resumeCalls = [];
  const double = createHostDouble({
    routes: [
      routes.json("/api/projects", projectsFixture),
      routes.json(`/api/projects/${projectId}/conversations`, stoppedBody(projectId, stoppedCount)),
      {
        match: (req) => req.method === "POST" && /\/run$/.test(req.path),
        respond: (req) => {
          resumeCalls.push(req);
          return typeof resumeRespond === "function" ? resumeRespond(req) : {};
        },
      },
    ],
  });
  return { double, requests: double.requests, resumeCalls, projectId };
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

async function mount(options = {}) {
  const { double, resumeCalls, projectId } = stoppedBoardHost(options);
  const unregister = activate(double.host);
  const dispose = await double.mountPage("status", container);
  await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
  await flushMany();
  const root = container.querySelector(".agent-status-root");
  const toggle = root.querySelector(".as-card-toggle");
  if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
  return { double, resumeCalls, projectId, root, dispose, unregister };
}

describe("#35 requestResume (pure shape)", () => {
  it("POSTs an empty JSON body to the root-relative run endpoint", async () => {
    const { double, requests } = stoppedBoardHost();
    await __test.requestResume(double.host, "conv-1");
    const post = requests.find((r) => r.method === "POST");
    expect(post.pathname).toBe("/api/conversations/conv-1/run");
    expect(post.body).toEqual({});
  });

  it("URL-encodes the conversation id", async () => {
    const { double, requests } = stoppedBoardHost();
    await __test.requestResume(double.host, "a/b c");
    expect(requests[0].pathname).toBe("/api/conversations/a%2Fb%20c/run");
  });
});

describe("#35 Resume button on rows", () => {
  it("renders a Resume button only for stopped rows", async () => {
    const { root } = await mount({ stoppedCount: 2 });
    const rows = [...root.querySelectorAll(".as-row")];
    const stoppedRows = rows.filter(
      (r) => r.querySelector(".as-row-status")?.textContent === "stopped",
    );
    expect(stoppedRows.length).toBe(2);
    expect(stoppedRows.every((r) => r.querySelector(".as-resume"))).toBe(true);
    const others = rows.filter((r) => r.querySelector(".as-row-status")?.textContent !== "stopped");
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((r) => !r.querySelector(".as-resume"))).toBe(true);
    const buttons = root.querySelectorAll(".as-resume");
    expect(buttons.length).toBe(2);
    for (const button of buttons) {
      expect(button.textContent).toBe("Resume");
      expect(button.getAttribute("aria-busy")).toBe("false");
    }
  });

  it("clicking Resume POSTs /run once and marks the button pending", async () => {
    const { root, resumeCalls } = await mount({
      stoppedCount: 1,
      resumeRespond: () => ({ __delay: 30, body: {} }),
    });
    const button = root.querySelector(".as-resume");
    button.click();
    await flush();
    // render() rebuilds the row, so re-query the live button.
    const live = root.querySelector(".as-resume");
    expect(live).toBeTruthy();
    expect(live.disabled).toBe(true);
    expect(live.getAttribute("aria-busy")).toBe("true");
    expect(live.textContent).toBe("Resuming…");
    await flushMany();
    expect(resumeCalls.length).toBe(1);
    expect(resumeCalls[0].method).toBe("POST");
    expect(resumeCalls[0].body).toEqual({});
    // After success the row is still stopped (server state unchanged in the
    // double) and the button is usable again.
    await vi.waitFor(() => expect(root.querySelector(".as-resume").disabled).toBe(false));
  });

  it("double-click does not fire a second POST while one is in flight", async () => {
    const { root, resumeCalls } = await mount({
      stoppedCount: 1,
      resumeRespond: () => ({ __delay: 30, body: {} }),
    });
    const button = root.querySelector(".as-resume");
    button.click();
    button.click();
    button.click();
    await flushMany();
    expect(resumeCalls.length).toBe(1);
  });
});

describe("#35 failed resume (silent)", () => {
  it("shows no error UI and re-enables the button after a 422", async () => {
    const projectId = projectsFixture.projects[0].id;
    const errDouble = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        routes.json(`/api/projects/${projectId}/conversations`, stoppedBody(projectId, 1)),
        routes.httpError(`/api/conversations/${projectId}-m0/run`, 422, { detail: "not restartable" }),
      ],
    });
    const unregister = activate(errDouble.host);
    const dispose = await errDouble.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    root.querySelector(".as-card-toggle").click();
    const button = root.querySelector(".as-resume");
    button.click();
    await flushMany();
    expect(errDouble.requests.filter((r) => r.method === "POST").length).toBe(1);
    // Silent: no error panel, no resume-failure banner.
    expect(root.querySelector(".as-panel")).toBeNull();
    expect(root.textContent).not.toMatch(/resume failed/i);
    await vi.waitFor(() => expect(root.querySelector(".as-resume").disabled).toBe(false));
    // Retry is allowed after the debounce window.
    await new Promise((r) => setTimeout(r, __test.RESUME_DEBOUNCE_MS + 20));
    root.querySelector(".as-resume").click();
    await flushMany();
    expect(errDouble.requests.filter((r) => r.method === "POST").length).toBe(2);
    dispose();
    unregister();
  });
});

describe("#35 auto-recover toggle", () => {
  const autoKey = (backendId = "test-backend") =>
    `${__test.STORAGE_PREFIX}${backendId}::auto_recover`;

  it("is off by default and persisted per backend", async () => {
    const { root } = await mount();
    const checkbox = root.querySelector(".as-auto-recover");
    expect(checkbox.checked).toBe(false);
    expect(window.localStorage.getItem(autoKey())).toBeNull();
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    expect(window.localStorage.getItem(autoKey())).toBe("1");
  });

  it("persists per backend: a different backend starts off", async () => {
    const other = createHostDouble({
      routes: [routes.json("/api/projects", projectsFixture)],
      backendId: "other-backend",
    });
    const unregister = activate(other.host);
    const dispose = await other.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root2 = container.querySelector(".agent-status-root");
    expect(root2.querySelector(".as-auto-recover").checked).toBe(false);
    dispose();
    unregister();
  });

  it("restores the persisted state on remount", async () => {
    window.localStorage.setItem(autoKey(), "1");
    const { root } = await mount();
    expect(root.querySelector(".as-auto-recover").checked).toBe(true);
  });

  it("off (default): a successful refresh POSTs nothing", async () => {
    const { double, resumeCalls } = await mount({ stoppedCount: 3 });
    await flushMany();
    expect(resumeCalls.length).toBe(0);
    expect(double.requests.every((r) => r.method === "GET")).toBe(true);
  });

  it("on: a refresh restarts stopped conversations, capped at 5 per tick", async () => {
    const { root, resumeCalls } = await mount({ stoppedCount: 20 });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    expect(resumeCalls.length).toBe(__test.RESUME_MAX_PER_TICK);
    expect(resumeCalls.every((r) => r.method === "POST" && r.body !== undefined)).toBe(true);
  });

  it("on: only stopped conversations are restarted (never coordinator/running)", async () => {
    const { root, resumeCalls } = await mount({ stoppedCount: 2 });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    expect(resumeCalls.length).toBe(2);
    for (const call of resumeCalls) {
      expect(call.pathname).not.toMatch(/coord/);
      expect(call.pathname).toMatch(/-m[01]\/run$/);
    }
  });

  it("on: failures are silent and the conversation is retried after the debounce", async () => {
    const projectId = projectsFixture.projects[0].id;
    let attempts = 0;
    const errDouble = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        routes.json(`/api/projects/${projectId}/conversations`, stoppedBody(projectId, 1)),
        {
          match: (req) => req.method === "POST",
          respond: () => {
            attempts += 1;
            if (attempts === 1) return new HttpError(500, { detail: "boom" });
            return {};
          },
        },
      ],
    });
    const unregister = activate(errDouble.host);
    const dispose = await errDouble.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    root.querySelector(".as-card-toggle").click();
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    expect(errDouble.requests.filter((r) => r.method === "POST").length).toBe(1);
    expect(root.querySelector(".as-panel")).toBeNull(); // silent
    // Retry after debounce window.
    await new Promise((r) => setTimeout(r, __test.RESUME_DEBOUNCE_MS + 20));
    root.querySelector(".as-resume").click();
    await flushMany();
    expect(errDouble.requests.filter((r) => r.method === "POST").length).toBe(2);
    dispose();
    unregister();
  });

  it("dispose during an in-flight resume does not throw or re-render", async () => {
    const { root, dispose, unregister } = await mount({
      stoppedCount: 1,
      resumeRespond: () => ({ __delay: 30, body: {} }),
    });
    root.querySelector(".as-resume").click();
    dispose();
    unregister();
    await flushMany();
    // No throw; container was cleared by the disposer chain.
    expect(container.querySelector(".as-resume")).toBeNull();
  });

  it("a late resume failure after dispose neither throws nor re-renders", async () => {
    const projectId = projectsFixture.projects[0].id;
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        routes.json(`/api/projects/${projectId}/conversations`, stoppedBody(projectId, 1)),
        {
          match: (req) => req.method === "POST" && /\/run$/.test(req.path),
          respond: () => new HttpError(500, { detail: "late boom" }),
        },
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    root.querySelector(".as-card-toggle").click();
    root.querySelector(".as-resume").click();
    dispose();
    unregister();
    await flushMany(); // the failing POST settles after dispose
    expect(container.querySelector(".as-resume")).toBeNull();
    expect(container.textContent).not.toMatch(/resume failed/i);
  });

  it("#35: auto-recover fires at most RESUME_MAX_PER_TICK POSTs per refresh sweep", async () => {
    const projectId = projectsFixture.projects[0].id;
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        routes.json(`/api/projects/${projectId}/conversations`, stoppedBody(projectId, 20)),
        {
          match: (req) => req.method === "POST" && /\/run$/.test(req.path),
          respond: () => ({}),
        },
      ],
    });
    window.localStorage.setItem(`${__test.STORAGE_PREFIX}test-backend::auto_recover`, "1");
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    // First refresh sweep already fired (toggle restored from storage).
    expect(double.requests.filter((r) => r.method === "POST")).toHaveLength(
      __test.RESUME_MAX_PER_TICK,
    );
    // A second refresh sweep also caps at 5 — the cap is per tick, and the
    // double never changes the (stopped) server state, so the next 5 are
    // distinct conversations.
    root.querySelector(".as-refresh").click();
    await flushMany();
    expect(double.requests.filter((r) => r.method === "POST")).toHaveLength(
      2 * __test.RESUME_MAX_PER_TICK,
    );
    dispose();
    unregister();
  });

  // QA gap tests (v0.4.0 pass) — coordinator exclusion by flag, manual
  // click while auto-recover is off, and the cap applying to auto only.

  it("a stopped coordinator is never restarted by auto-recover (guardrail: never coordinators)", async () => {
    const projectId = projectsFixture.projects[0].id;
    const base = convFixtureBase;
    const body = {
      project_id: projectId,
      coordinator: {
        ...base.coordinator,
        conversation_id: `${projectId}-coord`,
        execution_status: "stopped",
      },
      conversations: [
        // Stopped member: the sweep must restart it.
        {
          ...base.conversations[0],
          conversation_id: `${projectId}-m0`,
          execution_status: "stopped",
        },
      ],
    };
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        routes.json(`/api/projects/${projectId}/conversations`, body),
        {
          match: (req) => req.method === "POST" && /\/run$/.test(req.path),
          respond: () => ({}),
        },
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    root.querySelector(".as-card-toggle").click();

    // Auto-recover on: only the stopped member is restarted — never the
    // coordinator (docs/user-guide.md "It never touches coordinators").
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    const posts = double.requests.filter((r) => r.method === "POST");
    expect(posts).toHaveLength(1);
    // RA-S12 resolved: the sweep excludes coordinators by role.
    expect(posts[0].pathname).toBe(`/api/conversations/${projectId}-m0/run`);

    dispose();
    unregister();
  });

  it("manual Resume works while auto-recover is off", async () => {
    const { root, resumeCalls } = await mount({ stoppedCount: 1 });
    expect(root.querySelector(".as-auto-recover").checked).toBe(false);
    root.querySelector(".as-resume").click();
    await flushMany();
    expect(resumeCalls).toHaveLength(1);
  });

  it("the 5-per-tick cap applies to the auto path only, not to manual clicks", async () => {
    const { root, resumeCalls } = await mount({ stoppedCount: 20 });
    // Turn auto-recover on: the sweep fires the cap (5).
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    expect(resumeCalls).toHaveLength(__test.RESUME_MAX_PER_TICK);
    // Manual clicks on other stopped rows still go through past the cap.
    const buttons = [...root.querySelectorAll(".as-resume")].filter((b) => !b.disabled);
    expect(buttons.length).toBeGreaterThan(0);
    buttons[0].click();
    await flushMany();
    expect(resumeCalls.length).toBeGreaterThan(__test.RESUME_MAX_PER_TICK);
  });
});

describe("#37 intervention log (auto-recover visibility)", () => {
  const logKey = (backendId = "test-backend") =>
    `${__test.STORAGE_PREFIX}${backendId}::interventions`;
  const readLog = () => JSON.parse(window.localStorage.getItem(logKey()) ?? "[]");
  const entry = (over = {}) => ({
    conversationId: "c1",
    title: "Some conversation",
    project: "CareLearn",
    at: new Date().toISOString(),
    ...over,
  });

  describe("pure helpers", () => {
    it("isIntervention whitelist-validates entries", () => {
      expect(__test.isIntervention(entry())).toBe(true);
      expect(__test.isIntervention({ ...entry(), at: "not-a-date" })).toBe(false);
      expect(__test.isIntervention({ ...entry(), conversationId: "" })).toBe(false);
      expect(__test.isIntervention({ ...entry(), title: undefined })).toBe(false);
      expect(__test.isIntervention(null)).toBe(false);
      expect(__test.isIntervention("junk")).toBe(false);
    });

    it("parseInterventions drops junk and duplicates, caps at INTERVENTION_LOG_MAX", () => {
      const junk = [entry({ conversationId: "a" }), "junk", null, 42,
        entry({ conversationId: "a" }), entry({ conversationId: "b" })];
      expect(__test.parseInterventions(junk).map((e) => e.conversationId)).toEqual(["a", "b"]);
      const many = Array.from({ length: __test.INTERVENTION_LOG_MAX + 10 }, (_, i) =>
        entry({ conversationId: `c${i}` }),
      );
      expect(__test.parseInterventions(many)).toHaveLength(__test.INTERVENTION_LOG_MAX);
      expect(__test.parseInterventions(null)).toEqual([]);
      expect(__test.parseInterventions({})).toEqual([]);
    });

    it("appendIntervention prepends newest, dedupes by conversationId, drops oldest past max", () => {
      const log = [entry({ conversationId: "old" })];
      const next = __test.appendIntervention(log, entry({ conversationId: "new" }));
      expect(next.map((e) => e.conversationId)).toEqual(["new", "old"]);
      const dup = __test.appendIntervention(next, entry({ conversationId: "new", title: "Updated title" }));
      expect(dup.map((e) => e.conversationId)).toEqual(["new", "old"]);
      expect(dup[0].title).toBe("Updated title");
      const capped = __test.appendIntervention(
        Array.from({ length: 50 }, (_, i) => entry({ conversationId: `c${i}` })),
        entry({ conversationId: "top" }),
        50,
      );
      expect(capped).toHaveLength(50);
      expect(capped[0].conversationId).toBe("top");
      expect(capped.some((e) => e.conversationId === "c49")).toBe(false);
    });

    it("freshInterventions drops entries older than INTERVENTION_TTL_MS", () => {
      const now = Date.now();
      const fresh = __test.freshInterventions(
        [entry({ conversationId: "f", at: new Date(now - 60_000).toISOString() }),
         entry({ conversationId: "stale", at: new Date(now - __test.INTERVENTION_TTL_MS - 1000).toISOString() })],
        now,
      );
      expect(fresh.map((e) => e.conversationId)).toEqual(["f"]);
    });
  });

  it("auto-recover success logs the intervention and persists it", async () => {
    const { root } = await mount({ stoppedCount: 1 });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    const log = readLog();
    expect(log).toHaveLength(1);
    expect(log[0].conversationId).toBe(`${projectsFixture.projects[0].id}-m0`);
    expect(log[0].project).toBe("CareLearn");
    expect(typeof log[0].title).toBe("string");
    expect(Number.isNaN(Date.parse(log[0].at))).toBe(false);
  });

  it("manual Resume presses are NOT logged as interventions", async () => {
    const { root } = await mount({ stoppedCount: 1 });
    root.querySelector(".as-resume").click();
    await flushMany();
    expect(window.localStorage.getItem(logKey())).toBeNull();
    expect(root.querySelector(".as-interventions")).toBeTruthy();
    expect(root.querySelector(".as-interventions").hidden).toBe(true);
  });

  it("failed auto-recover resumes are NOT logged", async () => {
    const projectId = projectsFixture.projects[0].id;
    const failDouble = createHostDouble({
      routes: [
        routes.json("/api/projects", projectsFixture),
        routes.json(`/api/projects/${projectId}/conversations`, stoppedBody(projectId, 1)),
        {
          match: (req) => req.method === "POST" && /\/run$/.test(req.path),
          respond: () => { throw new HttpError(500, "boom"); },
        },
      ],
    });
    const unregister = activate(failDouble.host);
    const dispose = await failDouble.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    root.querySelector(".as-card-toggle").click();
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    expect(failDouble.requests.some((r) => r.method === "POST")).toBe(true);
    expect(window.localStorage.getItem(logKey())).toBeNull();
    dispose();
    unregister();
  });

  it("restores a persisted log on remount, dropping junk entries", async () => {
    window.localStorage.setItem(
      logKey(),
      JSON.stringify([
        entry({ conversationId: "keep", at: new Date(Date.now() - 60_000).toISOString() }),
        "junk",
        entry({ conversationId: "bad-date", at: "nope" }),
        entry({ conversationId: "keep" }),
      ]),
    );
    const { root } = await mount({ stoppedCount: 0 });
    const line = root.querySelector(".as-interventions");
    expect(line.hidden).toBe(false);
    expect(line.querySelector(".as-interventions-toggle").textContent).toContain("Auto-resumed: 1");
  });

  it("drops aged-out entries on restore (clear-when-aged-out)", async () => {
    const stale = new Date(Date.now() - __test.INTERVENTION_TTL_MS - 1000).toISOString();
    window.localStorage.setItem(logKey(), JSON.stringify([entry({ conversationId: "old", at: stale })]));
    const { root } = await mount({ stoppedCount: 0 });
    expect(root.querySelector(".as-interventions").hidden).toBe(true);
  });

  it("row badge shows for auto-resumed conversations with full timestamp on hover", async () => {
    const { root } = await mount({ stoppedCount: 1 });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    const badge = root.querySelector(".as-row-autoresumed");
    expect(badge).toBeTruthy();
    expect(badge.textContent).toMatch(/^↻ auto-resumed /);
    expect(badge.title).toMatch(/^Auto-recover restarted this conversation at \d{4}-/);
  });

  it("project card shows an auto-resume count when > 0", async () => {
    const { root } = await mount({ stoppedCount: 1 });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    const count = root.querySelector(".as-card-autoresumed");
    expect(count).toBeTruthy();
    expect(count.textContent).toBe("1 auto-resume");
  });

  it("global line shows count + last timestamp and expands to a list", async () => {
    const { root } = await mount({ stoppedCount: 2 });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flushMany();
    const toggle = root.querySelector(".as-interventions-toggle");
    expect(toggle.textContent).toMatch(/^↻ Auto-resumed: 2 \(last: /);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector(".as-interventions-list").hidden).toBe(true);
    toggle.click();
    await flushMany();
    const list = root.querySelector(".as-interventions-list");
    expect(list.hidden).toBe(false);
    expect(list.querySelectorAll(".as-interventions-item")).toHaveLength(2);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("persists per backend: a different backend starts with an empty log", async () => {
    window.localStorage.setItem(logKey(), JSON.stringify([entry()]));
    const other = createHostDouble({
      routes: [routes.json("/api/projects", projectsFixture)],
      backendId: "other-backend",
    });
    const unregister = activate(other.host);
    const dispose = await other.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root2 = container.querySelector(".agent-status-root");
    expect(root2.querySelector(".as-interventions").hidden).toBe(true);
    dispose();
    unregister();
  });

  it("no new writes after dispose: a late auto-resume response does not log", async () => {
    const { root, dispose } = await mount({
      stoppedCount: 1,
      resumeRespond: () => ({ __delay: 40, body: {} }),
    });
    const checkbox = root.querySelector(".as-auto-recover");
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    // Dispose while the POST is in flight; the response lands after.
    dispose();
    await flushMany();
    expect(window.localStorage.getItem(logKey())).toBeNull();
  });

  // QA gap tests (v0.6.0 pass) — project attribution edge cases, restore
  // cap, and live age-out of the badge/line.

  it("#37: an entry for a project the board no longer has still counts on no card (no misattribution)", async () => {
    window.localStorage.setItem(
      logKey(),
      JSON.stringify([
        entry({ conversationId: "gone-1", project: "Ghost Project" }),
        entry({ conversationId: "keep-1", project: "CareLearn" }),
      ]),
    );
    const { root } = await mount({ stoppedCount: 0 });
    // The global line counts both entries…
    expect(root.querySelector(".as-interventions-toggle").textContent).toContain("Auto-resumed: 2");
    // …but only the card for a project that exists shows a count; a log
    // entry naming a project absent from the board must not attach anywhere.
    const counts = [...root.querySelectorAll(".as-card-autoresumed")];
    expect(counts).toHaveLength(1);
    expect(counts[0].textContent).toBe("1 auto-resume");
  });

  it("#37: restore caps a >50-entry persisted log at INTERVENTION_LOG_MAX", async () => {
    const many = Array.from({ length: __test.INTERVENTION_LOG_MAX + 20 }, (_, i) =>
      entry({ conversationId: `c${i}` }),
    );
    window.localStorage.setItem(logKey(), JSON.stringify(many));
    const { root } = await mount({ stoppedCount: 0 });
    expect(root.querySelector(".as-interventions-toggle").textContent).toContain(
      `Auto-resumed: ${__test.INTERVENTION_LOG_MAX}`,
    );
  });

  it("#37: an entry that ages out live clears the row badge, card count and line", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); // advance Date only; keep timers real
    try {
      const { root } = await mount({ stoppedCount: 1 });
      const checkbox = root.querySelector(".as-auto-recover");
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMany();
      expect(root.querySelector(".as-row-autoresumed")).toBeTruthy();
      expect(root.querySelector(".as-card-autoresumed")).toBeTruthy();
      expect(root.querySelector(".as-interventions").hidden).toBe(false);
      // Age the entry past the TTL, then trigger a re-render via refresh.
      // (The double never changes board state, so the stopped conversation
      // is re-logged by the sweep on every refresh with the current fake
      // Date — age it out again and assert on the render where nothing
      // re-logs it: auto-recover off.)
      vi.advanceTimersByTime(__test.INTERVENTION_TTL_MS + 1000);
      root.querySelector(".as-refresh").click();
      await flushMany();
      root.querySelector(".as-auto-recover").checked = false;
      root.querySelector(".as-auto-recover").dispatchEvent(new Event("change", { bubbles: true }));
      vi.advanceTimersByTime(__test.INTERVENTION_TTL_MS + 1000);
      root.querySelector(".as-refresh").click();
      await flushMany();
      expect(root.querySelector(".as-row-autoresumed")).toBeNull();
      expect(root.querySelector(".as-card-autoresumed")).toBeNull();
      expect(root.querySelector(".as-interventions").hidden).toBe(true);
      expect(window.localStorage.getItem(logKey())).toBe("[]");
    } finally {
      vi.useRealTimers();
    }
  });
});
