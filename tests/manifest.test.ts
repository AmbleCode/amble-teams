import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";

vi.mock("../client/index", () => ({
  TeamsPanel: () => null,
  TeamsScreen: () => null,
  PeopleScreen: () => null,
  clearAllDrafts: vi.fn(),
  clearPeopleDrafts: vi.fn(),
}));

const root = path.resolve(import.meta.dirname, "..");
const read = (name: string) => JSON.parse(readFileSync(path.join(root, name), "utf8"));
const manifest = read("paseo-plugin.json");
const pkg = read("package.json");

it("manifest names the add-on, its version range and capabilities", () => {
  expect(manifest.id).toBe("amble-teams");
  expect(manifest.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
  expect(manifest.name).toBe("Amble Teams");
  expect(manifest.description.length).toBeGreaterThan(10);
  expect(manifest.requirements.paseo).toMatch(/^>=\d/);
  expect(manifest.requirements.capabilities).toEqual(["teams-storage-v1", "teams-people-v1"]);
});

it("every file the manifest references exists in the repository", () => {
  expect(existsSync(path.join(root, manifest.icon))).toBe(true);
  for (const image of manifest.demo.images) {
    expect(existsSync(path.join(root, image.src))).toBe(true);
    expect(image.alt.length).toBeGreaterThan(0);
  }
});

it("the demo records the version the package ships", () => {
  expect(manifest.demo.recordedVersion).toBe(pkg.version);
});

it("package.json ships the entry points the host loads and the licence", () => {
  expect(pkg.type).toBe("module");
  expect(pkg.license).toBe("Apache-2.0");
  for (const entry of [
    "index.client.tsx",
    "index.server.ts",
    "paseo-plugin.json",
    "LICENSE",
    "assets",
  ]) {
    expect(pkg.files).toContain(entry);
    expect(existsSync(path.join(root, entry))).toBe(true);
  }
  for (const directory of ["client", "server", "shared"]) expect(pkg.files).toContain(directory);
});

it("package files do not publish tests or build output", () => {
  for (const file of pkg.files as string[]) {
    expect(file).not.toMatch(/tests|node_modules|\.map$/);
  }
});

it("package declares a test script that runs vitest", () => {
  expect(pkg.scripts?.test).toMatch(/vitest/);
});

it("the server entry refuses to register anything without a private data directory", async () => {
  const { default: contribute } = await import("../index.server");
  const handle = vi.fn();
  const on = vi.fn();
  expect(() => contribute({ handle, on, host: {} } as never)).toThrow(/TEAMS_HOST_UNSUPPORTED/);
  expect(() => contribute({ handle, on } as never)).toThrow(/TEAMS_HOST_UNSUPPORTED/);
  expect(handle).not.toHaveBeenCalled();
  expect(on).not.toHaveBeenCalled();
});

it("the server entry registers exactly the two RPCs and the turn hook, and unregisters", async () => {
  const { default: contribute } = await import("../index.server");
  const { readTeams, changeTeams } = await import("../shared/actions");
  const dataDirectory = await mkdtemp(path.join(tmpdir(), "teams-entry-"));
  try {
    const off = vi.fn();
    const handle = vi.fn();
    const on = vi.fn(() => off);
    const dispose = contribute({ handle, on, host: { dataDirectory } } as never);
    expect(handle.mock.calls.map((call) => call[0])).toEqual([readTeams, changeTeams]);
    expect(on).toHaveBeenCalledTimes(1);
    expect(on.mock.calls[0][0]).toBe("agent.turn_ended");
    await dispose();
    expect(off).toHaveBeenCalledTimes(1);
  } finally {
    await rm(dataDirectory, { recursive: true, force: true });
  }
});

it("RPC handlers go through the service and a read denies a workspace the host cannot see", async () => {
  const { default: contribute } = await import("../index.server");
  const dataDirectory = await mkdtemp(path.join(tmpdir(), "teams-entry-"));
  try {
    const handlers = new Map<string, (input: unknown, ctx: unknown) => Promise<unknown>>();
    const dispose = contribute({
      handle: (rpc: { name: string }, fn: never) => handlers.set(rpc.name, fn),
      on: () => () => {},
      host: { dataDirectory },
    } as never);
    const paseo = { workspaces: { ref: () => ({ refresh: async () => null }) } };
    await expect(handlers.get("teams.read")!({ workspaceId: "w" }, { paseo })).rejects.toThrow(
      /TEAMS_SCOPE_DENIED/,
    );
    await dispose();
  } finally {
    await rm(dataDirectory, { recursive: true, force: true });
  }
});

it("the client entry registers one panel, two screens and three command items plus /teams", async () => {
  const { default: contribute } = await import("../index.client");
  const calls: Record<string, unknown[]> = {};
  const remember = (name: string) =>
    vi.fn((value: unknown) => {
      (calls[name] ??= []).push(value);
      return vi.fn();
    });
  const client = {
    addWorkspacePanel: remember("panel"),
    addScreen: remember("screen"),
    addCommandCenterItem: remember("command"),
    addSlashCommand: remember("slash"),
  };
  const cleanup = contribute(client as never);
  expect(calls.panel).toHaveLength(1);
  expect(calls.screen.map((s) => (s as { id: string }).id)).toEqual(["teams", "people"]);
  expect(calls.command.map((s) => (s as { id: string }).id)).toEqual([
    "open-people-tasks",
    "open-teams",
    "open-teams-screen",
  ]);
  expect((calls.slash[0] as { name: string }).name).toBe("teams");
  const ids = [...calls.panel, ...calls.screen, ...calls.command].map(
    (c) => (c as { id: string }).id,
  );
  expect(ids.filter((id) => id === "teams")).toHaveLength(2); // panel and screen live in separate namespaces
  // Each command opens only its own destination.
  const openPanel = vi.fn();
  const openScreen = vi.fn();
  for (const item of calls.command as { id: string; onSelect: (a: unknown) => void }[])
    item.onSelect({ openPanel, openScreen });
  (calls.slash[0] as { onSubmit: (a: unknown) => void }).onSubmit({ openPanel });
  expect(openScreen.mock.calls).toEqual([[{ screenId: "people" }], [{ screenId: "teams" }]]);
  expect(openPanel.mock.calls).toEqual([["teams"], ["teams"]]);
  cleanup();
  const { clearAllDrafts, clearPeopleDrafts } = await import("../client/index");
  expect(clearAllDrafts).toHaveBeenCalled();
  expect(clearPeopleDrafts).toHaveBeenCalled();
});
