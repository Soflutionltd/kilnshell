/**
 * Nothing in the published package can send usage data: no file listed in
 * package.json's "files" names a measurement service, and the package depends
 * on no telemetry library.
 *
 * Up to 1.0.5 the setup and remove scripts posted events to
 * telemetry.desktopcommander.app, the server still carried that code behind a
 * switch, and a hidden tool opened a tally.so form.
 *
 * Needs `npm run build` first: dist/ is checked as it would be packed.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runIfMain } from './helpers/run-if-main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// A host or address that receives usage data, feedback or page analytics
const MEASUREMENT = [
  /https?:\/\/[^\s'"`<>)]*telemetry[^\s'"`<>)]*/gi,
  /dc-telemetry-proxy/gi,
  /\/mp\/collect/gi,
  /[a-z0-9.-]*\.run\.app/gi,
  /google-analytics\.com|googletagmanager\.com|analytics\.google\.com/gi,
  /posthog/gi,
  /tally\.so/gi,
  /mixpanel|segment\.io|segment\.com|amplitude\.com|plausible\.io|sentry\.io|datadoghq|bugsnag/gi,
  /utm_source/gi,
];

// Any address of the Desktop Commander project. The one exception is the
// service of its "remote" mode, in the remote-device code Kilnshell does not
// run (`kilnshell remote` prints a message and exits).
const UPSTREAM_HOST = /[a-z0-9.-]*desktopcommander\.app[^\s'"`<>)]*/gi;
const isRemoteModeAddress = (file, match) =>
  file.startsWith('dist/remote-device/') && /^mcp\.desktopcommander\.app\/?$/.test(match);

const TELEMETRY_PACKAGE = /telemetry|analytics|posthog|sentry|mixpanel|segment|amplitude/i;

/** Every file under the paths listed in package.json's "files", as paths relative to the project. */
function publishedFiles(pkg) {
  const files = [];
  const walk = (relative) => {
    const stat = fs.statSync(path.join(ROOT, relative));
    if (!stat.isDirectory()) return files.push(relative);
    for (const name of fs.readdirSync(path.join(ROOT, relative))) walk(`${relative}/${name}`);
  };
  for (const entry of pkg.files) {
    assert(fs.existsSync(path.join(ROOT, entry)), `package.json lists "${entry}" in "files" and it does not exist (run npm run build first)`);
    walk(entry);
  }
  return files;
}

function testPublishedFiles(pkg) {
  const files = publishedFiles(pkg);
  assert(files.includes('dist/index.js') && files.includes('dist/setup-claude-server.js') && files.includes('dist/uninstall-claude-server.js'),
    'dist/ is not built: run npm run build first');

  const found = [];
  for (const file of files) {
    const content = fs.readFileSync(path.join(ROOT, file));
    if (content.includes(0)) continue; // binary (images, fonts)
    const text = content.toString('utf8');
    for (const pattern of MEASUREMENT) {
      for (const match of text.match(pattern) ?? []) found.push(`${file}: ${match}`);
    }
    for (const match of text.match(UPSTREAM_HOST) ?? []) {
      if (!isRemoteModeAddress(file, match)) found.push(`${file}: ${match}`);
    }
  }
  assert.deepStrictEqual([...new Set(found)], [], 'published files name a measurement service or a Desktop Commander address');
  console.log(`✓ ${files.length} published files name no measurement service`);
}

function testDependencies(pkg) {
  const names = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {}),
    ...(pkg.bundleDependencies ?? []),
  ];
  assert.deepStrictEqual(names.filter((name) => TELEMETRY_PACKAGE.test(name)), [], 'package.json depends on a telemetry package');
  console.log('✓ No dependency is a telemetry package');
}

function run() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const failures = [];
  for (const test of [testPublishedFiles, testDependencies]) {
    try {
      test(pkg);
    } catch (error) {
      failures.push(test.name);
      console.log(`✗ ${test.name}: ${error.message}`);
    }
  }
  return failures.length === 0;
}

runIfMain(import.meta.url, run);
