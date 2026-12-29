import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import type {
  PeopleBoard,
  PeopleCommand,
  PeopleResponse,
  PluginPeopleAccount,
} from "@amble/plugin/client";
import {
  Button,
  Card,
  Confirm,
  ErrorLine,
  Field,
  Input,
  L,
  Row,
  Sheet,
  Tabs,
  useStyles,
} from "../ui";
import { usePeopleDraft } from "./drafts";
import { PEOPLE_PLACE, peopleError, teamKeepsPeople } from "./model";

export type PeopleRun = (
  command: PeopleCommand,
  onRefused?: (code: string) => void,
) => Promise<PeopleResponse | null>;
const emptyTeam = { name: "", displayName: "", code: "", teamId: "" };
const modes = [
  { value: "create", label: "Create a team" },
  { value: "join", label: "Join with a code" },
] as const;

export function TeamDialog({
  account,
  open,
  onClose,
  run,
  busy,
  onJoined,
  failure,
  teams,
}: {
  account: PluginPeopleAccount;
  open: boolean;
  onClose(): void;
  run: PeopleRun;
  busy: boolean;
  onJoined(teamId: string): void;
  failure: string | null;
  teams: PeopleResponse["teams"];
}) {
  const s = useStyles();
  const [mode, setMode] = useState<"create" | "join">("create");
  const [draft, setDraft, clearSaved] = usePeopleDraft(account.scope!, "team-form", emptyTeam);
  const created = teams.find((team) => team.id === draft.teamId);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const changeDisplayName = useCallback(
    (displayName: string) => setDraft({ ...draft, displayName }),
    [draft, setDraft],
  );
  const changeName = useCallback((name: string) => setDraft({ ...draft, name }), [draft, setDraft]);
  const changeCode = useCallback((code: string) => setDraft({ ...draft, code }), [draft, setDraft]);
  const openCreated = useCallback(() => {
    if (created) {
      onJoined(created.id);
      onClose();
    }
  }, [created, onJoined, onClose]);
  const createAnother = useCallback(() => setDraft({ ...draft, teamId: "" }), [draft, setDraft]);
  const submit = useCallback(async () => {
    if (submitting.current) return;
    if (
      !draft.displayName.trim() ||
      (mode === "create" && !draft.name.trim()) ||
      (mode === "join" && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(draft.code.trim()))
    ) {
      setError("Enter your display name and a team name or valid invitation code.");
      return;
    }
    submitting.current = true;
    try {
      const saved = { ...draft, teamId: draft.teamId || account.createId() };
      setDraft(saved);
      setError(null);
      const reply = await run(
        mode === "create"
          ? {
              kind: "createTeam",
              teamId: saved.teamId,
              name: saved.name.trim(),
              displayName: saved.displayName.trim(),
            }
          : { kind: "join", code: saved.code.trim(), displayName: saved.displayName.trim() },
      );
      if (reply?.board) {
        clearSaved(saved);
        onJoined(reply.board.id);
        onClose();
      }
    } catch {
      setError("Could not prepare the request. Try again.");
    } finally {
      submitting.current = false;
    }
  }, [draft, mode, account, setDraft, run, clearSaved, onJoined, onClose]);
  return (
    <Sheet title="Your team" open={open} onClose={onClose}>
      <View style={L.stack4}>
        <Tabs<"create" | "join"> label="Team setup" tabs={modes} value={mode} onChange={setMode} />
        <Field label="Your name in this team">
          <Input
            label="Your name in this team"
            value={draft.displayName}
            maxLength={160}
            editable={!busy}
            onChangeText={changeDisplayName}
          />
        </Field>
        {mode === "create" ? (
          <Field label="Team name">
            <Input
              label="Team name"
              value={draft.name}
              maxLength={160}
              editable={!busy}
              onChangeText={changeName}
            />
          </Field>
        ) : (
          <Field label="Invitation code">
            <Input
              label="Invitation code"
              value={draft.code}
              maxLength={36}
              autoCapitalize="none"
              editable={!busy}
              onChangeText={changeCode}
            />
          </Field>
        )}
        <Text style={s.small}>
          Team members can see this team&apos;s tasks and workspace labels. Joining gives no
          computer or agent access.
        </Text>
        {error ? <ErrorLine>{error}</ErrorLine> : null}
        {failure ? <ErrorLine>{failure}</ErrorLine> : null}
        {mode === "create" && created ? (
          <View style={L.stack2}>
            <Text style={s.small}>
              The earlier request created “{created.name}”. Your current input is kept.
            </Text>
            <View style={L.wrap}>
              <Button label="Open created team" onPress={openCreated} />
              <Button label="Create another team" onPress={createAnother} />
            </View>
          </View>
        ) : null}
        <Button
          label={mode === "create" ? "Create team" : "Join team"}
          variant="primary"
          busy={busy}
          disabled={mode === "create" && Boolean(created)}
          onPress={submit}
        />
      </View>
    </Sheet>
  );
}

export function TeamMembers({
  account,
  board,
  run,
  busy,
  onLeft,
}: {
  account: PluginPeopleAccount;
  board: PeopleBoard;
  run: PeopleRun;
  busy: boolean;
  onLeft(): void;
}) {
  const s = useStyles();
  // With an account Team, people are invited and removed there, never here.
  const shared = teamKeepsPeople(account);
  const owner = !shared && account.userId === board.ownerId;
  const [invite, setInvite] = useState<PeopleResponse["invite"]>(null);
  const [inviteId, setInviteId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Extract<
    PeopleCommand,
    { kind: "removeMember" | "revokeInvites" | "leave" }
  > | null>(null);
  const inviting = useRef(false);
  const removeMember = useCallback(
    (memberId: string) =>
      setConfirm({ kind: "removeMember", teamId: board.id, revision: board.revision, memberId }),
    [board.id, board.revision],
  );
  const revokeInvites = useCallback(
    () => setConfirm({ kind: "revokeInvites", teamId: board.id, revision: board.revision }),
    [board.id, board.revision],
  );
  const leaveTeam = useCallback(
    () => setConfirm({ kind: "leave", teamId: board.id, revision: board.revision }),
    [board.id, board.revision],
  );
  const closeConfirm = useCallback(() => setConfirm(null), []);
  const invitePerson = useCallback(async () => {
    if (inviting.current) return;
    inviting.current = true;
    try {
      const id = inviteId ?? account.createId();
      setInviteId(id);
      setInviteError(null);
      const reply = await run(
        { kind: "invite", teamId: board.id, revision: board.revision, inviteId: id },
        (code) => {
          // A definite consumed/expired/revoked refusal permits a new invitation.
          // Unknown delivery keeps its retry identity so it cannot duplicate codes.
          if (code === "TEAMS_PEOPLE_INVITE_INVALID") setInviteId(null);
        },
      );
      if (reply?.invite) {
        setInvite(reply.invite);
        setInviteId(null);
      }
    } catch (error) {
      setInviteError(peopleError(error));
    } finally {
      inviting.current = false;
    }
  }, [inviteId, account, run, board.id, board.revision]);
  const apply = useCallback(async () => {
    if (!confirm) return;
    const reply = await run({ ...confirm, revision: board.revision });
    if (reply) {
      if (confirm.kind === "revokeInvites") setInvite(null);
      if (confirm.kind === "leave") onLeft();
      setConfirm(null);
    }
  }, [confirm, run, board.revision, onLeft]);
  const confirmTitles = {
    leave: "Leave this team?",
    removeMember: "Remove this person?",
    revokeInvites: "Revoke invitation codes?",
  };
  return (
    <View style={L.stack4}>
      <View style={L.betweenWrap}>
        <Text style={s.title}>People in {board.name}</Text>
        {owner ? (
          <Button label="Invite a person" variant="primary" busy={busy} onPress={invitePerson} />
        ) : null}
      </View>
      <Text style={s.small}>
        {shared
          ? `Share tasks with these accounts. ${PEOPLE_PLACE}`
          : "Share tasks with these accounts. The team owner manages invitations and membership."}
      </Text>
      {inviteError ? <ErrorLine>{inviteError}</ErrorLine> : null}
      {invite ? (
        <Card>
          <View style={L.stack3}>
            <Text style={s.textMedium}>
              Share this single-use code with the person you want to invite.
            </Text>
            <Text selectable style={s.text}>
              {invite.code}
            </Text>
            <Text style={s.small}>
              Expires {new Date(invite.expiresAt).toLocaleString()}. They enter it in Teams → People
              tasks → Create or join team.
            </Text>
          </View>
        </Card>
      ) : null}
      <Card>
        {board.members.map((member, index) => (
          <TeamMemberRow
            key={member.userId}
            member={member}
            first={index === 0}
            isSelf={member.userId === account.userId}
            isOwner={member.userId === board.ownerId}
            canRemove={owner && member.userId !== board.ownerId}
            busy={busy}
            onRemove={removeMember}
          />
        ))}
      </Card>
      {owner ? (
        <Button
          label="Revoke invitation codes"
          disabled={busy}
          style={L.start}
          onPress={revokeInvites}
        />
      ) : shared ? null : (
        <Button label="Leave team" disabled={busy} style={L.start} onPress={leaveTeam} />
      )}
      {shared ? null : (
        <Text style={s.small}>
          Leaving or removal ends access to this team. Recorded tasks remain for its other members.
          Deleting the owner&apos;s account deletes the team and its tasks.
        </Text>
      )}
      <Confirm
        open={confirm !== null}
        title={confirmTitles[confirm?.kind ?? "revokeInvites"]}
        confirmLabel="Confirm"
        destructive
        busy={busy}
        onClose={closeConfirm}
        onConfirm={apply}
      >
        <Text style={s.text}>
          {confirm?.kind === "removeMember"
            ? `Remove ${board.members.find((member) => member.userId === confirm.memberId)?.name ?? "this member"} from ${board.name}?`
            : `This changes task access for ${board.name}.`}{" "}
          Existing computer permissions are managed separately.
        </Text>
      </Confirm>
    </View>
  );
}

function TeamMemberRow({
  member,
  first,
  isSelf,
  isOwner,
  canRemove,
  busy,
  onRemove,
}: {
  member: PeopleBoard["members"][number];
  first: boolean;
  isSelf: boolean;
  isOwner: boolean;
  canRemove: boolean;
  busy: boolean;
  onRemove(memberId: string): void;
}) {
  const s = useStyles();
  const remove = useCallback(() => onRemove(member.userId), [onRemove, member.userId]);
  return (
    <Row first={first}>
      <View style={L.fill}>
        <Text style={s.textMedium}>
          {member.name}
          {isSelf ? " (you)" : ""}
        </Text>
        <Text style={s.small}>{isOwner ? "Owner" : "Member"}</Text>
      </View>
      {canRemove ? (
        <Button
          label="Remove"
          a11yLabel={`Remove ${member.name}`}
          disabled={busy}
          onPress={remove}
        />
      ) : null}
    </Row>
  );
}
