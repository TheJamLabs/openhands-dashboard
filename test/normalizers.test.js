import { describe, it, expect } from "vitest";
import { __test } from "../extension.js";
import { loadFixture } from "./host-double.js";

const { normalizeProjectConversation, normalizeSearchItem, normalizeProject, capAsk, pickArray, ASK_DISPLAY_CAP } = __test;

const edge = loadFixture("edge-cases.json");

describe("pickArray (tolerant list reading)", () => {
  it("reads items first, falls back to conversations, accepts top-level arrays", () => {
    expect(pickArray({ items: [1], conversations: [2] }, ["items", "conversations"])).toEqual([1]);
    expect(pickArray({ conversations: [2] }, ["items", "conversations"])).toEqual([2]);
    expect(pickArray([3], ["items"])).toEqual([3]);
    expect(pickArray({}, ["items", "conversations"])).toBe(null);
    expect(pickArray(null, ["items"])).toBe(null);
    expect(pickArray("nope", ["items"])).toBe(null);
  });
});

describe("capAsk (B1 ask-tag validation)", () => {
  it("missing / non-string → null", () => {
    expect(capAsk(undefined)).toBe(null);
    expect(capAsk(null)).toBe(null);
    expect(capAsk(42)).toBe(null);
  });
  it("empty string → null", () => {
    expect(capAsk("")).toBe(null);
  });
  it("whitespace-only → null", () => {
    expect(capAsk("   ")).toBe(null);
    expect(capAsk("\t\n ")).toBe(null);
  });
  it("valid string passes through trimmed", () => {
    expect(capAsk("  Should I use postgres?  ")).toBe("Should I use postgres?");
  });
  it(`strings longer than ${ASK_DISPLAY_CAP} chars are capped with an ellipsis`, () => {
    const long = "A".repeat(ASK_DISPLAY_CAP + 50);
    const capped = capAsk(long);
    expect(capped).toHaveLength(ASK_DISPLAY_CAP + 1); // 200 chars + ellipsis
    expect(capped.endsWith("…")).toBe(true);
    expect(capped.startsWith("A".repeat(ASK_DISPLAY_CAP))).toBe(true);
  });
  it("exactly 200 chars is untouched", () => {
    const exact = "B".repeat(ASK_DISPLAY_CAP);
    expect(capAsk(exact)).toBe(exact);
  });
});

describe("normalizeSearchItem (fallback tag mapping)", () => {
  it("maps resolved/turn/ask from tags (B1) and project from tags.project", () => {
    const row = normalizeSearchItem({
      id: "s1",
      title: "Asking",
      execution_status: "finished",
      updated_at: "2026-12-06T15:00:00Z",
      tags: { project: "proj-x", turn: "asking", ask: "Which DB?", resolved: null },
    });
    expect(row).toMatchObject({
      id: "s1",
      title: "Asking",
      executionStatus: "finished",
      turn: "asking",
      ask: "Which DB?",
      projectId: "proj-x",
      resolved: null,
      isCoordinator: false, // RA1: no coordinator flag in fallback mode
    });
    expect(row.bucket).toBe("needs_you");
  });

  it("invalid resolved/turn tag values are ignored (tv-1 → idle)", () => {
    const item = edge.search_tag_validation.items[0];
    const row = normalizeSearchItem(item);
    expect(row.resolved).toBe(null);
    expect(row.turn).toBe(null);
    expect(row.bucket).toBe("idle");
  });

  it("valid resolved tag wins over asking (tv-2 → resolved)", () => {
    const item = edge.search_tag_validation.items[1];
    const row = normalizeSearchItem(item);
    expect(row.resolved).toBe("auto");
    expect(row.turn).toBe("asking");
    expect(row.bucket).toBe("resolved");
  });

  it("ask edge cases from page 2: whitespace → null, empty → null, over-length → capped", () => {
    const items = edge.search_page_2.items;
    const pgE = items.find((i) => i.id === "pg-e");
    const pgF = items.find((i) => i.id === "pg-f");
    const pgG = items.find((i) => i.id === "pg-g");
    expect(normalizeSearchItem(pgE).ask).toBe(null); // whitespace-only
    expect(normalizeSearchItem(pgF).ask).toBe(null); // empty string
    const capped = normalizeSearchItem(pgG).ask;
    expect(capped).toHaveLength(ASK_DISPLAY_CAP + 1); // 219-char source capped
    expect(capped.endsWith("…")).toBe(true);
  });

  it("missing id / malformed items are dropped", () => {
    expect(normalizeSearchItem({ title: "no id" })).toBe(null);
    expect(normalizeSearchItem(null)).toBe(null);
    expect(normalizeSearchItem("string")).toBe(null);
  });

  it("missing tags object is tolerated; missing title → (untitled)", () => {
    const row = normalizeSearchItem({ id: "s2", execution_status: "running" });
    expect(row).toMatchObject({ id: "s2", title: "(untitled)", projectId: null, ask: null });
    expect(row.bucket).toBe("working");
  });
});

describe("normalizeProjectConversation (projects mode)", () => {
  it("maps fields and flags the coordinator when told", () => {
    const raw = edge.project_conversations_coordinator_in_both.conversations[1];
    const row = normalizeProjectConversation(raw, { isCoordinator: true });
    expect(row).toMatchObject({ id: "member-1", title: "ProjDup member running", isCoordinator: true });
    expect(row.bucket).toBe("working");
  });

  it("maps ask from the top-level field (projects mode)", () => {
    const row = normalizeProjectConversation({
      conversation_id: "pc-1",
      execution_status: "finished",
      turn: "asking",
      ask: "  Approve migration?  ",
    });
    expect(row.ask).toBe("Approve migration?");
    expect(row.bucket).toBe("needs_you");
  });

  it("missing conversation_id / malformed items are dropped", () => {
    expect(normalizeProjectConversation({ title: "no id" })).toBe(null);
    expect(normalizeProjectConversation(null)).toBe(null);
  });
});

describe("normalizeProject", () => {
  it("drops malformed entries from projects_malformed and keeps the valid one", () => {
    const normalized = edge.projects_malformed.projects.map(normalizeProject).filter(Boolean);
    expect(normalized).toEqual([
      { id: "ok-1", name: "Ok Project", description: "", coordinatorConversationId: null },
    ]);
  });

  it("falls back to id for a missing name", () => {
    expect(normalizeProject({ id: "p-x" })).toMatchObject({ id: "p-x", name: "p-x" });
  });
});

describe("search response shapes", () => {
  it("reads items under the conversations key (search_malformed_keys)", () => {
    const body = edge.search_malformed_keys;
    const items = pickArray(body, ["items", "conversations"]);
    expect(items).toHaveLength(1);
    expect(normalizeSearchItem(items[0]).projectId).toBe("proj-alt");
  });

  it("tolerates a body with no list at all (search_missing_keys)", () => {
    expect(pickArray(edge.search_missing_keys, ["items", "conversations"])).toBe(null);
  });
});
describe("lastActivityIso (#32: project last-activity derivation)", () => {
  const { lastActivityIso } = __test;

  it("returns the most recent updatedAt across rows", () => {
    const rows = [
      { updatedAt: "2026-12-06T10:00:00Z" },
      { updatedAt: "2026-12-06T12:30:00Z" },
      { updatedAt: "2026-12-06T11:15:00Z" },
    ];
    expect(lastActivityIso(rows)).toBe("2026-12-06T12:30:00Z");
  });

  it("returns null for empty input", () => {
    expect(lastActivityIso([])).toBeNull();
  });

  it("ignores missing, non-string, and junk timestamps", () => {
    const rows = [
      { updatedAt: null },
      { updatedAt: "" },
      { updatedAt: 12345 },
      { updatedAt: "not-a-date" },
      {},
      null,
    ];
    expect(lastActivityIso(rows)).toBeNull();
  });

  it("picks the parseable timestamp when junk is mixed in", () => {
    const rows = [
      { updatedAt: "garbage" },
      { updatedAt: "2026-12-06T09:00:00Z" },
      { updatedAt: "also-bad" },
    ];
    expect(lastActivityIso(rows)).toBe("2026-12-06T09:00:00Z");
  });

  it("returns the single row's timestamp", () => {
    expect(lastActivityIso([{ updatedAt: "2026-12-06T08:00:00Z" }])).toBe(
      "2026-12-06T08:00:00Z",
    );
  });
});

describe("projectRepo (#33: GitHub repo derivation from pull_requests)", () => {
  const { projectRepo } = __test;

  it("returns owner/repo from the first well-formed pull request", () => {
    const rows = [
      { pullRequests: [] },
      { pullRequests: [{ owner: "TheJamLabs", repo: "cool-app", number: 3 }] },
      { pullRequests: [{ owner: "other", repo: "repo", number: 1 }] },
    ];
    expect(projectRepo(rows)).toEqual({ owner: "TheJamLabs", repo: "cool-app" });
  });

  it("returns null when no row has pull requests", () => {
    expect(projectRepo([{ pullRequests: [] }, {}])).toBeNull();
  });

  it("skips junk entries and finds the valid one", () => {
    const rows = [
      { pullRequests: [null, "nope", { owner: "", repo: "x" }, { owner: "o", repo: "" }] },
      { pullRequests: [{ owner: "acme", repo: "widgets" }] },
    ];
    expect(projectRepo(rows)).toEqual({ owner: "acme", repo: "widgets" });
  });

  it("returns null for empty input", () => {
    expect(projectRepo([])).toBeNull();
  });
});

describe("agentProgress (#33: settled-share indicator)", () => {
  const { agentProgress } = __test;

  it("computes resolved+idle share of the total", () => {
    const counts = { needs_you: 1, stalled: 1, working: 1, idle: 1, resolved: 1, other: 0 };
    expect(agentProgress(counts, 5)).toBeCloseTo(0.4); // 2 of 5
  });

  it("returns null for an empty project", () => {
    expect(agentProgress({ resolved: 0, idle: 0 }, 0)).toBeNull();
  });

  it("handles all-settled and none-settled", () => {
    expect(agentProgress({ resolved: 2, idle: 2 }, 4)).toBe(1);
    expect(agentProgress({ working: 2, needs_you: 1 }, 3)).toBe(0);
  });
});
