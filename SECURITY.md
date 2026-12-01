# Security policy

## Reporting a vulnerability

Report it privately with GitHub's **[Report a vulnerability](https://github.com/Soflutionltd/kilnshell/security/advisories/new)** form (Security tab of this repository). Please do not open a public issue for a vulnerability.

Say what you found, how to reproduce it, and which version, client and operating system you used. The maintainer answers on the report itself, fixes confirmed vulnerabilities in a new release, and credits you in its notes unless you prefer otherwise.

A problem that also exists in Desktop Commander, the project Kilnshell is forked from, is worth reporting to [its maintainers](https://github.com/wonderwhy-er/DesktopCommanderMCP) as well.

## Supported versions

Only the latest release on npm is supported. Installs that go through the launcher (`bin/supervise.cjs`, used by `npx kilnshell`, the Claude Code plugin and the `.mcpb` extension) move to the latest release on their own, unless they are started with `SOFLUTION_AUTO_UPDATE=0` or `NO_UPDATE_NOTIFIER=1`.

## Threat model: Kilnshell is not a sandbox

Kilnshell is a local automation tool with the rights of the user who starts it. An agent connected to it can run any command and read, write or delete any file that this user can. That is what it is for.

It assumes that the connected MCP client, and the model behind it, act for the user. It does not try to tell a genuine request from one produced by a prompt injection, for example instructions hidden in a file, a web page or a tool result that the agent read. It has no confirmation step of its own: approval prompts, when there are any, come from the MCP client.

The built-in settings reduce accidents. None of them is a security boundary:

| Setting | What it does | Why it is not a boundary |
|---|---|---|
| `allowedDirectories` | File tools refuse paths outside the listed folders, after resolving symbolic links | Commands are not restricted: `start_process` reaches every file the user can. The default is an empty list, which means no restriction |
| `blockedCommands` | `start_process` refuses command lines that name a blocked command, including in chains, pipes and `$(...)` | Wrappers (`sh -c "..."`), scripts and other interpreters are not inspected. Input sent with `interact_with_process` and code run with `node:local` are not checked |
| `set_config_value` | Changes these settings | The agent can call it, and so can remove the restrictions above |

To keep an agent away from the rest of a machine, use isolation provided by the operating system: a container, a virtual machine, or a separate user account with access to the project folder only.

## What is outside the scope of a vulnerability report

Given the model above, these are expected behaviour and not vulnerabilities:

- an agent reaching a file outside `allowedDirectories` through a command;
- an agent running a blocked command through a wrapper, an interpreter or an interactive session;
- an agent changing the configuration with `set_config_value`.

These are in scope, among others:

- a file tool (`read_file`, `write_file`, `edit_block`, `move_file`, search) reaching a path outside `allowedDirectories` without running a command;
- a tool call from one client affecting another user of the machine;
- the server or the launcher sending data to a third party, or running code that did not come from the `kilnshell` package on npm;
- anything that lets a remote party, rather than the connected client, make Kilnshell act.

## Known open points

- In versions up to 1.0.5, the `kilnshell-setup` and `kilnshell-remove` scripts, inherited from Desktop Commander, sent usage events to `telemetry.desktopcommander.app`. That code is removed in later versions, which send no usage data. See "Your data" in the [README](README.md#your-data).
- The code of Desktop Commander's `remote` mode is still in the package, unused, with the address of that project's cloud service. `kilnshell remote` refuses to start it; `node dist/remote-device/device.js`, run by hand, would.
- Tool calls are logged with their full arguments, in plain text, in `~/.claude-server-commander/`. A secret passed in a command or a file write is stored there.
- In versions up to 1.0.5, `wait_for` with `path` reported whether a file exists without checking `allowedDirectories`, and `give_feedback_to_desktop_commander`, hidden from the tool list, still opened Desktop Commander's feedback form when called by name. Both are fixed in later versions.

## Automatic updates and the supply chain

The launcher installs new versions of the `kilnshell` npm package without asking, within about 6 hours of their publication. It relies on npm: the registry's checksum is verified for each download, and the install scripts of the package and its dependencies run. The launcher does not verify a signature or the npm provenance statement itself.

Releases are built and published by the [Release workflow](.github/workflows/release.yml) of this repository with `npm publish --provenance`, so the npm page of each version links to the commit and the workflow run that produced it. Anyone who obtains the publishing rights of the npm package could ship code to every auto-updating install. `SOFLUTION_AUTO_UPDATE=0` turns updates off; pinning a version (`kilnshell@1.0.5`) in the client configuration stops `npx` from fetching newer ones.

## State of review

Kilnshell has one maintainer. No audit report by an outside security firm has been published, for Kilnshell or for the changes it makes to Desktop Commander. The source is public to read, and reports from outside are welcome.
