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
