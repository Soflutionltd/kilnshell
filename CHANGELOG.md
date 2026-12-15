# Changelog

What changed for people who use Kilnshell, most recent first. Dates are those of the Git tag. Rebuilt from the commit history and the GitHub releases.

Versions 1.0.0 to 1.0.4 were distributed as a `.mcpb` file on GitHub releases and installed from the Git repository (`npx -y github:Soflutionltd/kilnshell`). They were never published to npm. The first version on npm is 1.0.5.

## 1.0.7 (2026-12-15)

The GitHub extension now accepts only signed server updates. It verifies the release manifest, archive and installed files. Install this bundle once to migrate from npm. Production dependencies were refreshed.

## 1.0.6 (2026-12-01)

Privacy and security fixes. Versions up to 1.0.5 are affected by each point below. Update.

- **The setup and remove scripts no longer send anything.** In every version up to 1.0.5, `kilnshell-setup` (`kilnshell setup`, `npm run setup`) posted a usage event at each step to `telemetry.desktopcommander.app`, a server of the Desktop Commander project, with no way to turn it off: a random identifier, the operating system, the Node and npm versions, the shell, the step reached, error messages and, in one event, the path of Claude's config folder, which contains the user name. `kilnshell-remove` (`kilnshell remove`, `npm run remove`) sent the same kind of events when the config file said `"telemetryEnabled": true`, the value Kilnshell wrote by default. The server itself sent nothing. If you ran one of these scripts with 1.0.5 or earlier, those events were sent.
- **The telemetry code is gone from the package**, not only switched off: the sending code, both addresses and the bundled `@desktop-commander/telemetry-contract` dependency are removed. A test fails if a published file names a measurement service again.
- New config files no longer contain `"telemetryEnabled": true`, and `kilnshell-setup` no longer writes a client identifier. An existing `telemetryEnabled` value is left as it is and has no effect in Kilnshell.
- **`kilnshell-setup` on Linux stopped every process whose command line contains "claude"** (`pkill -f`), Claude Code sessions included, to restart the desktop app. It now stops only a process named `claude-desktop`. On every system the script says when it removes a `desktopCommander` entry from Claude's config.
- **`give_feedback_to_desktop_commander` is removed.** It was hidden from the tool list but still answered when called by name, and opened Desktop Commander's feedback form in the browser with usage figures and the client identifier in the address.
- **`wait_for` with `path` respects `allowedDirectories`.** It used to report whether any file on the machine exists.
- **Flags cached by Desktop Commander are no longer read.** Without `KILNSHELL_FLAG_URL` (or `DC_FLAG_URL`), Kilnshell downloaded no feature flags but still loaded `~/.claude-server-commander/feature-flags.json` at start-up, a file Desktop Commander fills from its own server when it runs on the same machine.
- Removed two unused leftovers that carried tracking links to desktopcommander.app: the welcome page opener and the Docker notice.
- The settings panel, the `get_config` and `set_config_value` descriptions and the setup and remove scripts say "Kilnshell", and describe `telemetryEnabled` as unused. The setup script no longer points to the calendar and the Discord server of Desktop Commander's author.
- The `.mcpb` manifest requires Node.js 22.12 or later, like the npm package (it said 18).
- Repository only: `.mcp.json`, which proposed the Desktop Commander server to anyone opening the repository in Claude Code or Cursor, and the Cursor marketplace file of Desktop Commander are removed.
- **Dependencies** updated without a major version, which closes the advisories on the MCP SDK, hono, cross-spawn, body-parser, lodash and others. Three remain in the installed package and need a major version: zod 3 (GHSA-mrhx-c7xc-m3w5, memory exhaustion on crafted input), glob and minimatch.

## 1.0.5 (2026-10-28, published to npm on 2026-11-14)

- **Automatic updates.** MCP clients now start a small launcher (`bin/supervise.cjs`) that runs the server as a child process. It asks npm for a newer version at start-up and every 6 hours, installs it in `~/.soflution/mcp/kilnshell/`, and switches to it when no request is in flight, without restarting the client. A version that fails to start is dropped and the installed one keeps running. `SOFLUTION_AUTO_UPDATE=0` or `NO_UPDATE_NOTIFIER=1` turns this off.
- **Update notice.** A server started directly (`node dist/index.js`) checks npm once and adds one line to its first tool result when a newer version exists.
- **Published on npm** as `kilnshell`, from GitHub Actions with provenance. The documented install becomes `npx -y kilnshell@latest`. The `.mcpb` extension and the Claude Code plugin use the launcher too.

## 1.0.4 (2026-10-26)

- New tool `batch`: several tool calls in one request, results numbered in order.
- New tool `wait_for`: waits until a port accepts connections, a file exists, a URL answers or a process exits.
- `read_process_output` accepts `wait_for_exit: true`: it waits for the process to end and returns all its output at once.
- `start_search` accepts `wait: true`: it returns every result in one call.
- `write_file` no longer adds a performance tip to its answer when a write is longer than `fileWriteLineLimit`. Since this version the setting has no effect.

## 1.0.3 (2026-10-26)

- The login environment cache now works inside the Claude desktop app, where until then every command re-read the shell profile. The environment is captured with `env -0`.
- Claude's own `ELECTRON_*`, `CHROME_*` and `NODE_OPTIONS` variables are no longer passed on to the commands Kilnshell runs.

## 1.0.2 (2026-10-26)

- The `.mcpb` extension carries the Kilnshell icon.
- Kilnshell is packaged as a Claude Code plugin: `/plugin install kilnshell --marketplace Soflutionltd/kilnshell`. Until 1.0.5 the plugin started `npx -y kilnshell@<version>`, and the npm registry lists no version before 1.0.5, so the plugin could start the server only from the npm publication of 1.0.5.
- Listed in the official MCP Registry as `com.soflution/kilnshell` (first published there under `io.github.Soflutionltd`, since deprecated).

## 1.0.1 (2026-10-26)

- Chrome, needed only by `write_pdf`, is downloaded on the first `write_pdf` and no longer at every start-up. `KILNSHELL_PREFETCH_CHROME=1` restores the download at start-up.

## 1.0.0 (2026-10-26)

First release. Forked from Desktop Commander 0.3.1 (2026-10-22).

Changed from Desktop Commander 0.3.1:

- Renamed to Kilnshell (package, server identity, entry in the client configuration). The config folder `~/.claude-server-commander` is unchanged.
- The server sends no telemetry, whatever `telemetryEnabled` says. The setup and remove scripts were not changed in this respect and still send usage events to Desktop Commander's servers.
- No feature flags are downloaded unless `KILNSHELL_FLAG_URL` (or `DC_FLAG_URL`) is set.
- No text is added to tool results to ask for feedback or to promote a Docker setup. The welcome page is not opened. The feedback tool is hidden from the tool list.
- The `remote` mode is not available.
- Commands start faster: the login shell profile is read once at start-up instead of on every command (`DESKTOP_COMMANDER_LOGIN_ENV_CACHE=0` restores the previous behaviour). Not used on Windows.
- Tool calls do less work: system information is computed once per process, lines are counted with native string search, and the per-call debug lines are gone.
- Desktop Commander's distribution files were removed (Docker image and installers, Smithery and Gemini extension files, plugins and skills, release pipeline), along with its `SECURITY.md`, `PRIVACY.md` and `FAQ.md`.
- Added a benchmark against Desktop Commander 0.3.1 (`npm run bench`) and CI on Ubuntu and macOS.

For earlier history, see the [Desktop Commander repository](https://github.com/wonderwhy-er/DesktopCommanderMCP): its commits are kept in this repository's history.
