import { useMemo } from "react";
import { View } from "react-native";
import { TeamsView, type TeamsViewProps } from "./view";
import { draftKey, useDraft } from "./drafts";
import { L, StylesProvider, Tabs, useStyles } from "./ui";
import { PeopleView } from "./people";

const destinations = [
  { value: "agents", label: "Agent tasks" },
  { value: "people", label: "People tasks" },
] as const;
export function TeamsHome(props: TeamsViewProps) {
  return (
    <StylesProvider theme={props.theme} compact={props.compact}>
      <HomeBody {...props} />
    </StylesProvider>
  );
}
function HomeBody(props: TeamsViewProps) {
  const s = useStyles();
  const [destination, setDestination] = useDraft<"agents" | "people">(
    draftKey(props.host.id, props.workspaceId, "destination"),
    "agents",
  );
  const initialWorkspace = useMemo(
    () => ({
      hostId: props.host.id,
      workspaceId: props.workspaceId,
      name: props.workspaceLabel ?? "Selected workspace",
    }),
    [props.host.id, props.workspaceId, props.workspaceLabel],
  );
  return (
    <View style={L.flexOne}>
      <View style={s.header}>
        <Tabs<"agents" | "people">
          label="Teams task type"
          tabs={destinations}
          value={destination}
          onChange={setDestination}
        />
      </View>
      {destination === "agents" ? (
        <TeamsView {...props} />
      ) : (
        <PeopleView
          host={props.host}
          active={props.visible !== false}
          initialWorkspace={initialWorkspace}
        />
      )}
    </View>
  );
}
