import { useCallback, useSyncExternalStore } from "react";

const drafts = new Map<string, unknown>();
const listeners = new Set<() => void>();
let accountScope: string | null = null;
const emit = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function clearPeopleDrafts() {
  drafts.clear();
  accountScope = null;
  emit();
}

/** Called only for a verified account scope, never a workspace/team transition. */
export function retainPeopleAccount(scope: string | null) {
  if (scope === accountScope) return;
  drafts.clear();
  accountScope = scope;
  emit();
}

export function usePeopleDraft<T>(scope: string, key: string, fallback: T) {
  const fullKey = JSON.stringify([scope, key]);
  const value = useSyncExternalStore(
    subscribe,
    () => (drafts.get(fullKey) as T | undefined) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: T) => {
      drafts.set(fullKey, next);
      emit();
    },
    [fullKey],
  );
  const clearSaved = useCallback(
    (saved: T) => {
      if ((drafts.get(fullKey) ?? fallback) === saved) {
        drafts.delete(fullKey);
        emit();
      }
    },
    [fullKey, fallback],
  );
  return [value, set, clearSaved] as const;
}
