import { expect, test, vi } from "vitest";
import { listWorkspaceAgents, listWorkspaceChoices } from "../client/data";

vi.mock("@amble/plugin/client", () => ({ usePaseo: vi.fn(), useRpc: vi.fn() }));

test("Teams consumes later authorized pages before filtering workspace agents", async () => {
  const list = vi.fn(async ({ page }) => ({
    entries: page.cursor
      ? [
          {
            agent: {
              id: "wanted",
              workspaceId: "ws",
              title: "Later",
              provider: "codex",
              status: "idle",
            },
          },
          { agent: { id: "archived", workspaceId: "ws", archivedAt: "date" } },
        ]
      : [{ agent: { id: "other", workspaceId: "other" } }],
    pageInfo: page.cursor
      ? { hasMore: false, nextCursor: null }
      : { hasMore: true, nextCursor: "agents-2" },
  }));
  const agents = await listWorkspaceAgents({ agents: { list } } as never, "ws");
  expect(agents.map((agent) => agent.id)).toEqual(["wanted"]);
  expect(list.mock.calls[1][0]).toEqual({
    scope: "active",
    page: { limit: 200, cursor: "agents-2" },
  });
});

test("workspace picker includes later pages and retains activity sort", async () => {
  const list = vi.fn(async ({ page }) => ({
    entries: page.cursor
      ? [{ id: "later", name: "Later", projectDisplayName: "Project" }]
      : [{ id: "archiving", archivingAt: "date" }],
    pageInfo: page.cursor
      ? { hasMore: false, nextCursor: null }
      : { hasMore: true, nextCursor: "ws-2" },
  }));
  expect(await listWorkspaceChoices({ workspaces: { list } } as never)).toEqual([
    { id: "later", name: "Later", project: "Project" },
  ]);
  expect(list.mock.calls[1][0]).toEqual({
    sort: [{ key: "activity_at", direction: "desc" }],
    page: { limit: 100, cursor: "ws-2" },
  });
});

test("later page denial rejects rather than returning an incomplete inventory", async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ entries: [], pageInfo: { hasMore: true, nextCursor: "next" } })
    .mockRejectedValueOnce(new Error("denied"));
  await expect(listWorkspaceChoices({ workspaces: { list } } as never)).rejects.toThrow("denied");
});

test.each([null, "next"])("broken continuation %s fails visibly", async (nextCursor) => {
  const list = vi.fn().mockResolvedValue({ entries: [], pageInfo: { hasMore: true, nextCursor } });
  await expect(listWorkspaceChoices({ workspaces: { list } } as never)).rejects.toThrow(
    "TEAMS_PAGINATION_FAILED",
  );
});
