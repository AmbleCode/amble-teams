import { expect, it } from "vitest";
import { teamKeepsPeople } from "../client/people/model";

it("leaves people to the account Team only when the app says it has one", () => {
  expect(teamKeepsPeople({ membership: "team" } as never)).toBe(true);
  expect(teamKeepsPeople({} as never)).toBe(false);
});
