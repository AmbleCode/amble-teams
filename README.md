# Amble (formerly Amble) Teams

Send tasks to people and coordinate your agents in Amble.

This checkout contains the **unqualified 0.1.0-preview.6 source candidate** for
People tasks. Its product requirements add the specific `0.1.8-test` prerelease
while preserving the existing stable range and capability gates. Earlier
preview.4 source checks remain bound to their original inputs; successor package,
metadata and compatibility checks are pending. See [the qualification record](VALIDATION.md).
Final independent review, a frozen package and exact-artifact checks, backend
deployment and installed two-account acceptance remain pending. The published
preview.3 remains unchanged and provides agent Teams; it does not acquire People
support from this source change.

Amble Teams adds a workspace panel with a task list, an attention view, a team list
and optional hierarchy map. Link the conversations already working in a workspace,
give each member a role, and start assignments when you are ready. Teams preserves
its records locally on the computer doing the work.

## Compatibility

The People candidate targets stable **Amble 0.1.6–0.1.x** and the specific
**0.1.8-test** prerelease with both `teams-storage-v1` and
`teams-people-v1`. Both the host computer and viewing client must run a
compatible implementation. Earlier Amble 0.1.6 builds without Teams storage and
the client's separate negotiated `teams_people_v1` capability are incompatible: the
catalogue explains requirements; incompatible installation, loading or invocation
is still rejected by the existing owners.
Changing a version label alone does not add the required capabilities.

The foundation SDK requirement is separate: `>=0.11.0-beta.3 <0.12.0`.
The supported Amble product range is `>=0.1.6 <0.3.0 || 0.1.8-test || 0.2.0-test`. A later product series needs
a newly qualified extension release. Unknown versions and unsupported capabilities
fail closed. This preview does not claim acceptance on an installed 0.1.6 release
before that host release exists.

## Installation

The following steps refer to the unchanged published **agent Teams preview.3**.
There is no qualified People preview.5 download yet. The new package needs its own
reviewed source, ZIP, checksum and exact-artifact acceptance before publication.

1. Download `amble-teams-0.1.0-preview.3.zip` and `SHA256SUMS` from this repository's
   [preview release](https://github.com/AmbleCode/amble-teams/releases/tag/v0.1.0-preview.3).
2. Check the ZIP's SHA-256 against `SHA256SUMS` before extracting. On Windows use
   `Get-FileHash -Algorithm SHA256`; on macOS use `shasum -a 256`.
3. Extract into a permanent folder on the Amble host computer. Keep that folder;
   directory plugins run from their installed source.
4. In the compatible host's **Settings → Plugins**, install the extracted folder
   using the existing local directory installation flow. Review the source first.
   This is trusted, unsandboxed code with the host user's machine access.
5. If plugins are disabled, use the existing explicit enablement control. Enabling
   the global switch also activates other enabled plugins configured on that host.
6. Open a workspace, then open its **Teams** panel. The Command Center and `/teams`
   open the same work. Downloading or browsing a listing starts no agents.

The host CLI can also install the folder with `amble-foundation plugin install
/absolute/path/to/amble-teams`. Use the CLI supplied with that host release;
installing a different CLI does not upgrade the running host.

## People tasks in the source candidate

Open **People tasks** in the Teams panel, or use **Open People tasks** in the
Command Center. Sign in through Amble's existing Account settings. Create a team
or enter a one-use invitation from its owner; members share that team's records.

- **Send a task:** choose another person, a workspace on the selected computer,
  a description and optional acceptance checks. The workspace is shared as a label.
  Sending neither starts an agent nor grants access to files or computers.
- **Incoming / Sent:** see assignments addressed to you or sent by you. The
  recipient can start, save progress, decline or return a result for review.
  The sender can accept, request changes or cancel recorded work.
- **People:** the owner creates 24-hour single-use invitation codes, revokes codes
  or removes members. A non-owner can leave. Removal ends future team access;
  recorded tasks remain for other members. Deleting the owner's account deletes
  that team and its tasks under the migration's existing deletion references.
- **With an account Team:** in an Amble app and account service that have Team (0.2.10 onwards,
  once it is turned on), People tasks uses that member list. Add and remove people in Settings >
  Account > Team; this panel then offers no codes, removal or leaving.
- **Recovery:** uncertain sends retain their retry identity and typed input.
  Refresh before retrying; already-recorded sends do not create duplicate tasks.
  A new account/session gets a separate private view. No mutation is replayed
  automatically. The deployed account service enforces membership and roles.

People has limits of 20 joined teams, 20 members per team and 100 retained tasks
per team, with bounded text/results. An unavailable or undeployed service is shown
as unavailable. Native store clients do not execute downloaded extensions.

## Agent tasks (retained)

- **Team:** link existing conversations in the selected workspace; name their roles
  and optionally select another member as their coordinator. Teams uses Amble's
  existing provider choices, permission flows, worktrees and conversation history.
- **Tasks:** create an assignment, choose its owner, add acceptance criteria and
  optional dependencies on existing tasks. A new task starts as Planned.
- **Start assignment:** explicitly send the task to its linked conversation. Teams
  checks scope, dependencies, pause state, existing active turns and worker capacity.
  It does not create new agents or grant project access.
- **Attention:** see unanswered recorded questions, results ready for review and
  failed or uncertain attempts. Open a linked conversation to handle provider
  permissions, account usage, live tools and follow-up messages through Amble.
- **Review:** record the result and the evidence for each check. Checks start as
  Not checked. Human acceptance never silently changes them to Passed.
- **Settings:** name the team, pause new dispatch, and choose up to eight concurrent
  Teams assignments. The default is one. This controls work dispatched through
  Teams; it is not a provider billing limit or an operating-system sandbox.
- **Stop assignment:** use the host's existing cancellation operation. A retry is
  refused while the previous conversation is still running.

Recorded answers are saved decisions, not proof of model delivery. Include them
in the next explicitly started assignment or send a follow-up in the conversation.
Provider submission is distinct from an observed completed turn. If confirmation
is lost or the extension restarts, inspect the conversation before retrying;
Teams never automatically replays an uncertain prompt.

## Preview scope and retained data

The agent workflow supports owner-managed teams on one host, with up to 20 linked members
and 100 retained tasks per workspace. It does not provide autonomous delegation,
agent-addressable mail, cross-computer background coordination, automatic test
verification, provider account fallback, or a new permission system. The optional
map shows the roster relationship selected by the owner.

Closing Teams or disabling/removing the plugin stops its dispatch and UI, while
host-owned conversations remain accessible in Amble. It does not automatically stop
those agents. Use Stop before removal if you want work to end first. Versioned team
agent records stay under the host-owned `plugin-data/amble-teams` directory and are retained
on removal. Deleting that data is a separate manual action. Project files are never
stored or read by this extension; conversation work retains its existing scope.

## Development

The source uses the host-provided React Native, Zod, TanStack Query and Amble plugin
SDK modules. No Python, database server, provider runtime or model credentials are
included in this download. The host compiles its TypeScript entries in memory.

From the Amble source checkout, typecheck this package and run its `tests/` suite.
Use the host's static `plugin check` with `--amble-version 0.1.6` when checking the
future target. A static check compiles imports; it does not qualify a running host.

Licensed under Apache-2.0. Host-provided dependencies retain their own licenses.
