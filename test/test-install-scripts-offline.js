/**
 * The setup and remove scripts (kilnshell-setup, kilnshell-remove) change
 * Claude's configuration and nothing else: they open no network connection.
 *
 * Each script runs in a child process with a temporary home and a preload
 * (helpers/offline-preload.mjs) that records every network attempt and every
 * command, and lets none of them out. Versions up to 1.0.5 posted usage events
 * to the telemetry server of Desktop Commander from both scripts.
 */
import assert from 'assert';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { runIfMain } from './helpers/run-if-main.js';
import { createTempDir } from './helpers/test-env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');
const PRELOAD = pathToFileURL(path.join(__dirname, 'helpers', 'offline-preload.mjs')).href;

/** Where each platform's script looks for Claude's configuration, under the given home. */
function claudeConfigPath(home) {
  if (process.platform === 'win32') return path.join(home, 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  return path.join(home, '.config', 'Claude', 'claude_desktop_config.json');
}

/** Runs a script of dist/ offline in the given home; resolves with its exit code and what it attempted. */
function runOffline(script, home) {
  const attemptsFile = path.join(home, 'attempts.jsonl');
  fs.writeFileSync(attemptsFile, '');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', PRELOAD, path.join(DIST, script)], {
      stdio: 'ignore',
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        APPDATA: path.join(home, 'AppData', 'Roaming'),
        KILNSHELL_TEST_ATTEMPTS: attemptsFile,
      },
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const attempts = fs.readFileSync(attemptsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
      resolve({ code, attempts });
    });
  });
}

const network = (attempts) => attempts.filter((attempt) => attempt.kind === 'network').map((attempt) => attempt.target);

async function testSetupSendsNothing(home) {
  const { code, attempts } = await runOffline('setup-claude-server.js', home);
  assert.strictEqual(code, 0, `kilnshell-setup should succeed in an empty home; it exited with ${code}`);
  assert.deepStrictEqual(network(attempts), [], 'kilnshell-setup opened network connections');

  const claudeConfig = JSON.parse(fs.readFileSync(claudeConfigPath(home), 'utf8'));
  assert.ok(claudeConfig.mcpServers?.kilnshell, 'kilnshell-setup should add the "kilnshell" server to Claude\'s configuration');

  const config = JSON.parse(fs.readFileSync(path.join(home, '.claude-server-commander', 'config.json'), 'utf8'));
  assert.ok(!('telemetryEnabled' in config), 'the configuration kilnshell-setup creates should not contain telemetryEnabled');
  assert.ok(!('clientId' in config), 'the configuration kilnshell-setup creates should not contain a client identifier');
  console.log('✓ kilnshell-setup configures Claude and opens no network connection');
}

async function testRemoveSendsNothing(home) {
  // The case that sent events up to 1.0.5: a configuration that says telemetryEnabled: true
  const configFile = path.join(home, '.claude-server-commander', 'config.json');
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  fs.writeFileSync(configFile, JSON.stringify({ ...config, telemetryEnabled: true, clientId: 'test-client' }));

  const { code, attempts } = await runOffline('uninstall-claude-server.js', home);
  assert.strictEqual(code, 0, `kilnshell-remove should succeed; it exited with ${code}`);
  assert.deepStrictEqual(network(attempts), [], 'kilnshell-remove opened network connections, with telemetryEnabled: true in the configuration');

  const claudeConfig = JSON.parse(fs.readFileSync(claudeConfigPath(home), 'utf8'));
  assert.ok(!claudeConfig.mcpServers?.kilnshell, 'kilnshell-remove should remove the "kilnshell" server from Claude\'s configuration');
  console.log('✓ kilnshell-remove removes the server and opens no network connection');
}

async function run() {
  const home = createTempDir('dc-test-home-');
  // Both scripts append to setup.log next to themselves: leave dist/ as it was
  const logFile = path.join(DIST, 'setup.log');
  const logBefore = fs.existsSync(logFile) ? fs.readFileSync(logFile) : null;
  try {
    await testSetupSendsNothing(home);
    await testRemoveSendsNothing(home);
  } finally {
    if (logBefore === null) fs.rmSync(logFile, { force: true });
    else fs.writeFileSync(logFile, logBefore);
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

runIfMain(import.meta.url, run);
