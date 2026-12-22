// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAllDrafts,
  clearDraft,
  clearDraftIfUnchanged,
  draftKey,
  draftVersion,
  useDraft,
} from "../client/drafts";
import { clearPeopleDrafts, retainPeopleAccount, usePeopleDraft } from "../client/people/drafts";

beforeEach(() => {
  clearAllDrafts();
  clearPeopleDrafts();
});

describe("Teams drafts", () => {
  it("scopes keys by host and workspace so drafts never cross computers", () => {
    expect(draftKey("h1", "w1", "task")).not.toBe(draftKey("h2", "w1", "task"));
    expect(draftKey("h1", "w1", "a", "b")).toBe(JSON.stringify(["h1", "w1", "a", "b"]));
    // A separator inside a part cannot forge another key.
    expect(draftKey("h", "w", "a,b")).not.toBe(draftKey("h", "w", "a", "b"));
  });
  it("keeps typed input across remounts until it is discarded", () => {
    const key = draftKey("h", "w", "new");
    const first = renderHook(() => useDraft(key, ""));
    act(() => first.result.current[1]("typed"));
    first.unmount();
    const second = renderHook(() => useDraft(key, ""));
    expect(second.result.current[0]).toBe("typed");
    act(() => second.result.current[2]());
    expect(second.result.current[0]).toBe("");
  });
  it("supports functional updates", () => {
    const key = draftKey("h", "w", "n");
    const { result } = renderHook(() => useDraft(key, 1));
    act(() => result.current[1]((current) => current + 1));
    act(() => result.current[1]((current) => current + 1));
    expect(result.current[0]).toBe(3);
  });
  it("clears a submitted draft only if the user did not type again meanwhile", () => {
    const key = draftKey("h", "w", "t");
    const { result } = renderHook(() => useDraft(key, ""));
    act(() => result.current[1]("first"));
    const submitted = draftVersion(key);
    act(() => result.current[1]("first, then more"));
    act(() => clearDraftIfUnchanged(key, submitted));
    expect(result.current[0]).toBe("first, then more");
    act(() => clearDraftIfUnchanged(key, draftVersion(key)));
    expect(result.current[0]).toBe("");
  });
  it("clearAllDrafts empties every key", () => {
    const a = renderHook(() => useDraft(draftKey("h", "w", "a"), ""));
    const b = renderHook(() => useDraft(draftKey("h", "w", "b"), ""));
    act(() => {
      a.result.current[1]("1");
      b.result.current[1]("2");
    });
    act(() => clearAllDrafts());
    expect([a.result.current[0], b.result.current[0]]).toEqual(["", ""]);
    expect(() => clearDraft("missing")).not.toThrow();
  });
});

describe("People drafts", () => {
  it("drops drafts when the verified account changes but keeps them within the same account", () => {
    retainPeopleAccount("account-1");
    const { result } = renderHook(() => usePeopleDraft("team", "title", ""));
    act(() => result.current[1]("hello"));
    act(() => retainPeopleAccount("account-1"));
    expect(result.current[0]).toBe("hello");
    act(() => retainPeopleAccount("account-2"));
    expect(result.current[0]).toBe("");
  });
  it("clears a saved value only if it is still the current draft", () => {
    const { result } = renderHook(() => usePeopleDraft("team", "title", ""));
    act(() => result.current[1]("a"));
    act(() => result.current[2]("stale"));
    expect(result.current[0]).toBe("a");
    act(() => result.current[2]("a"));
    expect(result.current[0]).toBe("");
  });
  it("separates scopes", () => {
    const one = renderHook(() => usePeopleDraft("team-1", "k", ""));
    const two = renderHook(() => usePeopleDraft("team-2", "k", ""));
    act(() => one.result.current[1]("x"));
    expect(two.result.current[0]).toBe("");
  });
});
