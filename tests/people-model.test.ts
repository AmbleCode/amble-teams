import { expect, it, vi } from "vitest";
import { memberName, peopleError, taskStatus } from "../client/people/model";

vi.mock("@amble/plugin/client", () => ({}));

it("maps every account error code to a message that carries its code", () => {
  for (const code of [
    "ACCOUNT_AUTH_REQUIRED",
    "TEAMS_PEOPLE_DENIED",
    "TEAMS_PEOPLE_STALE",
    "TEAMS_PEOPLE_INVALID",
    "TEAMS_PEOPLE_LIMIT",
    "TEAMS_PEOPLE_INVITE_INVALID",
    "TEAMS_PEOPLE_UNAVAILABLE",
  ]) {
    const text = peopleError(new Error(code));
    expect(text.endsWith(`(${code})`)).toBe(true);
    expect(text.length).toBeGreaterThan(code.length + 10);
  }
});
it("never echoes an unrecognised server message to the screen", () => {
  const text = peopleError(new Error("SELECT * FROM secrets"));
  expect(text).not.toContain("SELECT");
  expect(text.endsWith("(TEAMS_PEOPLE_UNAVAILABLE)")).toBe(true);
  expect(peopleError("plain string")).toMatch(/TEAMS_PEOPLE_UNAVAILABLE/);
});
it("shows a placeholder for a member who left", () => {
  const board = { members: [{ userId: "u1", name: "Ada" }] } as never;
  expect(memberName(board, "u1")).toBe("Ada");
  expect(memberName(board, "gone")).toBe("Former member");
});
it("labels every people task status", () => {
  expect(Object.keys(taskStatus).sort()).toEqual(
    ["accepted", "canceled", "declined", "open", "returned", "working"].sort(),
  );
});
