import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PluginHandlerContext } from "@amble/plugin/server";
import { afterEach, expect, it } from "vitest";
import type { Board, Command } from "../shared/actions";
import { createTeamService } from "../server/service";
import { createBoardStore } from "../server/store";

type PaseoApi = PluginHandlerContext["paseo"];
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

interface AgentState {
  workspaceId: string;
  busy?: boolean;
  archivedAt?: string | null;
  failSend?: boolean;
}
async function setup(options: { agentCount?: number } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "amble-teams-rules-"));
  roots.push(root);
  const store = createBoardStore(root);
  const agents = new Map<string, AgentState>();
  for (let i = 1; i <= (options.agentCount ?? 3); i++) agents.set(`a${i}`, { workspaceId: "ws" });
  const archiving = new Set<string>();
  const sent: { agent: string; text: string; options: unknown }[] = [];
  const paseo = {
    workspaces: {
      ref: (id: string) => ({
        refresh: async () =>
          id.startsWith("ws") && id !== "ws-missing"
            ? {
                id,
                projectId: `project-of-${id}`,
                archivedAt: null,
                archivingAt: archiving.has(id) ? "now" : null,
              }
            : null,
      }),
    },
    agents: {
      ref: (id: string) => ({
        refresh: async () =>
          agents.has(id)
            ? {
                agent: {
                  id,
                  workspaceId: agents.get(id)!.workspaceId,
                  archivedAt: agents.get(id)!.archivedAt ?? null,
                },
              }
            : null,
        get activeTurn() {
          return agents.get(id)?.busy ? { turnId: "turn" } : null;
        },
        get status() {
          return agents.get(id)?.busy ? "running" : "idle";
        },
        send: async (text: string, opts: unknown) => {
          if (agents.get(id)?.failSend) throw new Error("offline");
          sent.push({ agent: id, text, options: opts });
        },
        stop: async () => {
          agents.get(id)!.busy = false;
        },
      }),
    },
  } as unknown as PaseoApi;
  let n = 0;
  const service = createTeamService(store, () => `id-${++n}`);
  let board: Board = await service.read("ws", paseo);
  const change = async (command: Command) => {
    board = await service.change("ws", board.revision, command, paseo);
    return board;
  };
  const addMember = async (agentId: string, parentId: string | null = null) => {
    await change({ kind: "addMember", name: agentId, role: "Role", agentId, parentId });
    return board.members.at(-1)!.id;
  };
  const addTask = async (memberId: string | null = null, dependencies: string[] = []) => {
    await change({
      kind: "addTask",
      title: "T",
      description: "D",
      memberId,
      dependencies,
      criteria: ["c1"],
    });
    return board.tasks.at(-1)!.id;
  };
  return {
    root,
    store,
    service,
    paseo,
    agents,
    archiving,
    sent,
    change,
    addMember,
    addTask,
    board: () => board,
  };
}
const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: Error) => error.message.split(":")[0],
  );

it("starts every team empty, unpaused and single-worker", async () => {
  const s = await setup();
  expect(s.board()).toMatchObject({
    revision: 0,
    name: "My team",
    paused: false,
    maxWorkers: 1,
    members: [],
    tasks: [],
    projectId: "project-of-ws",
  });
});

it("refuses missing and archiving workspaces", async () => {
  const s = await setup();
  expect(await code(s.service.read("ws-missing", s.paseo))).toBe("TEAMS_SCOPE_DENIED");
  s.archiving.add("ws-closing");
  expect(await code(s.service.read("ws-closing", s.paseo))).toBe("TEAMS_SCOPE_DENIED");
});

it("rejects archived or missing conversations when adding a member", async () => {
  const s = await setup();
  s.agents.get("a1")!.archivedAt = "yesterday";
  expect(
    await code(
      s.change({ kind: "addMember", name: "n", role: "r", agentId: "a1", parentId: null }),
    ),
  ).toBe("TEAMS_SCOPE_DENIED");
  expect(
    await code(
      s.change({ kind: "addMember", name: "n", role: "r", agentId: "nope", parentId: null }),
    ),
  ).toBe("TEAMS_SCOPE_DENIED");
  expect(s.board().members).toHaveLength(0);
});

it("refuses duplicate agents, unknown parents and the 21st member", async () => {
  const s = await setup({ agentCount: 22 });
  await s.addMember("a1");
  expect(
    await code(
      s.change({ kind: "addMember", name: "n", role: "r", agentId: "a1", parentId: null }),
    ),
  ).toBe("TEAMS_DUPLICATE");
  expect(
    await code(
      s.change({ kind: "addMember", name: "n", role: "r", agentId: "a2", parentId: "ghost" }),
    ),
  ).toBe("TEAMS_MEMBER_MISSING");
  for (let i = 2; i <= 20; i++) await s.addMember(`a${i}`);
  expect(s.board().members).toHaveLength(20);
  expect(
    await code(
      s.change({ kind: "addMember", name: "n", role: "r", agentId: "a21", parentId: null }),
    ),
  ).toBe("TEAMS_LIMIT");
});

it("removing a member reparents children and unassigns tasks but keeps the tasks", async () => {
  const s = await setup();
  const lead = await s.addMember("a1");
  const child = await s.addMember("a2", lead);
  const taskId = await s.addTask(lead);
  await s.change({ kind: "removeMember", memberId: lead });
  expect(s.board().members.find((m) => m.id === child)!.parentId).toBeNull();
  expect(s.board().tasks.find((t) => t.id === taskId)!.memberId).toBeNull();
  expect(await code(s.change({ kind: "removeMember", memberId: lead }))).toBe(
    "TEAMS_MEMBER_MISSING",
  );
});

it("will not remove a member with active work or lower capacity below active work", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  await s.change({ kind: "start", taskId: t });
  expect(await code(s.change({ kind: "removeMember", memberId: m }))).toBe("TEAMS_BUSY");
  await s.change({ kind: "configure", name: "Renamed", paused: false, maxWorkers: 2 });
  const second = await s.addTask(await s.addMember("a2"));
  await s.change({ kind: "start", taskId: second });
  expect(await code(s.change({ kind: "configure", name: "x", paused: false, maxWorkers: 1 }))).toBe(
    "TEAMS_BUSY",
  );
  expect(s.board().name).toBe("Renamed");
});

it("addTask validates owner and dependencies, dedupes dependencies and mints criterion ids", async () => {
  const s = await setup();
  const dep = await s.addTask();
  expect(await code(s.addTask("ghost"))).toBe("TEAMS_MEMBER_MISSING");
  expect(await code(s.addTask(null, ["ghost"]))).toBe("TEAMS_TASK_MISSING");
  await s.addTask(null, [dep, dep]);
  const created = s.board().tasks.at(-1)!;
  expect(created.dependencies).toEqual([dep]);
  expect(created.criteria[0]).toMatchObject({ status: "not-checked", evidence: "" });
  expect(created.status).toBe("planned");
});

it("caps retained tasks at 100", async () => {
  const s = await setup();
  for (let i = 0; i < 100; i++) await s.addTask();
  expect(await code(s.addTask())).toBe("TEAMS_LIMIT");
});

it("rejects a stale revision before looking up the task, and an unknown task id", async () => {
  const s = await setup();
  const before = s.board().revision;
  expect(
    await code(s.service.change("ws", before + 5, { kind: "start", taskId: "x" }, s.paseo)),
  ).toBe("TEAMS_CONFLICT");
  expect(await code(s.service.change("ws", before, { kind: "start", taskId: "x" }, s.paseo))).toBe(
    "TEAMS_TASK_MISSING",
  );
  const t = await s.addTask();
  expect(await code(s.service.change("ws", 0, { kind: "start", taskId: t }, s.paseo))).toBe(
    "TEAMS_CONFLICT",
  );
  expect((await s.service.read("ws", s.paseo)).revision).toBe(s.board().revision);
});

it("start requires owner, planned state and accepted dependencies, and sends one marked prompt", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const unowned = await s.addTask();
  expect(await code(s.change({ kind: "start", taskId: unowned }))).toBe("TEAMS_UNASSIGNED");
  const dep = await s.addTask(m);
  const blocked = await s.addTask(m, [dep]);
  expect(await code(s.change({ kind: "start", taskId: blocked }))).toBe("TEAMS_DEPENDENCY");
  await s.change({ kind: "start", taskId: dep });
  expect(await code(s.change({ kind: "start", taskId: dep }))).toBe("TEAMS_STATE");
  expect(s.sent).toHaveLength(1);
  expect(s.sent[0].text).toContain(`[Amble Teams ${dep} attempt 1]`);
  expect(s.sent[0].text).toContain("Role: Role");
  expect(s.sent[0].text).toContain("- c1");
  expect(s.sent[0].options).toEqual({ messageId: `amble-teams-${dep}-1` });
});

it("includes the recorded decision in a restarted assignment", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  await s.change({ kind: "question", taskId: t, question: "Which branch?" });
  await s.change({ kind: "answer", taskId: t, answer: "use main" });
  await s.change({ kind: "start", taskId: t });
  expect(s.sent[0].text).toContain("Recorded decision: use main");
});

it("a new question clears its previous answer", async () => {
  const s = await setup();
  const t = await s.addTask();
  await s.change({ kind: "answer", taskId: t, answer: "old" });
  await s.change({ kind: "question", taskId: t, question: "New?" });
  expect(s.board().tasks[0]).toMatchObject({ question: "New?", answer: "" });
});

it("marks the attempt unknown, not failed, when the send throws", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  s.agents.get("a1")!.failSend = true;
  await s.change({ kind: "start", taskId: t });
  expect(s.board().tasks[0]).toMatchObject({ status: "unknown", delivery: "unknown", attempt: 1 });
  expect(s.board().tasks[0].error).toMatch(/could not be confirmed/);
  expect(await code(s.change({ kind: "start", taskId: t }))).toBe("TEAMS_STATE");
});

it("assign is blocked while a task is active", async () => {
  const s = await setup();
  const a = await s.addMember("a1");
  const b = await s.addMember("a2");
  const t = await s.addTask(a);
  await s.change({ kind: "assign", taskId: t, memberId: b });
  expect(s.board().tasks[0].memberId).toBe(b);
  await s.change({ kind: "start", taskId: t });
  expect(await code(s.change({ kind: "assign", taskId: t, memberId: a }))).toBe("TEAMS_BUSY");
  expect(await code(s.change({ kind: "assign", taskId: t, memberId: "ghost" }))).toBe("TEAMS_BUSY");
});

it("review, accept and criterion checks follow the state machine", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  expect(await code(s.change({ kind: "review", taskId: t, result: "r" }))).toBe("TEAMS_STATE");
  expect(await code(s.change({ kind: "accept", taskId: t }))).toBe("TEAMS_STATE");
  await s.change({ kind: "start", taskId: t });
  s.agents.get("a1")!.busy = true;
  expect(await code(s.change({ kind: "review", taskId: t, result: "r" }))).toBe("TEAMS_BUSY");
  s.agents.get("a1")!.busy = false;
  await s.change({ kind: "review", taskId: t, result: "done" });
  expect(s.board().tasks[0]).toMatchObject({ status: "review", result: "done" });
  const criterionId = s.board().tasks[0].criteria[0].id;
  expect(
    await code(
      s.change({ kind: "criterion", taskId: t, criterionId, status: "passed", evidence: "  " }),
    ),
  ).toBe("TEAMS_EVIDENCE");
  expect(
    await code(
      s.change({
        kind: "criterion",
        taskId: t,
        criterionId: "ghost",
        status: "failed",
        evidence: "x",
      }),
    ),
  ).toBe("TEAMS_CRITERION_MISSING");
  await s.change({
    kind: "criterion",
    taskId: t,
    criterionId,
    status: "passed",
    evidence: "ran it",
  });
  await s.change({
    kind: "criterion",
    taskId: t,
    criterionId,
    status: "not-checked",
    evidence: "",
  });
  expect(s.board().tasks[0].criteria[0].status).toBe("not-checked");
  await s.change({ kind: "accept", taskId: t });
  expect(s.board().tasks[0].status).toBe("accepted");
  expect(await code(s.change({ kind: "review", taskId: t, result: "again" }))).toBe("TEAMS_STATE");
});

it("cancel stops the host turn, and refuses on a task with nothing running", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  expect(await code(s.change({ kind: "cancel", taskId: t }))).toBe("TEAMS_STATE");
  await s.change({ kind: "start", taskId: t });
  await s.change({ kind: "cancel", taskId: t });
  expect(s.board().tasks[0].status).toBe("canceled");
});

it("retry keeps every earlier attempt, resets checks and caps history at 30", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  expect(await code(s.change({ kind: "retry", taskId: t }))).toBe("TEAMS_STATE");
  await s.change({ kind: "start", taskId: t });
  await s.change({ kind: "review", taskId: t, result: "first" });
  const criterionId = s.board().tasks[0].criteria[0].id;
  await s.change({ kind: "criterion", taskId: t, criterionId, status: "failed", evidence: "bad" });
  await s.change({ kind: "retry", taskId: t });
  const retried = s.board().tasks[0];
  expect(retried).toMatchObject({ status: "planned", delivery: "none", result: "" });
  expect(retried.criteria[0]).toMatchObject({ status: "not-checked", evidence: "" });
  expect(retried.history).toHaveLength(1);
  expect(retried.history[0]).toMatchObject({ attempt: 1, result: "first", status: "review" });
  expect(retried.history[0].criteria[0]).toMatchObject({ status: "failed", evidence: "bad" });
  for (let i = 0; i < 29; i++) {
    await s.change({ kind: "start", taskId: t });
    await s.change({ kind: "review", taskId: t, result: `r${i}` });
    await s.change({ kind: "retry", taskId: t });
  }
  expect(s.board().tasks[0].history).toHaveLength(30);
  await s.change({ kind: "start", taskId: t });
  await s.change({ kind: "review", taskId: t, result: "last" });
  expect(await code(s.change({ kind: "retry", taskId: t }))).toBe("TEAMS_LIMIT");
});

it("serializes concurrent changes so only one stale-revision write wins", async () => {
  const s = await setup();
  const revision = s.board().revision;
  const command = { kind: "configure", name: "A", paused: false, maxWorkers: 1 } as const;
  const results = await Promise.allSettled([
    s.service.change("ws", revision, command, s.paseo),
    s.service.change("ws", revision, { ...command, name: "B" }, s.paseo),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect((await s.service.read("ws", s.paseo)).revision).toBe(revision + 1);
});

it("refuses work after dispose", async () => {
  const s = await setup();
  await s.service.dispose();
  expect(await code(s.service.read("ws", s.paseo))).toBe("TEAMS_UNAVAILABLE");
});

it("limits one session to 100 distinct workspaces", async () => {
  const s = await setup();
  for (let i = 0; i < 99; i++) await s.service.read(`ws-${i}`, s.paseo);
  expect(await code(s.service.read("ws-over", s.paseo))).toBe("TEAMS_LIMIT");
  expect(await code(s.service.read("ws", s.paseo))).toBe("ok");
});

it("keeps boards for different workspaces apart", async () => {
  const s = await setup();
  await s.change({ kind: "configure", name: "First", paused: true, maxWorkers: 2 });
  const other = await s.service.read("ws-other", s.paseo);
  expect(other).toMatchObject({ name: "My team", paused: false });
  expect(await readdir(s.root)).toHaveLength(1);
});

it("ignores turn-end events for workspaces the session has not opened", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  await s.change({ kind: "start", taskId: t });
  const event = {
    agent: { id: "a1", workspaceId: "never-opened" },
    outcome: { kind: "completed" },
    timeline: [],
  };
  await s.service.ended(event as never, s.paseo);
  expect((await s.store.read("ws", "project-of-ws")).tasks[0].status).toBe("working");
});

it("records failed and canceled turn outcomes against the exact message", async () => {
  for (const [kind, status] of [
    ["failed", "failed"],
    ["canceled", "canceled"],
  ] as const) {
    const s = await setup();
    const m = await s.addMember("a1");
    const t = await s.addTask(m);
    await s.change({ kind: "start", taskId: t });
    const text = s.sent[0].text;
    await s.service.ended(
      {
        agent: { id: "a1", workspaceId: "ws" },
        outcome: { kind },
        timeline: [
          { type: "user_message", clientMessageId: `amble-teams-${t}-1`, text },
          { type: "assistant_message", text: "partial" },
        ],
      } as never,
      s.paseo,
    );
    const stored = (await s.store.read("ws", "project-of-ws")).tasks[0];
    expect(stored).toMatchObject({ status, delivery: "observed", result: "partial" });
    if (kind === "failed") expect(stored.error).toMatch(/failed turn/);
  }
});

it("does not attribute a turn whose message id does not match", async () => {
  const s = await setup();
  const m = await s.addMember("a1");
  const t = await s.addTask(m);
  await s.change({ kind: "start", taskId: t });
  await s.service.ended(
    {
      agent: { id: "a1", workspaceId: "ws" },
      outcome: { kind: "completed" },
      timeline: [{ type: "user_message", clientMessageId: "someone-else", text: s.sent[0].text }],
    } as never,
    s.paseo,
  );
  expect((await s.store.read("ws", "project-of-ws")).tasks[0].status).toBe("working");
});

it("store: writes private atomic files and rejects corrupt content", async () => {
  const s = await setup();
  await s.change({ kind: "configure", name: "Saved", paused: false, maxWorkers: 1 });
  const files = await readdir(s.root);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatch(/^[0-9a-f]{64}\.json$/);
  expect(files.some((name) => name.endsWith(".tmp"))).toBe(false);
  const file = path.join(s.root, files[0]);
  const mode = (await stat(file)).mode & 0o777;
  if (process.platform !== "win32") expect(mode).toBe(0o600);
  const document = JSON.parse(await readFile(file, "utf8"));
  expect(document.version).toBe(1);
  await writeFile(
    file,
    JSON.stringify({ version: 1, board: { ...document.board, maxWorkers: 99 } }),
  );
  expect(await code(s.store.read("ws", "project-of-ws"))).not.toBe("ok");
  await writeFile(file, "{not json");
  expect(await code(s.store.read("ws", "project-of-ws"))).not.toBe("ok");
});

it("store: refuses oversize files and oversize writes", async () => {
  const s = await setup();
  await s.change({ kind: "configure", name: "Saved", paused: false, maxWorkers: 1 });
  const file = path.join(s.root, (await readdir(s.root))[0]);
  await writeFile(file, "x".repeat(2 * 1024 * 1024 + 1));
  expect(await code(s.store.read("ws", "project-of-ws"))).toBe("TEAMS_DATA_LIMIT");
  const big = "x".repeat(16000);
  const task = (id: number) => ({
    id: `t${id}`,
    title: "T",
    description: big,
    memberId: null,
    dependencies: [],
    criteria: [],
    status: "planned" as const,
    attempt: 0,
    agentId: null,
    delivery: "none" as const,
    question: big,
    answer: big,
    result: big,
    error: big,
    history: [],
  });
  const heavy: Board = {
    revision: 1,
    workspaceId: "ws-big",
    projectId: "p",
    name: "n",
    paused: false,
    maxWorkers: 1,
    members: [],
    tasks: Array.from({ length: 100 }, (_, i) => task(i)),
  };
  expect(await code(s.store.write(heavy))).toBe("TEAMS_DATA_LIMIT");
});
