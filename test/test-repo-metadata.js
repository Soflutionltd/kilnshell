/**
 * The files that describe the project to tools and to people (package.json,
 * the MCP manifests, the plugin and editor configuration, the labels of the
 * settings) describe Kilnshell: none still points to the project it was forked
 * from, to a file that does not exist, or to one person's machine.
 */
import assert from 'assert';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runIfMain } from './helpers/run-if-main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const readJson = (file) => JSON.parse(read(file));
/** The files git tracks under the given paths. */
const tracked = (...paths) => execFileSync('git', ['ls-files', '--', ...paths], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

const checks = [];

const UPSTREAM = /@wonderwhy-er\/desktop-commander|desktopcommander\.app|"desktop-commander"/;
/** The tracked .json and .md files under the given paths that name the Desktop Commander package, plugin or site. */
const namingUpstream = (...paths) => tracked(...paths).filter((file) => /\.(json|md)$/.test(file) && UPSTREAM.test(read(file)));

// Opening the repository in Claude Code or Cursor proposes the MCP servers
// these files name: none may be the Desktop Commander package.
checks.push(function mcpConfigurationStartsNoUpstreamServer() {
  assert.deepStrictEqual(namingUpstream('.mcp.json', '.mcp', '.cursor', '.vscode', 'plugin/.mcp.json'), [],
    'these files still name the Desktop Commander server');
});

// The plugin marketplaces of the repository list Kilnshell, under its publisher.
checks.push(function pluginMarketplacesListNoUpstreamPlugin() {
  assert.deepStrictEqual(namingUpstream('.cursor-plugin', '.claude-plugin', 'plugin'), [],
    'these files still name the Desktop Commander plugin or its author');
});

// Local, per-person settings stay out of the repository.
checks.push(function localSettingsAreNotTracked() {
  assert.deepStrictEqual(tracked('.claude/settings.local.json'), [], '.claude/settings.local.json is tracked');
  assert(read('.gitignore').split('\n').includes('.claude/settings.local.json'), '.gitignore should list .claude/settings.local.json');
});

// One Node.js requirement, the one npm enforces.
checks.push(function manifestRequiresTheSameNodeAsThePackage() {
  assert.strictEqual(readJson('.mcp/manifest.json').compatibility.runtimes.node, readJson('package.json').engines.node,
    '.mcp/manifest.json and package.json state different Node.js requirements');
});

// Every file an npm script runs with node exists (dist/ aside: the build makes it).
checks.push(function npmScriptsRunFilesThatExist() {
  const missing = [];
  for (const [name, command] of Object.entries(readJson('package.json').scripts)) {
    for (const [, file] of command.matchAll(/\bnode\s+(?:--[\w=-]+\s+)*([\w./-]+\.(?:c|m)?js)\b/g)) {
      if (!file.startsWith('dist/') && !fs.existsSync(path.join(ROOT, file))) missing.push(`${name}: ${file}`);
    }
  }
  assert.deepStrictEqual(missing, [], 'npm scripts run files that do not exist');
});

// What the settings editor, the tool descriptions and the launcher say is about Kilnshell, and true.
checks.push(function settingsAndLauncherTextIsAboutKilnshell() {
  // The telemetryEnabled description names Desktop Commander on purpose: it says whose setting it is
  const fields = read('src/config-field-definitions.ts').split('\n').filter((line) => !line.includes('sends no usage data'));
  assert(!fields.some((line) => /Desktop Commander/.test(line)), 'the settings labels still present the product as "Desktop Commander"');
  assert(/Kilnshell sends no usage data, whatever this value is/.test(read('src/config-field-definitions.ts')),
    'the telemetryEnabled description should say that Kilnshell sends no usage data');
  for (const file of ['src/ui/resources.ts', 'src/ui/config-editor/index.html', 'src/ui/config-editor/src/app.ts', 'src/ui/file-preview/index.html']) {
    assert(!/Desktop Commander/.test(read(file)), `${file} still says "Desktop Commander"`);
  }
  assert(!/telemetry opt-in\/out|version of the DesktopCommander/.test(read('src/server.ts')),
    'the get_config description still presents telemetryEnabled as a telemetry switch, or the version as Desktop Commander\'s');
  for (const file of ['setup-claude-server.js', 'uninstall-claude-server.js']) {
    assert(!/Desktop Commander|calendar\.app\.google|discord\.com/.test(read(file)),
      `${file} still presents itself as Desktop Commander, or sends users to its author's calendar or community`);
  }
  assert(!/McpHub/.test(read('bin/supervise.cjs')), 'the launcher names a product that is not part of this package');
});

function run() {
  const failures = [];
  for (const check of checks) {
    try {
      check();
      console.log(`✓ ${check.name}`);
    } catch (error) {
      failures.push(check.name);
      console.log(`✗ ${check.name}: ${error.message}`);
    }
  }
  return failures.length === 0;
}

runIfMain(import.meta.url, run);
