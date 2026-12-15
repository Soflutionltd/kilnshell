![Kilnshell](icon.png)

# Kilnshell

Kilnshell gives Claude your terminal and your files on your own machine: run commands and long-running processes, read, write and edit files precisely, search code and file contents with ripgrep, and work with PDF, Excel and Word documents. It is a fork of Desktop Commander, published by Soflution under the MIT license. Claude Code already has its own shell and file tools: the plugin adds a second set.

## Install

In Claude Code:

```
/plugin install kilnshell --marketplace Soflutionltd/kilnshell
```

In Claude Desktop, download `kilnshell.mcpb` from the [latest release](https://github.com/Soflutionltd/kilnshell/releases/latest) and double-click it.

## Legacy npm channel

For signed updates, install the GitHub extension or point your client at the verified bundle as described in the [installation guide](../README.md#install). The legacy npm plugin does not migrate itself.

## What it runs

The plugin starts one local MCP server over stdio: the `kilnshell` npm package, always the latest version (`npx -y kilnshell@latest`), which then updates itself while it runs. Its source code is in this repository.

## What it sends and fetches

- The server sends no telemetry, analytics or usage tracking.
- Every 6 hours it asks `registry.npmjs.org` for the latest version number and installs a newer version with `npm install`. `SOFLUTION_AUTO_UPDATE=0` turns that off.
- The `kilnshell-setup` and `kilnshell-remove` scripts, which the plugin does not run, send nothing either since 1.0.6. In 1.0.5 and earlier they sent usage events to Desktop Commander's servers. See the [repository README](https://github.com/Soflutionltd/kilnshell#your-data).
- No remote feature flags unless you set `KILNSHELL_FLAG_URL` to a file you host yourself.
- Commands you ask it to run can reach the network like any program in your terminal.
- Writing a PDF needs Chrome: if no Chrome is installed, the first `write_pdf` downloads Chrome for Testing from Google's servers through `@puppeteer/browsers`, once.
- Reading a URL with `read_file` fetches that URL, only when you ask for it.

## Speed

Commands start faster than with Desktop Commander 0.3.1 because the login shell environment is resolved once instead of for every command. The author's benchmark, its method and its limits are in the [repository](https://github.com/Soflutionltd/kilnshell#benchmark).

## Safety

Kilnshell can do anything your user account can do on this machine. Allowed directories and blocked commands (`set_config_value`) reduce accidents, but they are not a sandbox: a command can reach files outside the allowed directories, and the agent can change these settings itself. See [SECURITY.md](https://github.com/Soflutionltd/kilnshell/blob/main/SECURITY.md).
