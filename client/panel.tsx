import { useWorkspace, type PluginWorkspacePanelProps } from "@amble/plugin/client";
import { TeamsHome } from "./home";

/** Primary entry: the Teams panel beside the workspace's conversations and preview. */
export function TeamsPanel({
  theme,
  layout,
  host,
  navigation,
  workspaceId,
}: PluginWorkspacePanelProps) {
  const name = useWorkspace(workspaceId, (workspace) => workspace.name);
  return (
    <TeamsHome
      key={`${host.id}:${workspaceId}`}
      theme={theme}
      compact={layout.compact}
      visible={layout.visible}
      host={host}
      navigation={navigation}
      workspaceId={workspaceId}
      workspaceLabel={name}
    />
  );
}
