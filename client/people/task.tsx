import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import type {
  PeopleBoard,
  PeopleCommand,
  PeopleTask,
  PluginPeopleAccount,
} from "@amble/plugin/client";
import { Badge, Button, Card, Confirm, ErrorLine, Field, Input, L, Row, useStyles } from "../ui";
import { usePeopleDraft } from "./drafts";
import { memberName, taskStatus } from "./model";
import type { PeopleRun } from "./team";

export function PersonTask({
  account,
  board,
  task,
  run,
  busy,
  onBack,
}: {
  account: PluginPeopleAccount;
  board: PeopleBoard;
  task: PeopleTask;
  run: PeopleRun;
  busy: boolean;
  onBack(): void;
}) {
  const s = useStyles();
  const [result, setResult, clearSaved] = usePeopleDraft(
    account.scope!,
    `result:${board.id}:${task.id}`,
    task.result,
  );
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Extract<
    PeopleCommand,
    { kind: "progress" | "review" }
  > | null>(null);
  const recipient = task.assigneeId === account.userId;
  const sender = task.senderId === account.userId;
  const active = task.status === "open" || task.status === "working";
  const context = useMemo(
    () => ({ teamId: board.id, revision: board.revision, taskId: task.id }),
    [board.id, board.revision, task.id],
  );
  const criteria = useMemo(() => {
    const occurrences = new Map<string, number>();
    return task.criteria.map((criterion) => {
      const occurrence = occurrences.get(criterion) ?? 0;
      occurrences.set(criterion, occurrence + 1);
      return { key: JSON.stringify([task.id, criterion, occurrence]), criterion };
    });
  }, [task.id, task.criteria]);
  const progress = useCallback(
    async (status: "working" | "returned" | "declined") => {
      if (status === "returned" && !result.trim()) {
        setError("Describe what you completed before returning this task.");
        return;
      }
      setError(null);
      if (await run({ kind: "progress", ...context, status, result })) clearSaved(result);
    },
    [result, run, context, clearSaved],
  );
  const returnForReview = useCallback(() => {
    void progress("returned");
  }, [progress]);
  const saveProgress = useCallback(() => {
    void progress("working");
  }, [progress]);
  const decline = useCallback(
    () => setConfirm({ kind: "progress", ...context, status: "declined", result }),
    [context, result],
  );
  const accept = useCallback(() => {
    void run({ kind: "review", ...context, status: "accepted" });
  }, [run, context]);
  const requestChanges = useCallback(() => {
    void run({ kind: "review", ...context, status: "open" });
  }, [run, context]);
  const cancel = useCallback(
    () => setConfirm({ kind: "review", ...context, status: "canceled" }),
    [context],
  );
  const closeConfirm = useCallback(() => setConfirm(null), []);
  const applyConfirmation = useCallback(async () => {
    if (!confirm) return;
    const reply = await run({ ...confirm, revision: board.revision });
    if (reply) setConfirm(null);
  }, [confirm, run, board.revision]);
  return (
    <View style={L.stack4}>
      <Button label="Back to tasks" style={L.start} onPress={onBack} />
      <View style={L.stack2}>
        <Badge label={taskStatus[task.status]} />
        <Text accessibilityRole="header" style={s.title}>
          {task.title}
        </Text>
        <Text style={s.small}>
          {memberName(board, task.senderId)} → {memberName(board, task.assigneeId)}
        </Text>
      </View>
      <Card>
        <View style={L.stack3}>
          <Text style={s.textMedium}>{task.workspace.name}</Text>
          <Text style={s.small}>
            Workspace selected by the sender. Access to their computer is managed separately.
          </Text>
          {task.description ? (
            <Text selectable style={s.text}>
              {task.description}
            </Text>
          ) : null}
        </View>
      </Card>
      {criteria.length ? (
        <Card>
          {criteria.map((item, index) => (
            <Row key={item.key} first={index === 0}>
              <Text style={s.text}>
                {index + 1}. {item.criterion}
              </Text>
            </Row>
          ))}
        </Card>
      ) : null}
      {task.result ? (
        <Card>
          <View style={L.stack2}>
            <Text style={s.textMedium}>Latest result</Text>
            <Text selectable style={s.text}>
              {task.result}
            </Text>
          </View>
        </Card>
      ) : null}
      {recipient && active ? (
        <View style={L.stack3}>
          <Field label="Your update or result">
            <Input
              label="Your update or result"
              multiline
              value={result}
              maxLength={8192}
              editable={!busy}
              onChangeText={setResult}
            />
          </Field>
          <View style={L.wrap}>
            <Button
              label="Return for review"
              variant="primary"
              busy={busy}
              onPress={returnForReview}
            />
            <Button
              label={task.status === "open" ? "Start task" : "Save progress"}
              disabled={busy}
              onPress={saveProgress}
            />
            <Button label="Decline" disabled={busy} onPress={decline} />
          </View>
        </View>
      ) : null}
      {sender && task.status === "returned" ? (
        <View style={L.wrap}>
          <Button label="Accept result" variant="primary" busy={busy} onPress={accept} />
          <Button label="Request changes" disabled={busy} onPress={requestChanges} />
        </View>
      ) : null}
      {sender && task.status !== "accepted" && task.status !== "canceled" ? (
        <Button label="Cancel task" disabled={busy} style={L.start} onPress={cancel} />
      ) : null}
      {error ? <ErrorLine>{error}</ErrorLine> : null}
      <Confirm
        title={confirm?.kind === "progress" ? "Decline this task?" : "Cancel this task?"}
        open={confirm !== null}
        confirmLabel="Confirm"
        destructive
        busy={busy}
        onClose={closeConfirm}
        onConfirm={applyConfirmation}
      >
        <Text style={s.text}>
          {task.title}: the team will see this status. Existing work and agent sessions keep their
          own controls.
        </Text>
      </Confirm>
    </View>
  );
}
