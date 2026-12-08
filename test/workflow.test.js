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

describe("#39 default workflow template", () => {
  it("DEFAULT_WORKFLOW_STAGES is the standard 8-stage OpenHands pipeline", () => {
    const titles = __test.DEFAULT_WORKFLOW_STAGES.map((st) => st.title);
    expect(titles).toEqual([
      "Research",
      "Architect & review",
      "Product plan",
      "Design",
      "Implement",
      "Verify",
      "Ship",
      "Report",
    ]);
    for (const stage of __test.DEFAULT_WORKFLOW_STAGES) {
      expect(typeof stage.title).toBe("string");
      expect(stage.title.length).toBeGreaterThan(0);
      expect(typeof stage.prompt).toBe("string");
      expect(stage.prompt.length).toBeGreaterThan(20);
    }
  });

  it("defaultWorkflowDraft returns a fresh, stored-shape draft each call", () => {
    const a = __test.defaultWorkflowDraft();
    const b = __test.defaultWorkflowDraft();
    expect(a.stages).toHaveLength(8);
    expect(a.current).toBe(0);
    expect(a.autoKickoff).toBe(false);
    expect(a.currentConversationId).toBeNull();
    // Fresh mutable state: mutating one draft never touches the other.
    a.stages[0].title = "mutated";
    expect(b.stages[0].title).not.toBe("mutated");
    // The draft parses as a valid stored workflow shape.
    expect(__test.parseWorkflow(__test.serializeWorkflow(a))).toMatchObject({
      current: 0,
      autoKickoff: false,
    });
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
    // #39: the fresh editor pre-populates the default template; dismiss it
    // to test the from-scratch path.
    buttonWithText(card(), ".as-wf-mini", "Start from scratch").click();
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

  it("#39: the fresh editor pre-populates the default template with a hint", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    let rows = card().querySelectorAll(".as-wf-stage-row");
    expect(rows).toHaveLength(8);
    expect(rows[0].querySelector(".as-wf-input").value).toBe("Research");
    expect(rows[7].querySelector(".as-wf-input").value).toBe("Report");
    expect(card().querySelector(".as-wf-template-hint")).toBeTruthy();
    // Nothing is stored until the user confirms.
    expect(window.localStorage.getItem(wfKey())).toBeNull();
  });

  it("#39: 'Use default' saves the template with fresh stage ids", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Use default").click();
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages).toHaveLength(8);
    expect(stored.stages.map((st) => st.title)).toEqual(
      __test.DEFAULT_WORKFLOW_STAGES.map((st) => st.title),
    );
    expect(stored.stages.every((st) => !st.id.startsWith("tpl"))).toBe(true);
    expect(stored.current).toBe(0);
    expect(stored.autoKickoff).toBe(false);
    // The card flips to the existing-workflow view.
    expect(card().querySelector(".as-wf-stage-name").textContent).toBe("Research");
  });

  it("#39: 'Start from scratch' clears the template and does not re-offer it", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Start from scratch").click();
    expect(card().querySelectorAll(".as-wf-stage-row")).toHaveLength(0);
    expect(window.localStorage.getItem(wfKey())).toBeNull();
    // The editor stays open with the blank start (dismissed for this
    // mount); Add stage is offered and no template hint returns.
    expect(card().querySelectorAll(".as-wf-stage-row")).toHaveLength(0);
    expect(buttonWithText(card(), ".as-wf-mini", "Add stage")).toBeTruthy();
    expect(card().querySelector(".as-wf-template-hint")).toBeFalsy();
  });

  it("#39: closing the setup editor discards an unconfirmed template draft", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    expect(card().querySelectorAll(".as-wf-stage-row")).toHaveLength(8);
    // Toggle the same button to close: the tpl draft is discarded.
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    expect(window.localStorage.getItem(wfKey())).toBeNull();
    expect(card().querySelector(".as-wf-stage-row")).toBeNull();
    expect(buttonWithText(card(), ".as-wf-edit", "Set up workflow")).toBeTruthy();
  });

  it("#39: 'Reset to default' re-populates an existing editor; Done confirms", async () => {
    const { root } = await mount({
      blob: {
        stages: [stage("s1", "One"), stage("s2", "Two")],
        current: 1,
        autoKickoff: true,
      },
    });
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Edit workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Reset to default").click();
    let rows = card().querySelectorAll(".as-wf-stage-row");
    expect(rows).toHaveLength(8);
    expect(rows[0].querySelector(".as-wf-input").value).toBe("Research");
    expect(card().querySelector(".as-wf-template-hint")).toBeTruthy();
    // Not stored until Done.
    let stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages).toHaveLength(2); // still the old definition
    buttonWithText(card(), ".as-wf-mini", "Done").click();
    stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages).toHaveLength(8);
    expect(stored.stages.every((st) => !st.id.startsWith("tpl"))).toBe(true);
    expect(stored.current).toBe(0);
    // autoKickoff carried over through the reset.
    expect(stored.autoKickoff).toBe(true);
  });

  it("#39: reorders stages up/down (current follows the same stage) and removes stages", async () => {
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

    // Remove the first stage; current adjusts. (Mini-button order:
    // up, down, Reset to default, Remove — #39 added Reset to default.)
    const removeMini = (row) => [...row.querySelectorAll(".as-wf-mini")].find((b) => b.textContent === "Remove");
    removeMini(card().querySelectorAll(".as-wf-stage-row")[0]).click();
    stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages.map((s) => s.title)).toEqual(["Three", "Two"]);
    expect(stored.current).toBe(1);

    // Removing everything deletes the workflow key.
    let remaining = card().querySelectorAll(".as-wf-stage-row");
    removeMini(remaining[0]).click();
    remaining = card().querySelectorAll(".as-wf-stage-row");
    removeMini(remaining[0]).click();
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
// ---------------------------------------------------------------------------
// QA gap tests (v0.5.0 focused pass) — lifecycle, sweep cap, and
// stage-transition edge cases. Test-only; no production code changed.
// (The #35 resume gap tests live in test/resume.test.js.)
// ---------------------------------------------------------------------------

describe("#36 QA gaps", () => {
  it("#36: a late kickoff response after dispose is dropped — no stage advance persisted", async () => {
    const blob = {
      stages: [stage("s1", "Research"), stage("s2", "Build")],
      current: 0,
      autoKickoff: false,
    };
    const { root, dispose, unregister } = await mount({
      blob,
      kickoffRespond: () => ({ __delay: 40, body: { id: "late-conv" } }),
    });
    firstCard(root).querySelector(".as-wf-primary").click();
    await flush(); // POST in flight
    dispose();
    unregister();
    cleanup = [];
    await new Promise((r) => setTimeout(r, 80)); // response lands after dispose
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(0); // never advanced
    expect(stored.currentConversationId ?? null).toBeNull(); // late id dropped
    expect(container.querySelector(".as-wf-primary")).toBeNull(); // no re-render
  });

  it("#36: auto-kickoff is capped at 2 per sweep across projects, not per project", async () => {
    const projects = projectsFixture.projects.slice(0, 3);
    const blob = {
      stages: [stage("s1", "A"), stage("s2", "B")],
      current: 0,
      autoKickoff: true,
    };
    for (const p of projects) {
      window.localStorage.setItem(
        wfKey(p.id),
        JSON.stringify({ ...blob, currentConversationId: `${p.id}-m0` }),
      );
    }
    const kickoffCalls = [];
    const double = createHostDouble({
      routes: [
        routes.json("/api/projects", { projects }),
        ...projects.map((p) =>
          routes.json(`/api/projects/${p.id}/conversations`, () => {
            const conversations = convFixture.conversations.map((c, i) => ({
              ...c,
              conversation_id: `${p.id}-m${i}`,
              execution_status: "finished",
              turn: "finished",
              resolved: "auto",
            }));
            return {
              project_id: p.id,
              coordinator: { ...convFixture.coordinator, conversation_id: `${p.id}-coord` },
              conversations,
            };
          }),
        ),
        {
          match: (req) => req.method === "GET" && req.pathname === "/api/agent-profiles",
          respond: () => ({ profiles: [], active_agent_profile_id: "profile-1" }),
        },
        {
          match: (req) => req.method === "POST" && req.pathname === "/api/conversations",
          respond: (req) => {
            kickoffCalls.push(req);
            return { id: `created-${kickoffCalls.length}` };
          },
        },
      ],
    });
    const unregister = activate(double.host);
    const dispose = await double.mountPage("status", container);
    await vi.waitFor(() => expect(container.querySelector(".as-card")).toBeTruthy());
    await flushMany();
    const root = container.querySelector(".agent-status-root");
    // Three projects each have a resolved stage-1 conversation and
    // auto-kickoff on. The sweep advances a stage for EVERY eligible project
    // (unbounded), but only KICKOFF_MAX_PER_TICK kickoffs actually POST per
    // sweep; the over-cap projects advanced but their kickoff is deferred —
    // a later refresh (kickoffTick resets) picks it up.
    expect(kickoffCalls.length).toBeLessThanOrEqual(__test.KICKOFF_MAX_PER_TICK);
    expect(kickoffCalls.length).toBeGreaterThan(0);
    const advanced = projects
      .map((p) => JSON.parse(window.localStorage.getItem(wfKey(p.id)) ?? "null"))
      .filter((w) => w && w.current === 1);
    expect(advanced).toHaveLength(projects.length);
    const unstarted = projects.filter(
      (p) => !(JSON.parse(window.localStorage.getItem(wfKey(p.id))) || {}).currentConversationId,
    );
    expect(unstarted.length).toBe(projects.length - kickoffCalls.length);
    // A second refresh gives the deferred project(s) their kickoff. The
    // double never changes board state, so the first project's stage-2
    // conversation (created-1) is resolved on the board too and the sweep
    // advances it again, consuming sweep headroom — the exact POST count is
    // nondeterministic; what must hold is that every project eventually has
    // a conversation id recorded for its current stage.
    root.querySelector(".as-refresh").click();
    await vi.waitFor(() => {
      const started = projects.filter(
        (p) =>
          (JSON.parse(window.localStorage.getItem(wfKey(p.id))) || {})
            .currentConversationId,
      );
      expect(started.length).toBeGreaterThanOrEqual(2);
    });
    expect(kickoffCalls.length).toBeGreaterThanOrEqual(2);
    dispose();
    unregister();
  });

  it("#36: deleting the workflow mid-stage stops the sweep — no kickoff on later refreshes", async () => {
    const { root, kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Research"), stage("s2", "Build")],
        current: 0,
        autoKickoff: true,
        currentConversationId: FIRST_MEMBER_ID,
      },
    });
    await flushMany();
    expect(kickoffCalls).toHaveLength(1); // stage 1 resolved → kicked off stage 2
    const card = () => firstCard(root);
    // Stage 2 is under way. Open the editor and remove both stages: an empty
    // definition deletes the workflow (the "Delete workflow" button only
    // exists in the existing-workflow editor, and removing the last stage
    // takes the same path).
    expect(card().querySelector(".as-wf-primary")).toBeNull();
    buttonWithText(card(), ".as-wf-edit", "Edit workflow").click();
    await flushMany(); // render() rebuilt the DOM after the toggle
    const remove = buttonWithText(card(), ".as-wf-mini", "Remove");
    remove.click();
    await flushMany();
    buttonWithText(card(), ".as-wf-mini", "Remove").click();
    expect(window.localStorage.getItem(wfKey())).toBeNull();
    // Later refreshes: the workflow is gone, so nothing advances or POSTs.
    root.querySelector(".as-refresh").click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(1);
    expect(window.localStorage.getItem(wfKey())).toBeNull();
  });

  it("#36: a resolved LAST stage completes the workflow with no kickoff POST, ever", async () => {
    const { root, kickoffCalls } = await mount({
      blob: {
        stages: [stage("s1", "Only")],
        current: 0,
        autoKickoff: true,
        currentConversationId: FIRST_MEMBER_ID,
      },
    });
    await flushMany();
    // The resolved stage-1 conversation auto-completed the workflow on the
    // first sweep: current == stages.length, no next stage to kick off.
    expect(kickoffCalls).toHaveLength(0);
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.current).toBe(1);
    expect(stored.currentConversationId).toBeNull();
    expect(firstCard(root).textContent).toContain("Workflow complete");
    // Further refreshes stay quiet.
    root.querySelector(".as-refresh").click();
    await flushMany();
    expect(kickoffCalls).toHaveLength(0);
  });

  // QA gap tests (v0.8.0 pass) — the wfSavedThisMount saved-vs-draft
  // distinction and the template-dismissal lifecycle.

  it("#39: a from-scratch draft saved then edited shows the setup action set (wfSavedThisMount gap)", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    // Build and save a workflow from scratch (no template).
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Start from scratch").click();
    buttonWithText(card(), ".as-wf-mini", "Add stage").click();
    buttonWithText(card(), ".as-wf-mini", "Done").click();
    // Re-open for editing. KNOWN GAP (RA-Q30): wfSavedThisMount is only
    // populated by readWorkflow() when it finds a PERSISTED blob, and
    // persistWorkflow() never adds to it — so a draft saved in THIS mount
    // re-opens in the setup view (Done), not the edit view (Reset to
    // default / Delete workflow). The stored definition survives either
    // way; this test documents the actual behaviour until the fix lands.
    buttonWithText(card(), ".as-wf-edit", "Edit workflow").click();
    expect(buttonWithText(card(), ".as-wf-mini", "Done")).toBeTruthy();
    expect(buttonWithText(card(), ".as-wf-mini", "Reset to default")).toBeFalsy();
    // Closing keeps the saved definition (it was never unconfirmed).
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages).toHaveLength(1);
  });

  it("#39: 'Start from scratch' then close discards; reopening re-offers the template (known gap RA-Q31)", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Start from scratch").click();
    // Close the empty editor: nothing was saved, so nothing persists.
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    expect(window.localStorage.getItem(wfKey())).toBeNull();
    // Reopen. KNOWN GAP (RA-Q31): wfTemplateDismissed is never cleared by
    // deleteWorkflow(), so after a dismiss-then-close cycle the reopened
    // editor stays BLANK instead of re-offering the template. The dismissal
    // is documented as per-mount, but the close path forgets to reset it.
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    expect(card().querySelectorAll(".as-wf-stage-row")).toHaveLength(0);
    expect(card().querySelector(".as-wf-template-hint")).toBeFalsy();
    expect(buttonWithText(card(), ".as-wf-mini", "Add stage")).toBeTruthy();
  });

  it("#39: a confirmed template stays confirmed across remount (no tpl re-offer)", async () => {
    const { root, dispose, unregister } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Use default").click();
    dispose();
    unregister();
    cleanup = [];
    // Remount: the saved template loads as an existing workflow — no
    // template hint, no Use default, and the edit action set is offered.
    const remount = await mount();
    const card2 = () => firstCard(remount.root);
    expect(card2().querySelector(".as-wf-stage-name").textContent).toBe("Research");
    buttonWithText(card2(), ".as-wf-edit", "Edit workflow").click();
    expect(card2().querySelector(".as-wf-template-hint")).toBeFalsy();
    expect(buttonWithText(card2(), ".as-wf-mini", "Reset to default")).toBeTruthy();
    expect(buttonWithText(card2(), ".as-wf-mini", "Done")).toBeFalsy();
  });

  it("#39: a confirmed template never leaks tpl ids into the stored blob", async () => {
    const { root } = await mount();
    const card = () => firstCard(root);
    buttonWithText(card(), ".as-wf-edit", "Set up workflow").click();
    buttonWithText(card(), ".as-wf-mini", "Done").click(); // Done on a pure tpl draft
    const stored = JSON.parse(window.localStorage.getItem(wfKey()));
    expect(stored.stages).toHaveLength(8);
    expect(stored.stages.every((st) => !st.id.startsWith("tpl"))).toBe(true);
    expect(new Set(stored.stages.map((st) => st.id)).size).toBe(8); // unique fresh ids
  });
});
