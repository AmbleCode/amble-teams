import { describe, expect, it } from "vitest";
import { boardSchema, changeTeams, commandSchema, readTeams, taskSchema } from "../shared/actions";

const task = {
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
};
const board = {
  revision: 0,
  workspaceId: "ws",
  projectId: "p",
  name: "Team",
  paused: false,
  maxWorkers: 1,
  members: [],
  tasks: [],
};

describe("teams RPC declarations", () => {
  it("keeps the wire names the host routes on", () => {
    expect(readTeams.name).toBe("teams.read");
    expect(changeTeams.name).toBe("teams.change");
  });
  it("rejects unknown fields and empty workspace ids on read", () => {
    expect(readTeams.input.safeParse({ workspaceId: "ws" }).success).toBe(true);
    expect(readTeams.input.safeParse({ workspaceId: "  " }).success).toBe(false);
    expect(readTeams.input.safeParse({ workspaceId: "ws", extra: 1 }).success).toBe(false);
    expect(readTeams.input.safeParse({ workspaceId: "x".repeat(161) }).success).toBe(false);
  });
  it("requires a non-negative integer revision on change", () => {
    const command = { kind: "start", taskId: "t" };
    const ok = changeTeams.input.safeParse({ workspaceId: "ws", revision: 0, command });
    expect(ok.success).toBe(true);
    for (const revision of [-1, 1.5, "1"]) {
      expect(changeTeams.input.safeParse({ workspaceId: "ws", revision, command }).success).toBe(
        false,
      );
    }
    expect(changeTeams.input.safeParse({ workspaceId: "ws", command }).success).toBe(false);
  });
});

describe("command schema", () => {
  it("accepts one valid example of every command kind", () => {
    const examples = [
      { kind: "configure", name: "Team", paused: false, maxWorkers: 3 },
      { kind: "addMember", name: "A", role: "R", agentId: "a", parentId: null },
      { kind: "removeMember", memberId: "m" },
      {
        kind: "addTask",
        title: "T",
        description: "",
        memberId: null,
        dependencies: [],
        criteria: ["done"],
      },
      { kind: "assign", taskId: "t", memberId: "m" },
      { kind: "start", taskId: "t" },
      { kind: "cancel", taskId: "t" },
      { kind: "accept", taskId: "t" },
      { kind: "retry", taskId: "t" },
      { kind: "review", taskId: "t", result: "ok" },
      { kind: "question", taskId: "t", question: "?" },
      { kind: "answer", taskId: "t", answer: "yes" },
      { kind: "criterion", taskId: "t", criterionId: "c", status: "passed", evidence: "ran" },
    ];
    for (const example of examples) expect(commandSchema.safeParse(example).success).toBe(true);
    expect(new Set(examples.map((e) => e.kind)).size).toBe(13);
  });
  it("rejects unknown kinds, extra keys and missing ids", () => {
    expect(commandSchema.safeParse({ kind: "delete", taskId: "t" }).success).toBe(false);
    expect(commandSchema.safeParse({ kind: "start", taskId: "t", extra: true }).success).toBe(
      false,
    );
    expect(commandSchema.safeParse({ kind: "start" }).success).toBe(false);
    expect(commandSchema.safeParse({ kind: "start", taskId: "" }).success).toBe(false);
  });
  it("bounds worker count, criteria count and text length", () => {
    const configure = (maxWorkers: number) =>
      commandSchema.safeParse({ kind: "configure", name: "T", paused: false, maxWorkers });
    expect(configure(0).success).toBe(false);
    expect(configure(8).success).toBe(true);
    expect(configure(9).success).toBe(false);
    expect(configure(1.5).success).toBe(false);
    const addTask = (criteria: string[], description = "") =>
      commandSchema.safeParse({
        kind: "addTask",
        title: "T",
        description,
        memberId: null,
        dependencies: [],
        criteria,
      });
    expect(addTask(Array.from({ length: 30 }, () => "c")).success).toBe(true);
    expect(addTask(Array.from({ length: 31 }, () => "c")).success).toBe(false);
    expect(addTask([""]).success).toBe(false);
    expect(addTask([], "x".repeat(16000)).success).toBe(true);
    expect(addTask([], "x".repeat(16001)).success).toBe(false);
  });
  it("trims ids and titles before validating", () => {
    const parsed = commandSchema.parse({ kind: "start", taskId: "  t1  " });
    expect(parsed).toEqual({ kind: "start", taskId: "t1" });
  });
  it("only allows the three recorded criterion states", () => {
    const check = (status: string) =>
      commandSchema.safeParse({
        kind: "criterion",
        taskId: "t",
        criterionId: "c",
        status,
        evidence: "",
      }).success;
    expect(check("not-checked") && check("passed") && check("failed")).toBe(true);
    expect(check("skipped")).toBe(false);
  });
});

describe("board and task schemas", () => {
  it("accepts a minimal board and defaults task history", () => {
    expect(boardSchema.parse(board)).toEqual(board);
    expect(taskSchema.parse(task).history).toEqual([]);
  });
  it("rejects boards beyond the documented limits", () => {
    expect(boardSchema.safeParse({ ...board, maxWorkers: 9 }).success).toBe(false);
    expect(boardSchema.safeParse({ ...board, revision: -1 }).success).toBe(false);
    const member = { id: "m", name: "n", role: "r", agentId: "a", parentId: null };
    const members = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ ...member, id: `m${index}` }));
    expect(boardSchema.safeParse({ ...board, members: members(20) }).success).toBe(true);
    expect(boardSchema.safeParse({ ...board, members: members(21) }).success).toBe(false);
    const tasks = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ ...task, id: `t${index}` }));
    expect(boardSchema.safeParse({ ...board, tasks: tasks(100) }).success).toBe(true);
    expect(boardSchema.safeParse({ ...board, tasks: tasks(101) }).success).toBe(false);
  });
  it("rejects unknown fields and statuses so stored data cannot smuggle state", () => {
    expect(boardSchema.safeParse({ ...board, secret: 1 }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, status: "done" }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, delivery: "sent" }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, attempt: -1 }).success).toBe(false);
  });
});
