// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Board } from "../shared/actions";

const rpc = { read: vi.fn(), change: vi.fn() };
vi.mock("@amble/plugin/client", () => ({
  usePaseo: vi.fn(),
  useRpc: (definition: { name: string }) =>
    definition.name === "teams.read" ? rpc.read : rpc.change,
}));
const { boardQueryKey, useBoard, useChangeBoard } = await import("../client/data");
const { clearAllDrafts, draftKey } = await import("../client/drafts");

const board = (patch: Partial<Board> = {}): Board => ({
  revision: 1,
  workspaceId: "ws",
  projectId: "p",
  name: "T",
  paused: false,
  maxWorkers: 1,
  members: [],
  tasks: [],
  ...patch,
});
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrap = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, Wrap };
}
beforeEach(() => {
  rpc.read.mockReset();
  rpc.change.mockReset();
  clearAllDrafts();
});

it("scopes the cache key by host and workspace", () => {
  expect(boardQueryKey("h1", "w")).not.toEqual(boardQueryKey("h2", "w"));
  expect(boardQueryKey("h", "w1")).not.toEqual(boardQueryKey("h", "w2"));
});

it("rejects an answer for another workspace instead of showing it", async () => {
  rpc.read.mockResolvedValue(board({ workspaceId: "other" }));
  const { Wrap } = wrapper();
  const { result } = renderHook(() => useBoard("h", "ws"), { wrapper: Wrap });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect((result.current.error as Error).message).toMatch(/TEAMS_WORKSPACE_MISMATCH/);
});

it("never replaces a newer cached revision with an older response", async () => {
  const { client, Wrap } = wrapper();
  client.setQueryData(boardQueryKey("h", "ws"), board({ revision: 9, name: "newer" }));
  rpc.read.mockResolvedValue(board({ revision: 3, name: "older" }));
  const { result } = renderHook(() => useBoard("h", "ws"), { wrapper: Wrap });
  await waitFor(() => expect(rpc.read).toHaveBeenCalled());
  await waitFor(() => expect(result.current.isFetching).toBe(false));
  expect(result.current.data?.name).toBe("newer");
});

it("a confirmed change updates the cache and clears only unchanged drafts", async () => {
  const { client, Wrap } = wrapper();
  const { useDraft } = await import("../client/drafts");
  const key = draftKey("h", "ws", "task");
  const draft = renderHook(() => useDraft(key, ""));
  act(() => draft.result.current[1]("typed"));
  rpc.change.mockResolvedValue(board({ revision: 2, name: "saved" }));
  const { result } = renderHook(() => useChangeBoard("h", "ws"), { wrapper: Wrap });
  await act(async () => {
    await result.current.mutateAsync({
      revision: 1,
      command: { kind: "start", taskId: "t" },
      draftKeys: [key],
    });
  });
  expect(rpc.change).toHaveBeenCalledWith({
    workspaceId: "ws",
    revision: 1,
    command: { kind: "start", taskId: "t" },
  });
  expect(client.getQueryData<Board>(boardQueryKey("h", "ws"))?.name).toBe("saved");
  expect(draft.result.current[0]).toBe("");
});

it("a failed change keeps the draft and refetches the host's board", async () => {
  const { client, Wrap } = wrapper();
  const { useDraft } = await import("../client/drafts");
  const key = draftKey("h", "ws", "task");
  const draft = renderHook(() => useDraft(key, ""));
  act(() => draft.result.current[1]("keep me"));
  client.setQueryData(boardQueryKey("h", "ws"), board());
  rpc.read.mockResolvedValue(board({ revision: 5 }));
  rpc.change.mockRejectedValue(new Error("TEAMS_CONFLICT: changed"));
  const observer = renderHook(() => useBoard("h", "ws"), { wrapper: Wrap });
  const { result } = renderHook(() => useChangeBoard("h", "ws"), { wrapper: Wrap });
  await act(async () => {
    await result.current
      .mutateAsync({ revision: 1, command: { kind: "start", taskId: "t" }, draftKeys: [key] })
      .catch(() => {});
  });
  expect(draft.result.current[0]).toBe("keep me");
  await waitFor(() => expect(observer.result.current.data?.revision).toBe(5));
});

it("rejects a change answered for another workspace", async () => {
  rpc.change.mockResolvedValue(board({ workspaceId: "other" }));
  const { Wrap } = wrapper();
  const { result } = renderHook(() => useChangeBoard("h", "ws"), { wrapper: Wrap });
  await act(async () => {
    await expect(
      result.current.mutateAsync({ revision: 1, command: { kind: "start", taskId: "t" } }),
    ).rejects.toThrow(/TEAMS_WORKSPACE_MISMATCH/);
  });
});

it("polls only while an attempt can still finish on the host", async () => {
  const task = (status: string, delivery = "none") =>
    ({ id: "t", status, delivery }) as unknown as Board["tasks"][number];
  const poll = async (tasks: Board["tasks"]) => {
    rpc.read.mockResolvedValue(board({ tasks }));
    const { Wrap, client } = wrapper();
    const { result } = renderHook(() => useBoard("h", "ws"), { wrapper: Wrap });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const query = client.getQueryCache().find({ queryKey: boardQueryKey("h", "ws") })!;
    const interval = (query.options as { refetchInterval: (q: unknown) => unknown })
      .refetchInterval;
    return interval(query);
  };
  expect(await poll([task("planned")])).toBe(false);
  expect(await poll([task("review")])).toBe(false);
  expect(await poll([task("working")])).toBe(10_000);
  expect(await poll([task("unknown")])).toBe(10_000);
  expect(await poll([task("planned", "submitting")])).toBe(10_000);
});
