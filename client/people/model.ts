import type { PeopleBoard, PeopleTask, PluginPeopleAccount } from "@amble/plugin/client";

export const taskStatus: Record<PeopleTask["status"], string> = {
  open: "To do",
  working: "In progress",
  returned: "Ready to review",
  accepted: "Accepted",
  declined: "Declined",
  canceled: "Canceled",
};
export const memberName = (board: PeopleBoard, userId: string) =>
  board.members.find((member) => member.userId === userId)?.name ?? "Former member";

export function peopleError(error: unknown): string {
  const code = error instanceof Error ? error.message : "TEAMS_PEOPLE_UNAVAILABLE";
  const messages: Record<string, string> = {
    ACCOUNT_AUTH_REQUIRED: "Your account session changed. Sign in again in Account settings.",
    TEAMS_PEOPLE_DENIED:
      "You no longer have permission for this team or action. Refresh your teams.",
    TEAMS_PEOPLE_STALE: "Someone updated this team. Review the latest version before trying again.",
    TEAMS_PEOPLE_INVALID:
      "Check the fields and try again. A changed task needs a new send identity.",
    TEAMS_PEOPLE_LIMIT: "This team has reached a size limit. Shorten the task or use another team.",
    TEAMS_PEOPLE_INVITE_INVALID:
      "That invitation was used, revoked or expired. Ask the owner for a new code.",
    TEAMS_PEOPLE_UNAVAILABLE:
      "People could not reach the account service. Your input is kept; refresh before retrying an uncertain send.",
  };
  return `${messages[code] ?? messages.TEAMS_PEOPLE_UNAVAILABLE} (${code in messages ? code : "TEAMS_PEOPLE_UNAVAILABLE"})`;
}

/** True when the account's own Team keeps the member list, so this add-on must not keep another. */
export const teamKeepsPeople = (account: PluginPeopleAccount) =>
  // Newer apps set this; older ones leave it out and behave as before.
  (account as { membership?: string }).membership === "team";
export const PEOPLE_PLACE = "Add and remove people in Settings > Account > Team.";
