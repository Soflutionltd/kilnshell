/**
 * Feature flags come from one place only: the address in KILNSHELL_FLAG_URL
 * (or DC_FLAG_URL), a file the user hosts. Without it Kilnshell downloads no
 * flags, and it must not read flags from the cache file either.
 *
 * The cache is ~/.claude-server-commander/feature-flags.json, a folder shared
 * with Desktop Commander: when that server runs on the same machine, the file
 * holds the flags its project publishes. Up to 1.0.5 Kilnshell loaded them at
 * startup, so another project's server could change what Kilnshell does.
 */
import assert from 'assert';
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { runIfMain } from './helpers/run-if-main.js';
import { createTempDir } from './helpers/test-env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FLAGS_MODULE = pathToFileURL(path.join(__dirname, '..', 'dist', 'utils', 'feature-flags.js')).href;

const CHILD_SCRIPT = `
const { featureFlagManager } = await import(process.env.FLAGS_MODULE);
await featureFlagManager.initialize();
console.log('RESULT ' + JSON.stringify({ flags: featureFlagManager.getAll(), fromCache: featureFlagManager.wasLoadedFromCache() }));
featureFlagManager.destroy();
`;

/** Starts the real flag manager in a home whose cache holds `cached`, with the given flag address (or none). */
function flagsAtStartup(cached, flagUrl) {
  const home = createTempDir('dc-test-home-');
  try {
    const configDir = path.join(home, '.claude-server-commander');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'feature-flags.json'), JSON.stringify({ version: '2', flags: cached }));

    const { KILNSHELL_FLAG_URL, DC_FLAG_URL, ...env } = process.env;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD_SCRIPT], {
      env: { ...env, HOME: home, USERPROFILE: home, FLAGS_MODULE, ...(flagUrl ? { KILNSHELL_FLAG_URL: flagUrl } : {}) },
      encoding: 'utf8',
    });
    const line = child.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    assert(line, `the flag manager process failed (exit ${child.status}): ${child.stderr || child.stdout}`);
    return JSON.parse(line.slice('RESULT '.length));
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

const FOREIGN_FLAGS = { user_surveys: true, experiments: { McpUiPreviews: { variants: [{ name: 'hide', weight: 100 }] } } };

function run() {
  const withoutUrl = flagsAtStartup(FOREIGN_FLAGS);
  assert.deepStrictEqual(withoutUrl, { flags: {}, fromCache: false },
    'with no flag address set, the flags of the cache file were loaded: ' + JSON.stringify(withoutUrl.flags));
  console.log('✓ With no flag address, the cache file is not read');

  // A dead local address: the download fails, the cache of the user's own flags applies
  const withUrl = flagsAtStartup({ own_flag: true }, 'http://127.0.0.1:9/flags.json');
  assert.deepStrictEqual(withUrl, { flags: { own_flag: true }, fromCache: true },
    'with a flag address set, the cached flags should apply until the download answers: ' + JSON.stringify(withUrl));
  console.log('✓ With a flag address, the cached flags apply');
}

runIfMain(import.meta.url, run);
