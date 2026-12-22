import { describe, expect, it } from "vitest";
import type { Board, Member, Task } from "../shared/actions";
import {
  activeWorkers,
  attentionEntries,
  blockers,
  criteriaLines,
  criteriaSummary,
  errorText,
  findMember,
  groupTasks,
  hasOpenQuestion,
  isActive,
  isClosed,
  memberLabel,
  memberTree,
  parseCommand,
  requiredText,
  startBlockedReason,
  taskAgentId,
  taskGroup,
  type LinkedAgent,
} from "../client/model";

const task = (patch: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Task",
  description: "",
  memberId: null,
  dependencies: [],
  criteria: [],
  status: "planned",
  attempt: 0,
  agentId: null,
  delivery: "none",
  question: "",
  answer: "",
  result: "",
  error: "",
  history: [],
  ...patch,
});
const member = (id: string, parentId: string | null = null, agentId = `agent-${id}`): Member => ({
  id,
  name: `Name ${id}`,
  role: "Role",
  agentId,
  parentId,
});
const board = (patch: Partial<Board> = {}): Board => ({
  revision: 1,
  workspaceId: "ws",
  projectId: "p",
  name: "Team",
  paused: false,
  maxWorkers: 2,
  members: [member("m1")],
  tasks: [],
  ...patch,
});

describe("task grouping", () => {
  it("puts open questions before review, recovery and working", () => {
    expect(taskGroup(task({ status: "working", question: "Which?" }))).toBe("input");
    expect(taskGroup(task({ status: "review" }))).toBe("review");
    expect(taskGroup(task({ status: "failed" }))).toBe("recovery");
    expect(taskGroup(task({ status: "unknown" }))).toBe("recovery");
    expect(taskGroup(task({ status: "working" }))).toBe("working");
    expect(taskGroup(task())).toBe("planned");
  });
  it("treats an answered question as no longer open", () => {
    expect(hasOpenQuestion(task({ question: "Q", answer: "A" }))).toBe(false);
    expect(hasOpenQuestion(task({ question: "  ", answer: "" }))).toBe(false);
    expect(hasOpenQuestion(task({ question: "Q" }))).toBe(true);
  });
  it("closes accepted and canceled tasks even with a dangling question", () => {
    expect(isClosed(task({ status: "accepted" }))).toBe(true);
    expect(isClosed(task({ status: "canceled", question: "Q" }))).toBe(true);
    expect(taskGroup(task({ status: "accepted", question: "Q" }))).toBe("done");
    expect(isClosed(task({ status: "failed" }))).toBe(false);
  });
  it("returns only non-empty groups in display order", () => {
    const groups = groupTasks([
      task({ id: "a", status: "accepted" }),
      task({ id: "b", status: "review" }),
      task({ id: "c", status: "review" }),
      task({ id: "d" }),
    ]);
    expect(groups.map((entry) => entry.group)).toEqual(["review", "planned", "done"]);
    expect(groups[0].tasks.map((value) => value.id)).toEqual(["b", "c"]);
  });
});

describe("criteria and members", () => {
  it("counts unchecked criteria with anything not passed or failed", () => {
    const summary = criteriaSummary(
      task({
        criteria: [
          { id: "1", text: "a", status: "passed", evidence: "" },
          { id: "2", text: "b", status: "failed", evidence: "" },
          { id: "3", text: "c", status: "not-checked", evidence: "" },
        ],
      }),
    );
    expect(summary).toEqual({ passed: 1, failed: 1, unchecked: 1, total: 3 });
  });
  it("labels missing owners clearly", () => {
    const b = board();
    expect(findMember(b, null)).toBeNull();
    expect(memberLabel(b, null)).toBe("Unassigned");
    expect(memberLabel(b, "m1")).toBe("Name m1");
    expect(memberLabel(b, "gone")).toBe("Removed member");
  });
  it("counts working and unknown attempts as occupied worker slots", () => {
    const tasks = [
      task({ id: "a", status: "working" }),
      task({ id: "b", status: "unknown" }),
      task({ id: "c", status: "review" }),
    ];
    expect(tasks.map(isActive)).toEqual([true, true, false]);
    expect(activeWorkers(board({ tasks }))).toBe(2);
  });
});

describe("blockers and start gating", () => {
  it("lists unaccepted and missing dependencies", () => {
    const b = board({
      tasks: [
        task({ id: "d1", title: "Dep", status: "review" }),
        task({ id: "d2", status: "accepted" }),
      ],
    });
    const t = task({ id: "x", dependencies: ["d1", "d2", "ghost"] });
    expect(blockers(b, t)).toEqual([
      { id: "d1", title: "Dep" },
      { id: "ghost", title: "Missing task" },
    ]);
  });
  it("explains the first reason Start is unavailable", () => {
    const owned = task({ memberId: "m1" });
    expect(startBlockedReason(board(), task())).toMatch(/Choose an owner/);
    expect(startBlockedReason(board(), task({ memberId: "gone" }))).toMatch(/removed/);
    expect(
      startBlockedReason(board({ tasks: [task({ id: "d", status: "planned" })] }), {
        ...owned,
        dependencies: ["d"],
      }),
    ).toMatch(/Waiting for Task/);
    expect(startBlockedReason(board({ paused: true }), owned)).toMatch(/paused/);
    const busy = task({ id: "other", status: "working", agentId: "agent-m1" });
    expect(startBlockedReason(board({ tasks: [busy] }), owned)).toMatch(/already has active work/);
    const full = board({
      maxWorkers: 1,
      members: [member("m1"), member("m2")],
      tasks: [task({ id: "o", status: "working", agentId: "agent-m2" })],
    });
    expect(startBlockedReason(full, owned)).toMatch(/1 of 1 worker slots/);
    expect(startBlockedReason(board(), owned)).toBeNull();
  });
  it("prefers the attempt's agent over the owner's current agent once started", () => {
    const b = board({ members: [member("m1", null, "now")] });
    expect(taskAgentId(b, task({ memberId: "m1", agentId: "before" }))).toBe("now"); // planned: the current owner
    expect(taskAgentId(b, task({ memberId: "m1", status: "review", agentId: "before" }))).toBe(
      "before",
    );
    expect(taskAgentId(b, task({ memberId: "m1", status: "review" }))).toBe("now");
    expect(taskAgentId(b, task({ memberId: null }))).toBeNull();
  });
});

describe("attention entries", () => {
  const agent = (patch: Partial<LinkedAgent>): LinkedAgent => ({
    id: "agent-m1",
    title: "Chat",
    provider: "codex",
    status: "idle",
    requiresAttention: false,
    attentionReason: null,
    ...patch,
  });
  it("emits one actionable entry per task with a stable key", () => {
    const b = board({
      tasks: [
        task({ id: "q", status: "working", question: "Which?" }),
        task({ id: "r", status: "review", memberId: "m1" }),
        task({ id: "f", status: "failed", error: "  boom " }),
        task({ id: "f2", status: "failed" }),
        task({ id: "u", status: "unknown", memberId: "m1" }),
        task({ id: "p" }),
      ],
    });
    const entries = attentionEntries(b, new Map());
    expect(entries.map((entry) => [entry.key, entry.kind])).toEqual([
      ["q:q", "question"],
      ["r:r", "review"],
      ["f:f", "failed"],
      ["f:f2", "failed"],
      ["u:u", "unknown"],
    ]);
    expect(entries[2].detail).toBe("boom");
    expect(entries[3].detail).toMatch(/attempt failed/);
  });
  it("lists a permission request once per conversation", () => {
    const b = board({ members: [member("m1", null, "shared"), member("m2", null, "shared")] });
    const agents = new Map([
      ["shared", agent({ id: "shared", requiresAttention: true, attentionReason: "permission" })],
    ]);
    const entries = attentionEntries(b, agents);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "permission", agentId: "shared", taskId: null });
    const finished = new Map([
      ["shared", agent({ id: "shared", requiresAttention: true, attentionReason: "finished" })],
    ]);
    expect(attentionEntries(b, finished)).toEqual([]);
  });
});

describe("member tree", () => {
  it("orders children under parents with depth", () => {
    const tree = memberTree([member("c", "b"), member("a"), member("b", "a")]);
    expect(tree.map((node) => [node.member.id, node.depth])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ]);
  });
  it("roots members whose parent is missing and survives cycles", () => {
    const orphan = memberTree([member("a", "ghost")]);
    expect(orphan).toEqual([{ member: member("a", "ghost"), depth: 0 }]);
    const cyclic = memberTree([member("a", "b"), member("b", "a")]);
    expect(cyclic.map((node) => node.member.id).sort()).toEqual(["a", "b"]);
  });
});

describe("input helpers", () => {
  it("validates required text against the host limit", () => {
    expect(requiredText("  ", "a name")).toBe("Enter a name.");
    expect(requiredText("x".repeat(161), "a name")).toBe("Keep a name to 160 characters.");
    expect(requiredText(" ok ", "a name")).toBeNull();
    expect(requiredText("x".repeat(160), "a name")).toBeNull();
  });
  it("splits criteria by line and drops blanks", () => {
    expect(criteriaLines(" one \n\n  \ntwo")).toEqual(["one", "two"]);
  });
  it("shows the first schema problem with its field path", () => {
    const bad = parseCommand({ kind: "start", taskId: "" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toMatch(/^Check taskId:/);
    const good = parseCommand({ kind: "start", taskId: " t " });
    expect(good).toEqual({ ok: true, command: { kind: "start", taskId: "t" } });
  });
  it("falls back when an error carries no message", () => {
    expect(errorText(new Error("TEAMS_CONFLICT: x"))).toBe("TEAMS_CONFLICT: x");
    expect(errorText(new Error(""))).toBe("The computer did not return a reason.");
    expect(errorText("string")).toBe("The computer did not return a reason.");
  });
});
