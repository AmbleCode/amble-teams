import { useInfiniteQuery } from "@tanstack/react-query";
import {
  usePaseo,
  type PeopleBoard,
  type PeopleWorkspace,
  type PluginPeopleAccount,
} from "@amble/plugin/client";
import { useCallback, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { Button, Choices, ErrorLine, Field, Input, L, Sheet, useStyles } from "../ui";
import { usePeopleDraft } from "./drafts";
import type { PeopleRun } from "./team";

const emptyTask = {
  id: "",
  title: "",
  description: "",
  criteria: "",
  assigneeId: "",
  workspaceId: "",
};
export function ComposeTask({
  account,
  board,
  host,
  open,
  onClose,
  run,
  busy,
  initialWorkspace,
  failure,
}: {
  account: PluginPeopleAccount;
  board: PeopleBoard;
  host: { id: string; label: string };
  open: boolean;
  onClose(): void;
  run: PeopleRun;
  busy: boolean;
  initialWorkspace: PeopleWorkspace | null;
  failure: string | null;
}) {
  const s = useStyles();
  const paseo = usePaseo();
  const [draft, setDraft, clearSaved] = usePeopleDraft(
    account.scope!,
    `task:${board.id}:${host.id}`,
    emptyTask,
  );
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const workspaces = useInfiniteQuery({
    queryKey: ["amble-teams", "people-workspaces", host.id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      paseo.workspaces.list({
        sort: [{ key: "activity_at", direction: "desc" }],
        page: { limit: 100, ...(pageParam ? { cursor: pageParam } : {}) },
      }),
    getNextPageParam: (page) => (page.pageInfo.hasMore ? page.pageInfo.nextCursor : undefined),
    enabled: open && account.active,
    retry: false,
  });
  const choices = useMemo(
    () =>
      workspaces.data?.pages
        .flatMap((page) => page.entries)
        .filter((workspace) => !workspace.archivingAt) ?? [],
    [workspaces.data],
  );
  const workspaceId = draft.workspaceId || initialWorkspace?.workspaceId || "";
  const selected = choices.find((workspace) => workspace.id === workspaceId);
  const delivered = board.tasks.find((task) => task.id === draft.id);
  const assignees = useMemo(
    () => board.members.filter((member) => member.userId !== account.userId),
    [board.members, account.userId],
  );
  const selectedAssignees = useMemo(() => [draft.assigneeId], [draft.assigneeId]);
  const selectedWorkspaces = useMemo(() => [workspaceId], [workspaceId]);
  const assigneeOptions = useMemo(
    () => assignees.map((member) => ({ value: member.userId, label: member.name })),
    [assignees],
  );
  const workspaceOptions = useMemo(
    () =>
      choices.map((workspace) => ({
        value: workspace.id,
        label: workspace.name,
        hint: workspace.projectDisplayName ?? undefined,
      })),
    [choices],
  );
  const changeTitle = useCallback(
    (title: string) => setDraft({ ...draft, title }),
    [draft, setDraft],
  );
  const changeAssignee = useCallback(
    (assigneeId: string) => setDraft({ ...draft, assigneeId }),
    [draft, setDraft],
  );
  const changeWorkspace = useCallback(
    (nextWorkspaceId: string) => setDraft({ ...draft, workspaceId: nextWorkspaceId }),
    [draft, setDraft],
  );
  const changeDescription = useCallback(
    (description: string) => setDraft({ ...draft, description }),
    [draft, setDraft],
  );
  const changeCriteria = useCallback(
    (criteria: string) => setDraft({ ...draft, criteria }),
    [draft, setDraft],
  );
  const { refetch, fetchNextPage } = workspaces;
  const retryWorkspaces = useCallback(() => {
    void refetch();
  }, [refetch]);
  const moreWorkspaces = useCallback(() => {
    void fetchNextPage();
  }, [fetchNextPage]);
  const newTask = useCallback(() => {
    setDraft({ ...draft, id: "" });
    setError(null);
  }, [draft, setDraft]);
  const submit = useCallback(async () => {
    if (submitting.current) return;
    const criteria = draft.criteria
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (
      !draft.title.trim() ||
      !assignees.some((member) => member.userId === draft.assigneeId) ||
      !selected ||
      criteria.length > 30 ||
      criteria.some((line) => line.length > 160)
    ) {
      setError(
        "Enter a title, choose a person and workspace, and keep each of up to 30 checks within 160 characters.",
      );
      return;
    }
    submitting.current = true;
    try {
      const saved = { ...draft, id: draft.id || account.createId() };
      setDraft(saved);
      setError(null);
      if (delivered) {
        setError(
          "The earlier send is already recorded. Your current input is kept. Review the task or choose a new task before sending these edits.",
        );
        return;
      }
      const reply = await run({
        kind: "addTask",
        teamId: board.id,
        revision: board.revision,
        taskId: saved.id,
        title: saved.title.trim(),
        description: saved.description,
        criteria,
        assigneeId: saved.assigneeId,
        workspace: { hostId: host.id, workspaceId: selected.id, name: selected.name },
      });
      if (reply) {
        clearSaved(saved);
        onClose();
      }
    } catch {
      setError("Could not prepare this task. Your input is kept.");
    } finally {
      submitting.current = false;
    }
  }, [
    draft,
    assignees,
    selected,
    account,
    setDraft,
    delivered,
    run,
    board.id,
    board.revision,
    host.id,
    clearSaved,
    onClose,
  ]);
  return (
    <Sheet title="Send a task" open={open} onClose={onClose}>
      <View style={L.stack4}>
        <Text style={s.small}>
          To a person in {board.name}. This sends an assignment; it does not start an agent.
        </Text>
        <Field label="Task">
          <Input
            label="Task title"
            value={draft.title}
            maxLength={160}
            editable={!busy}
            onChangeText={changeTitle}
          />
        </Field>
        <Field label="Assign to">
          <Choices
            label="Assign to"
            selected={selectedAssignees}
            disabled={busy}
            options={assigneeOptions}
            onToggle={changeAssignee}
          />
          {!assignees.length ? (
            <Text style={s.small}>Invite a person from the People tab before sending a task.</Text>
          ) : null}
        </Field>
        <Field
          label={`Workspace on ${host.label}`}
          hint="Shared as a label only. This gives no access to the workspace or computer."
        >
          {workspaces.isPending ? <Text style={s.small}>Loading workspaces...</Text> : null}
          {workspaces.error ? (
            <>
              <ErrorLine>Could not load workspaces on {host.label}.</ErrorLine>
              <Button label="Retry workspaces" onPress={retryWorkspaces} />
            </>
          ) : null}
          <Choices
            label="Task workspace"
            selected={selectedWorkspaces}
            disabled={busy}
            options={workspaceOptions}
            onToggle={changeWorkspace}
          />
          {workspaces.hasNextPage ? (
            <Button
              label="More workspaces"
              busy={workspaces.isFetchingNextPage}
              onPress={moreWorkspaces}
            />
          ) : null}
          {!workspaces.isPending && !workspaces.error && !choices.length ? (
            <Text style={s.small}>Add a workspace on this computer before sending a task.</Text>
          ) : null}
        </Field>
        <Field label="What needs doing">
          <Input
            label="Task description"
            multiline
            value={draft.description}
            maxLength={4096}
            editable={!busy}
            onChangeText={changeDescription}
          />
        </Field>
        <Field label="Acceptance checks" hint="One check per line, optional.">
          <Input
            label="Acceptance checks"
            multiline
            value={draft.criteria}
            maxLength={4830}
            editable={!busy}
            onChangeText={changeCriteria}
          />
        </Field>
        {error ? <ErrorLine>{error}</ErrorLine> : null}
        {failure ? <ErrorLine>{failure}</ErrorLine> : null}
        {delivered ? (
          <View style={L.stack2}>
            <Text style={s.small}>
              Your earlier send is recorded as “{delivered.title}”. No second assignment has been
              sent.
            </Text>
            <Button label="Use a new task" disabled={busy} onPress={newTask} />
          </View>
        ) : null}
        <Button
          label="Send task"
          variant="primary"
          busy={busy}
          busyLabel="Sending task..."
          onPress={submit}
        />
      </View>
    </Sheet>
  );
}
