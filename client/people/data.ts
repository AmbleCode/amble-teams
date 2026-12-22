import { useCallback, useEffect, useRef, useState } from "react";
import type { PeopleCommand, PeopleResponse, PluginPeopleAccount } from "@amble/plugin/client";
import { peopleError } from "./model";

/** Local to the verified account surface; private boards never enter a shared query cache. */
export function usePeopleBoard(account: PluginPeopleAccount, teamId: string | null) {
  const [data, setData] = useState<PeopleResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const scope = `${account.scope}:${teamId ?? ""}`;
  const current = useRef(scope);
  current.current = scope;
  const changePending = useRef(false);
  const readPending = useRef(false);
  const readFence = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const apply = useCallback(
    (reply: PeopleResponse) => {
      if (!alive.current || current.current !== scope || reply.userId !== account.userId) return;
      if (reply.board && reply.board.id !== teamId) return;
      setData((previous) =>
        previous?.board &&
        reply.board &&
        previous.board.id === reply.board.id &&
        previous.board.revision > reply.board.revision
          ? previous
          : reply,
      );
    },
    [scope, account.userId, teamId],
  );
  const refresh = useCallback(async () => {
    if (
      account.phase !== "ready" ||
      !account.active ||
      readPending.current ||
      changePending.current
    )
      return;
    readPending.current = true;
    const fence = readFence.current;
    try {
      const reply = await account.exchange({ kind: "list", teamId });
      if (fence !== readFence.current) return;
      apply(reply);
      if (alive.current && current.current === scope) setError(null);
    } catch (reason) {
      if (alive.current && current.current === scope && fence === readFence.current) {
        setError(peopleError(reason));
        if (
          reason instanceof Error &&
          ["TEAMS_PEOPLE_DENIED", "ACCOUNT_AUTH_REQUIRED"].includes(reason.message)
        )
          setData(null);
      }
    } finally {
      readPending.current = false;
      if (alive.current && current.current === scope) setLoading(false);
    }
  }, [account, apply, scope, teamId]);
  useEffect(() => {
    if (!account.active) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [scope, refresh, account.active]);
  const run = useCallback(
    async (command: PeopleCommand, onRefused?: (code: string) => void) => {
      if (changePending.current) return null;
      changePending.current = true;
      // A response begun before a mutation/denial cannot restore an older board.
      readFence.current += 1;
      setBusy(true);
      setError(null);
      try {
        const reply = await account.exchange(command);
        if (!alive.current || current.current !== scope) return null;
        apply(reply);
        return reply;
      } catch (reason) {
        if (alive.current && current.current === scope) {
          setError(peopleError(reason));
          onRefused?.(reason instanceof Error ? reason.message : "TEAMS_PEOPLE_UNAVAILABLE");
          if (
            reason instanceof Error &&
            ["TEAMS_PEOPLE_DENIED", "ACCOUNT_AUTH_REQUIRED"].includes(reason.message)
          )
            setData(null);
        }
        return null;
      } finally {
        changePending.current = false;
        if (alive.current && current.current === scope) setBusy(false);
      }
    },
    [account, apply, scope],
  );
  return { data, error, busy, loading, refresh, run };
}
