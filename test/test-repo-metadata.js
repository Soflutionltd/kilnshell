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
