// #36 — multi-stage workflow auto-kickoff: stage CRUD + persistence,
// transition detection, auto-kickoff on/off, duplicate-kickoff prevention,
// creation-endpoint error handling, and the kickoff request shape.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { activate, __test } from "../extension.js";
import { createHostDouble, loadFixture, routes, HttpError } from "./host-double.js";

const projectsFixture = loadFixture("projects.json");
const convFixture = loadFixture("project-conversations.json");

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const flushMany = async (n = 10) => {
  for (let i = 0; i < n; i += 1) await flush();
};

const PROJECT = projectsFixture.projects[0];
const PROJECT_ID = PROJECT.id;
const wfKey = (projectId = PROJECT_ID, backendId = "test-backend") =>
  `${__test.STORAGE_PREFIX}${backendId}::workflow::${projectId}`;

const stage = (id, title, prompt = "") => ({ id, title, prompt });

/**
 * Board for the project: coordinator + N members, all `finished`+resolved
 * (Resolved bucket) unless overridden by original conversation id.
 */
function boardBody(overrides = {}) {
  const conversations = convFixture.conversations.map((c, i) => ({
    ...c,
    conversation_id: `${PROJECT_ID}-m${i}`,
    execution_status: "finished",
    turn: "finished",
    resolved: "auto",
    ...overrides[c.conversation_id],
  }));
  return {
    project_id: PROJECT_ID,
    coordinator: { ...convFixture.coordinator, conversation_id: `${PROJECT_ID}-coord` },
    conversations,
  };
}

const FIRST_MEMBER_ID = `${PROJECT_ID}-m0`;

function workflowHost({ blob, kickoffRespond, profilesRespond, backendId = "test-backend", boardOverrides = {} } = {}) {
  const kickoffCalls = [];
  const profileCalls = [];
  if (blob) {
    window.localStorage.setItem(wfKey(PROJECT_ID, backendId), JSON.stringify(blob));
  }
  const double = createHostDouble({
    backendId,
    routes: [
      routes.json("/api/projects", projectsFixture),
      routes.json(`/api/projects/${PROJECT_ID}/conversations`, boardBody(boardOverrides)),
      {
        match: (req) => req.method === "GET" && req.pathname === "/api/agent-profiles",
        respond: (req) => {
          profileCalls.push(req);
          return profilesRespond ?? { profiles: [], active_agent_profile_id: "profile-1" };
        },
      },
      {
        match: (req) => req.method === "POST" && req.pathname === "/api/conversations",
        respond: (req) => {
          kickoffCalls.push(req);
          return typeof kickoffRespond === "function" ? kickoffRespond(req) : kickoffRespond ?? { id: "new-conv-1" };
        },
      },
    ],
  });
  return { double, kickoffCalls, profileCalls };
}

let container;
let cleanup = [];
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
});
afterEach(() => {
  for (const fn of cleanup) fn();
  cleanup = [];
  container.remove();
});

async function mount(options = {}) {
  const { double, kickoffCalls, profileCalls } = workflowHost(options);
  const unregister = activate(double.host);
  cleanup.push(unregister);
  const dispose = await double.mountPage("status", container);
  cleanup.push(dispose);
  await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
  await flushMany();
  const root = container.querySelector(".agent-status-root");
  // Cards start collapsed; expand the first one.
  const toggle = root.querySelector(".as-card-toggle");
  if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
  return { double, kickoffCalls, profileCalls, root, dispose, unregister };
}

function firstCard(root) {
  return root.querySelector(".as-card");
}

/**
 * The workflow section is part of the card, but tests re-query it after each
 * interaction because render() rebuilds the DOM.
 */
function wfSection(card) {
  return card().querySelector(".as-wf") ?? card;
}

function buttonWithText(scope, className, text) {
  return [...scope.querySelectorAll(className)].find((b) => b.textContent === text);
}

// render() rebuilds the whole card list on every interaction, so any
// captured node goes stale. Tests re-query the card after each click.
function refreshCard(root, card) {
  return card && card.isConnected ? firstCard(root) : card;
}

// ---------------------------------------------------------------------------
// Pure layers
// ---------------------------------------------------------------------------

describe("#36 parseWorkflow / serializeWorkflow", () => {
  it("round-trips a valid blob and normalizes defaults", () => {
    const blob = {
      stages: [stage("s1", "Research"), stage("s2", "Build", "do the thing")],
      current: 1,
      autoKickoff: true,
      currentConversationId: "conv-9",
    };
    const parsed = __test.parseWorkflow(JSON.stringify(blob));
    expect(parsed).toBeTruthy();
    expect(parsed.stages).toHaveLength(2);
    expect(parsed.current).toBe(1);
    expect(parsed.autoKickoff).toBe(true);
    expect(parsed.currentConversationId).toBe("conv-9");
    expect(__test.parseWorkflow(__test.serializeWorkflow(parsed))).toEqual(parsed);
  });

  it("rejects junk: non-JSON, wrong shape, partial stages", () => {
    expect(__test.parseWorkflow(null)).toBeNull();
    expect(__test.parseWorkflow("not json")).toBeNull();
    expect(__test.parseWorkflow('{"stages":"nope"}')).toBeNull();
    // A stage missing `prompt` poisons the whole blob (no partial acceptance).
    expect(__test.parseWorkflow('{"stages":[{"id":"a","title":"t"}]}')).toBeNull();
    // Out-of-range current clamps to 0 rather than rejecting.
    const parsed = __test.parseWorkflow(
      JSON.stringify({ stages: [stage("s1", "A")], current: 5 }),
    );
    expect(parsed.current).toBe(0);
  });

  it("isStage validates the stage shape", () => {
    expect(__test.isStage(stage("s1", "A"))).toBe(true);
    expect(__test.isStage({ id: "", title: "A", prompt: "" })).toBe(false);
    expect(__test.isStage({ id: "s1", title: 1, prompt: "" })).toBe(false);
    expect(__test.isStage(null)).toBe(false);
  });
});

describe("#36 stageComplete + buildKickoffBody", () => {
  it("stageComplete is true only for resolved rows (finished + resolved)", () => {
    expect(__test.stageComplete({ bucket: "resolved" })).toBe(true);
    expect(__test.stageComplete({ bucket: "idle" })).toBe(false);
    expect(__test.stageComplete({ bucket: "working" })).toBe(false);
    expect(__test.stageComplete(null)).toBe(false);
  });

  it("buildKickoffBody carries the stage prompt, run:true, and no project tag", () => {
    const body = __test.buildKickoffBody({
      projectName: "CareLearn",
      stage: stage("s2", "Build", "implement the feature"),
      agentProfileId: "profile-1",
    });
    expect(body.workspace).toEqual({ kind: "LocalWorkspace", working_dir: "workspace/conversations" });
    expect(body.initial_message.run).toBe(true);
    expect(body.initial_message.role).toBe("user");
    const text = body.initial_message.content[0].text;
    expect(text).toContain("CareLearn");
    expect(text).toContain("Build");
    expect(text).toContain("implement the feature");
    expect(body.agent_profile_id).toBe("profile-1");
    expect(body.tags).toBeUndefined(); // never a project tag (server 422s it)
  });

  it("omits agent_profile_id when unresolved", () => {
    const body = __test.buildKickoffBody({
      projectName: "P",
      stage: stage("s1", "A"),
      agentProfileId: null,
    });
    expect("agent_profile_id" in body).toBe(false);
  });
});

describe("#36 requestKickoff (pure shape)", () => {
  it("POSTs to root-relative /api/conversations with the given body", async () => {
    const { double, kickoffCalls } = workflowHost();
    await __test.requestKickoff(double.host, { workspace: {} });
    expect(kickoffCalls).toHaveLength(1);
    expect(kickoffCalls[0].method).toBe("POST");
    expect(kickoffCalls[0].pathname).toBe("/api/conversations");
    expect(kickoffCalls[0].body).toEqual({ workspace: {} });
  });
});

// ---------------------------------------------------------------------------
// UI: editor CRUD + persistence
// ---------------------------------------------------------------------------

describe("#36 workflow editor CRUD", () => {
  it("offers 'Set up workflow' on cards without one and creates a persisted definition", async () => {
    const { root } = await mount();
    const card = () => firstCard(root); // render() rebuilds the DOM
    const setup = buttonWithText(card(), ".as-wf-edit", "Set up workflow");
    expect(setup).toBeTruthy();
    setup.click();
    const add = buttonWithText(card(), ".as-wf-mini", "Add stage");
    expect(add).toBeTruthy();
    add.click();
    let rows = card().querySelectorAll(".as-wf-stage-row");
    expect(rows).toHaveLength(1);
    const titleInput = rows[0].querySelector(".as-wf-input");
    titleInput.value = "Research";
    titleInput.dispatchEvent(new Event("change", { bubbles: true }));
    // render() rebuilt the DOM; re-query before touching the next input.
    rows = card().querySelectorAll(".as-wf-stage-row");
    const promptInput = rows[0].querySelector(".as-wf-textarea");
    promptInput.value = "investigate the codebase";
    promptInput.dispatchEvent(new Event("change", { bubbles: true }));
    buttonWithText(card(), ".as-wf-mini", "Add stage").click(); // second stage
    rows = card().querySelectorAll(".as-wf-stage-row");
    expect(rows).toHaveLength(2);
    const done = buttonWithText(card(), ".as-wf-mini", "Done");
    expect(done).toBeTruthy();
    done.click();
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages).toHaveLength(2);
    expect(stored.stages[0]).toMatchObject({ title: "Research", prompt: "investigate the codebase" });
    expect(stored.current).toBe(0);
    expect(stored.autoKickoff).toBe(false);
  });

  it("reorders stages up/down (current follows the same stage) and removes stages", async () => {
    const { root } = await mount({
      blob: {
        stages: [stage("s1", "One"), stage("s2", "Two"), stage("s3", "Three")],
        current: 1,
        autoKickoff: false,
      },
    });
    const card = () => firstCard(root); // render() rebuilds the DOM
    buttonWithText(card(), ".as-wf-edit", "Edit workflow").click();
    let rows = card().querySelectorAll(".as-wf-stage-row");
    expect(rows).toHaveLength(3);
    // Move stage 3 (index 2) up: current (1, "Two") is untouched by this move.
    rows[2].querySelectorAll(".as-wf-mini")[0].click(); // up arrow
    rows = card().querySelectorAll(".as-wf-stage-row");
    expect(rows[1].querySelector(".as-wf-input").value).toBe("Three");
    expect(rows[2].querySelector(".as-wf-input").value).toBe("Two");
    let stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages.map((s) => s.title)).toEqual(["One", "Three", "Two"]);
    expect(stored.current).toBe(2); // followed "Two" down

    // Remove the first stage; current adjusts.
    card().querySelectorAll(".as-wf-stage-row")[0].querySelectorAll(".as-wf-mini")[2].click();
    stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages.map((s) => s.title)).toEqual(["Three", "Two"]);
    expect(stored.current).toBe(1);

    // Removing everything deletes the workflow key.
    let remaining = card().querySelectorAll(".as-wf-stage-row");
    remaining[0].querySelectorAll(".as-wf-mini")[2].click();
    remaining = card().querySelectorAll(".as-wf-stage-row");
    remaining[0].querySelectorAll(".as-wf-mini")[2].click();
    expect(window.localStorage.getItem(wfKey())).toBeNull();
    expect(card().querySelector(".as-wf-stage-row")).toBeNull();
  });

  it("persists across remount and is namespaced per backend", async () => {
    window.localStorage.setItem(
      wfKey(PROJECT_ID, "test-backend"),
      JSON.stringify({ stages: [stage("s1", "Only")], current: 0, autoKickoff: true }),
    );
    window.localStorage.setItem(
      wfKey(PROJECT_ID, "other-backend"),
      JSON.stringify({ stages: [stage("s9", "Other backend")], current: 0, autoKickoff: false }),
    );
    const { dispose, unregister } = await mount();
    expect(firstCard(container).querySelector(".as-wf-stage-name").textContent).toBe("Only");
    dispose();
    unregister();
    cleanup = [];

    const other = workflowHost({ backendId: "other-backend" });
    const un2 = activate(other.double.host);
    cleanup.push(un2);
    const dispose2 = await other.double.mountPage("status", container);
    cleanup.push(dispose2);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root2 = container.querySelector(".agent-status-root");
    const toggle2 = root2.querySelector(".as-card-toggle");
    if (toggle2.getAttribute("aria-expanded") !== "true") toggle2.click();
    expect(root2.querySelector(".as-wf-stage-name").textContent).toBe("Other backend");
  });

  it("ignores a junk stored blob (falls back to no workflow)", async () => {
    window.localStorage.setItem(wfKey(), "{not json");
    const { root } = await mount();
    expect(buttonWithText(firstCard(root), ".as-wf-edit", "Set up workflow")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Manual mode: start button + mark done
// ---------------------------------------------------------------------------

describe("#36 manual kickoff", () => {
  it("'Start next stage' POSTs the creation endpoint once with the stage prompt", async () => {
    const { root, kickoffCalls, profileCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research", "look around"), stage("s2", "Build", "build it")],
        current: 0,
        autoKickoff: false,
      },
    });
    const card = () => firstCard(root); // render() rebuilds the DOM
    expect(card().textContent).toContain("Stage 1/2");
    const start = card().querySelector(".as-wf-primary");
    expect(start.textContent).toBe("Start next stage: Research");
    start.click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
    expect(profileCalls).toHaveLength(1);
    expect(kickoffCalls[0].body.initial_message.content[0].text).toContain("look around");
    expect(kickoffCalls[0].body.agent_profile_id).toBe("profile-1");
    // The created conversation is recorded as the stage's conversation.
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.currentConversationId).toBe("new-conv-1");
    // The start button is gone (stage under way); "Mark stage done" remains.
    expect(card().querySelector(".as-wf-primary")).toBeNull();
    expect(buttonWithText(card(), ".as-wf-mini", "Mark stage done")).toBeTruthy();
  });

  it("'Mark stage done' advances without any POST", async () => {
    const { root, kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research"), stage("s2", "Build")],
        current: 0,
        autoKickoff: false,
      },
    });
    const card = () => firstCard(root); // render() rebuilds the DOM
    buttonWithText(card(), ".as-wf-mini", "Mark stage done").click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(0); // manual mode never auto-POSTs
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(1);
    expect(card().textContent).toContain("Stage 2/2");
    expect(card().textContent).toContain("Build");
  });

  it("marking the LAST stage done completes the workflow", async () => {
    const { root } = await mount({
      blob: { stages: [stage("s1", "Only")], current: 0, autoKickoff: false },
    });
    const card = () => firstCard(root); // render() rebuilds the DOM
    buttonWithText(card(), ".as-wf-mini", "Mark stage done").click();
    await flushMany();
    expect(card().textContent).toContain("Workflow complete");
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(1); // == stages.length
  });
});

// ---------------------------------------------------------------------------
// Auto-kickoff
// ---------------------------------------------------------------------------

describe("#36 auto-kickoff", () => {
  it("toggle defaults off, persists per project, and hides 'Mark stage done' when on", async () => {
    const { root } = await mount({
      blob: { stages: [stage("s1", "Research")], current: 0, autoKickoff: false },
    });
    const card = () => firstCard(root); // render() rebuilds the DOM
    const checkbox = card().querySelector(".as-wf-auto");
    expect(checkbox.checked).toBe(false);
    expect(buttonWithText(card(), ".as-wf-mini", "Mark stage done")).toBeTruthy();
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.autoKickoff).toBe(true);
    expect(buttonWithText(card(), ".as-wf-mini", "Mark stage done")).toBeFalsy();
  });

  it("a resolved stage conversation auto-advances and kicks off the next stage on refresh", async () => {
    const { root, kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research", "look"), stage("s2", "Build", "build")],
        current: 0,
        autoKickoff: true,
        currentConversationId: FIRST_MEMBER_ID,
      },
    });
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
    expect(kickoffCalls[0].body.initial_message.content[0].text).toContain("build");
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(1);
    expect(stored.currentConversationId).toBe("new-conv-1");
    expect(root.textContent).toContain("Stage 2/2");
  });

  it("does NOT auto-kickoff when the stage conversation is not resolved", async () => {
    const { kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research"), stage("s2", "Build")],
        current: 0,
        autoKickoff: true,
        currentConversationId: FIRST_MEMBER_ID,
      },
      boardOverrides: { [convFixture.conversations[0].conversation_id]: { resolved: null, turn: "asking" } },
    });
    await flushMany();
    expect(kickoffCalls).toHaveLength(0);
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(0);
  });

  it("does NOT auto-kickoff when the toggle is off (manual mode)", async () => {
    const { kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research"), stage("s2", "Build")],
        current: 0,
        autoKickoff: false,
        currentConversationId: FIRST_MEMBER_ID,
      },
    });
    await flushMany();
    expect(kickoffCalls).toHaveLength(0);
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(0);
  });

  it("advances exactly once per transition — no re-kickoff on later refreshes", async () => {
    const { root, kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research"), stage("s2", "Build")],
        current: 0,
        autoKickoff: true,
        currentConversationId: FIRST_MEMBER_ID,
      },
    });
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
    // The new stage conversation ("new-conv-1") is not on the board, so
    // further refreshes must not fire again.
    root.querySelector(".as-refresh").click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Duplicate prevention + error handling
// ---------------------------------------------------------------------------

describe("#36 kickoff guardrails", () => {
  it("double-click on Start fires exactly one POST", async () => {
    const { root, kickoffCalls } = await mount({
      blob: { stages: [stage("s1", "Research")], current: 0, autoKickoff: false },
      kickoffRespond: { __delay: 30, body: { id: "new-conv-1" } },
    });
    const start = firstCard(root).querySelector(".as-wf-primary");
    start.click();
    start.click();
    start.click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
  });

  it("shows 'Starting stage…' pending state and clears it after success", async () => {
    const { root } = await mount({
      blob: { stages: [stage("s1", "Research")], current: 0, autoKickoff: false },
      kickoffRespond: { __delay: 30, body: { id: "new-conv-1" } },
    });
    firstCard(root).querySelector(".as-wf-primary").click();
    await flush();
    const live = firstCard(root).querySelector(".as-wf-primary");
    expect(live).toBeTruthy();
    expect(live.disabled).toBe(true);
    expect(live.getAttribute("aria-busy")).toBe("true");
    expect(live.textContent).toBe("Starting stage…");
    await vi.waitFor(() =>
      expect(firstCard(root).querySelector(".as-wf-primary")).toBeNull(),
    );
  });

  it("a 422/5xx/network failure surfaces an inline error and backs off, no crash", async () => {
    for (const failure of [
      { kind: "http", status: 422, detail: "no agent source" },
      { kind: "http", status: 500, detail: "boom" },
      { kind: "network" },
    ]) {
      window.localStorage.clear();
      container.replaceChildren();
      const respond =
        failure.kind === "http"
          ? new HttpError(failure.status, { detail: failure.detail })
          : { __networkError: true };
      const { root, kickoffCalls } = await mount({
        blob: { stages: [stage("s1", "Research")], current: 0, autoKickoff: false },
        kickoffRespond: respond,
      });
      const card = () => firstCard(root); // render() rebuilds the DOM
      card().querySelector(".as-wf-primary").click();
      await flushMany();
      expect(kickoffCalls).toHaveLength(1);
      expect(card().querySelector(".as-wf-error")).toBeTruthy();
      expect(card().textContent).toMatch(/kickoff failed/i);
      // No error panel — the board itself is fine.
      expect(root.querySelector(".as-panel")).toBeNull();
      // Retry is blocked during the back-off window.
      const retry = card().querySelector(".as-wf-primary");
      retry.click();
      await flushMany();
      expect(kickoffCalls).toHaveLength(1);
    }
  });

  it("profile-resolution failure still attempts the POST (server refuses visibly)", async () => {
    const { root, kickoffCalls } = await mount({
      blob: { stages: [stage("s1", "Research")], current: 0, autoKickoff: false },
      profilesRespond: new HttpError(404, { detail: "nope" }),
    });
    firstCard(root).querySelector(".as-wf-primary").click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
    expect(kickoffCalls[0].body.agent_profile_id).toBeUndefined();
  });
});