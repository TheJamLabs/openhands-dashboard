import { describe, it, expect } from "vitest";
import { __test } from "../extension.js";

const { classify, BUCKET_ORDER, BUCKET_META } = __test;

// Every ConversationExecutionStatus value in agent-server 1.64.1
// (research §3.2) plus defensive/future/unknown values.
const ENUM_1_64_1 = [
  "idle",
  "running",
  "paused",
  "waiting_for_confirmation",
  "finished",
  "error",
  "stuck",
  "deleting",
];

describe("classify (WL-07, R-02)", () => {
  it("maps every 1.64.1 enum value with no other inputs", () => {
    const expected = {
      idle: "idle", // rule 10
      running: "working", // rule 2
      paused: "needs_you", // rule 6
      waiting_for_confirmation: "needs_you", // rule 5
      finished: "idle", // rule 9 (plain finished)
      error: "stalled", // rule 4 (L1 divergence)
      stuck: "stalled", // rule 3 (L1 divergence)
      deleting: "other", // rule 1
    };
    for (const status of ENUM_1_64_1) {
      expect(classify({ executionStatus: status }), status).toBe(expected[status]);
    }
  });

  it("maps defensive future statuses starting/init to working", () => {
    expect(classify({ executionStatus: "starting" })).toBe("working");
    expect(classify({ executionStatus: "init" })).toBe("working");
  });

  it("maps unknown/missing/null statuses to other (rule 11)", () => {
    for (const status of ["weird", "FINISHED", "", "running ", null, undefined, 42, {}]) {
      expect(classify({ executionStatus: status }), String(status)).toBe("other");
    }
    expect(classify({})).toBe("other");
    expect(classify({})).toBe("other");
  });

  it("finished + turn=asking + unresolved → needs_you (rule 7)", () => {
    expect(classify({ executionStatus: "finished", turn: "asking", resolved: null })).toBe("needs_you");
  });

  it("finished + resolved=user → resolved (rule 8)", () => {
    expect(classify({ executionStatus: "finished", resolved: "user" })).toBe("resolved");
  });

  it("finished + resolved=auto → resolved (rule 8)", () => {
    expect(classify({ executionStatus: "finished", resolved: "auto" })).toBe("resolved");
  });

  it("rule order: resolved wins over asking (rule 8 before 7)", () => {
    expect(classify({ executionStatus: "finished", turn: "asking", resolved: "user" })).toBe("resolved");
    expect(classify({ executionStatus: "finished", turn: "asking", resolved: "auto" })).toBe("resolved");
  });

  it("all resolved × turn × finished-status combinations", () => {
    const resolvedValues = [null, "user", "auto", "bogus", undefined];
    const turnValues = [null, "asking", "finished", "bogus", undefined];
    for (const resolved of resolvedValues) {
      for (const turn of turnValues) {
        const row = { executionStatus: "finished", resolved, turn };
        const got = classify(row);
        let want;
        if (resolved === "user" || resolved === "auto") want = "resolved";
        else if (turn === "asking") want = "needs_you";
        else want = "idle";
        expect(got, JSON.stringify({ resolved, turn })).toBe(want);
      }
    }
  });

  it("stuck/error → stalled regardless of resolved/turn (rules 3–4 precede 7–8)", () => {
    for (const status of ["stuck", "error"]) {
      expect(classify({ executionStatus: status, turn: "asking", resolved: "user" })).toBe("stalled");
    }
  });

  it("deleting → other regardless of resolved/turn (rule 1 first)", () => {
    expect(classify({ executionStatus: "deleting", turn: "asking", resolved: "auto" })).toBe("other");
  });

  it("never crashes on malformed rows", () => {
    for (const row of [null, undefined, {}, { executionStatus: null }, { resolved: "user" }]) {
      expect(() => classify(row ?? {})).not.toThrow();
    }
    expect(classify(null ?? {})).toBe("other");
  });

  it("display order and labels are exactly the contract", () => {
    expect(BUCKET_ORDER).toEqual(["needs_you", "stalled", "working", "idle", "resolved", "other"]);
    expect(BUCKET_META.needs_you).toMatchObject({ label: "Needs you", emoji: "🔴" });
    expect(BUCKET_META.stalled).toMatchObject({ label: "Stalled", emoji: "🟠" });
    expect(BUCKET_META.working).toMatchObject({ label: "Working", emoji: "🟢" });
    expect(BUCKET_META.idle).toMatchObject({ label: "Idle", emoji: "🔵" });
    expect(BUCKET_META.resolved).toMatchObject({ label: "Resolved", emoji: "⚪" });
    expect(BUCKET_META.other).toMatchObject({ label: "Other", emoji: "⚫" });
  });
});