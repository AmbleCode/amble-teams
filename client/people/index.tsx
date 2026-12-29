import { useCallback, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { ScrollView } from "@amble/plugin/client/react-native";
import {
  usePeopleAccount,
  type PeopleBoard,
  type PeopleResponse,
  type PeopleWorkspace,
  type PluginPeopleAccount,
  type PluginScreenProps,
} from "@amble/plugin/client";
import {
  Badge,
  Button,
  Card,
  Choices,
  ErrorLine,
  L,
  Notice,
  PressRow,
  StylesProvider,
  Tabs,
  useStyles,
} from "../ui";
import { usePeopleBoard } from "./data";
import { retainPeopleAccount, usePeopleDraft } from "./drafts";
import { TeamDialog, TeamMembers, type PeopleRun } from "./team";
import { ComposeTask } from "./compose";
import { PersonTask } from "./task";
import { memberName, PEOPLE_PLACE, taskStatus, teamKeepsPeople } from "./model";

export { clearPeopleDrafts } from "./drafts";
const tabs = [
  { value: "incoming", label: "Incoming" },
  { value: "sent", label: "Sent" },
  { value: "people", label: "People" },
] as const;
type PeopleTab = (typeof tabs)[number]["value"];
const emptyTeams: PeopleResponse["teams"] = [];
const accountNotices = {
  loading: {
    title: "Checking your account...",
    description: "Your account determines which teams you can see.",
  },
  "signed-out": {
    title: "Sign in to share tasks",
    description:
      "Sign in to your Amble account in Account settings. Agent tasks remain available without an account.",
  },
  unavailable: {
    title: "People is unavailable",
    description:
      "Check Account settings and your connection. People requires a compatible client and the account service.",
  },
  ready: {
    title: "People is unavailable",
    description: "Your account determines which teams you can see.",
  },
};

export function PeopleScreen({ theme, host, layout }: PluginScreenProps) {
  return (
    <StylesProvider theme={theme} compact={layout.compact}>
      <PeopleView host={host} active={layout.visible !== false} initialWorkspace={null} />
    </StylesProvider>
  );
}

export function PeopleView({
  host,
  initialWorkspace,
  active = true,
}: {
  host: { id: string; label: string };
  initialWorkspace: PeopleWorkspace | null;
  active?: boolean;
}) {
  const s = useStyles();
  const account = usePeopleAccount(active);
  useEffect(() => {
    if (account.scope || account.phase === "signed-out") retainPeopleAccount(account.scope);
  }, [account.scope, account.phase]);
  if (account.phase !== "ready" || !account.scope)
    return (
      <View style={s.content}>
        <Text accessibilityRole="header" style={s.title}>
          People tasks
        </Text>
        <Notice tone="neutral" title={accountNotices[account.phase].title}>
          <Text style={s.small}>{accountNotices[account.phase].description}</Text>
        </Notice>
      </View>
    );
  return (
    <AccountPeople
      key={account.scope}
      account={account}
      host={host}
      initialWorkspace={initialWorkspace}
    />
  );
}

function AccountPeople({
  account,
  host,
  initialWorkspace,
}: {
  account: PluginPeopleAccount;
  host: { id: string; label: string };
  initialWorkspace: PeopleWorkspace | null;
}) {
  const [teamId, setTeamId] = usePeopleDraft<string | null>(account.scope!, "selected-team", null);
  return (
    <PeopleBoardView
      key={teamId ?? "teams"}
      account={account}
      host={host}
      initialWorkspace={initialWorkspace}
      teamId={teamId}
      selectTeam={setTeamId}
    />
  );
}

function PeopleBoardView({
  account,
  host,
  initialWorkspace,
  teamId,
  selectTeam,
}: {
  account: PluginPeopleAccount;
  host: { id: string; label: string };
  initialWorkspace: PeopleWorkspace | null;
  teamId: string | null;
  selectTeam(id: string | null): void;
}) {
  const s = useStyles();
  const state = usePeopleBoard(account, teamId);
  const shared = teamKeepsPeople(account);
  const board = state.data?.board;
  const teams = state.data?.teams ?? emptyTeams;
  const [tab, setTab] = usePeopleDraft<PeopleTab>(account.scope!, `tab:${teamId}`, "incoming");
  const [selected, setSelected] = usePeopleDraft<string | null>(
    account.scope!,
    `selected-task:${teamId}`,
    null,
  );
  const [teamDialog, setTeamDialog] = useState(false);
  const [compose, setCompose] = useState(false);
  const selectedTeams = useMemo(() => (teamId ? [teamId] : []), [teamId]);
  const teamOptions = useMemo(
    () => teams.map((team) => ({ value: team.id, label: team.name })),
    [teams],
  );
  const { refresh: refreshBoard } = state;
  const refresh = useCallback(() => {
    void refreshBoard();
  }, [refreshBoard]);
  const openCompose = useCallback(() => setCompose(true), []);
  const closeCompose = useCallback(() => setCompose(false), []);
  const openTeamDialog = useCallback(() => setTeamDialog(true), []);
  const closeTeamDialog = useCallback(() => setTeamDialog(false), []);
  const allTeams = useCallback(() => selectTeam(null), [selectTeam]);
  const backToTasks = useCallback(() => setSelected(null), [setSelected]);
  const changeTab = useCallback(
    (next: PeopleTab) => {
      setTab(next);
      setSelected(null);
    },
    [setTab, setSelected],
  );
  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <View style={L.betweenWrap}>
        <View style={L.stack1}>
          <Text accessibilityRole="header" style={s.title}>
            People tasks
          </Text>
          <Text style={s.small}>
            {board?.name ?? "Your Amble account"} · {host.label}
          </Text>
        </View>
        <View style={L.wrap}>
          <Button label="Refresh" busy={state.loading} disabled={state.busy} onPress={refresh} />
          {board ? (
            <Button
              label="Send a task"
              variant="primary"
              disabled={state.busy}
              onPress={openCompose}
            />
          ) : null}
        </View>
      </View>
      {state.error ? <ErrorLine>{state.error}</ErrorLine> : null}
      {state.loading && !state.data ? <Text style={s.small}>Loading your teams...</Text> : null}
      {teams.length ? (
        <Choices
          label="Your teams"
          selected={selectedTeams}
          disabled={state.busy}
          options={teamOptions}
          onToggle={selectTeam}
        />
      ) : null}
      <View style={L.wrap}>
        {shared ? null : (
          <Button label="Create or join team" onPress={openTeamDialog} disabled={state.busy} />
        )}
        {teamId ? <Button label="All teams" onPress={allTeams} disabled={state.busy} /> : null}
      </View>
      {!board && !state.loading ? (
        <Notice
          tone="neutral"
          title={teams.length ? "Choose a team" : "Work together, across accounts"}
        >
          <Text style={s.small}>
            {shared
              ? `Members of your team can send tasks, share progress and review results together. ${PEOPLE_PLACE}`
              : "Create a team or enter an invitation code. Members can send tasks, share progress and review results together."}
          </Text>
        </Notice>
      ) : null}
      {board ? (
        <>
          <Tabs label="People task views" tabs={tabs} value={tab} onChange={changeTab} />
          <PeopleBoardContent
            account={account}
            board={board}
            tab={tab}
            selected={selected}
            onSelect={setSelected}
            onBack={backToTasks}
            onLeft={allTeams}
            run={state.run}
            busy={state.busy}
          />
          <ComposeTask
            account={account}
            board={board}
            host={host}
            initialWorkspace={initialWorkspace}
            open={compose}
            onClose={closeCompose}
            run={state.run}
            busy={state.busy}
            failure={state.error}
          />
        </>
      ) : null}
      {shared ? null : (
        <TeamDialog
          account={account}
          open={teamDialog}
          onClose={closeTeamDialog}
          run={state.run}
          busy={state.busy}
          onJoined={selectTeam}
          failure={state.error}
          teams={teams}
        />
      )}
    </ScrollView>
  );
}

function PeopleBoardContent({
  account,
  board,
  tab,
  selected,
  onSelect,
  onBack,
  onLeft,
  run,
  busy,
}: {
  account: PluginPeopleAccount;
  board: PeopleBoard;
  tab: PeopleTab;
  selected: string | null;
  onSelect(id: string): void;
  onBack(): void;
  onLeft(): void;
  run: PeopleRun;
  busy: boolean;
}) {
  const s = useStyles();
  if (tab === "people")
    return <TeamMembers account={account} board={board} run={run} busy={busy} onLeft={onLeft} />;
  const task = board.tasks.find((candidate) => candidate.id === selected);
  if (task)
    return (
      <PersonTask
        account={account}
        board={board}
        task={task}
        run={run}
        busy={busy}
        onBack={onBack}
      />
    );
  const tasks = board.tasks.filter((candidate) =>
    tab === "incoming"
      ? candidate.assigneeId === account.userId
      : candidate.senderId === account.userId,
  );
  if (!tasks.length)
    return (
      <Notice
        tone="neutral"
        title={tab === "incoming" ? "No tasks assigned to you" : "No tasks sent yet"}
      >
        <Text style={s.small}>
          {tab === "incoming"
            ? "Tasks sent to you by this team will appear here."
            : "Send a person a task with its workspace and acceptance checks."}
        </Text>
      </Notice>
    );
  return (
    <Card>
      {tasks.map((item, index) => (
        <PressRow
          key={item.id}
          first={index === 0}
          label={`${item.title}, ${taskStatus[item.status]}`}
          value={item.id}
          onPress={onSelect}
        >
          <View style={L.fill}>
            <Text style={s.textMedium}>{item.title}</Text>
            <Text style={s.small}>
              {tab === "incoming"
                ? `From ${memberName(board, item.senderId)}`
                : `To ${memberName(board, item.assigneeId)}`}{" "}
              · {item.workspace.name}
            </Text>
          </View>
          <Badge label={taskStatus[item.status]} />
        </PressRow>
      ))}
    </Card>
  );
}
