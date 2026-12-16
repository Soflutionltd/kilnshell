'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const PizZip = require('pizzip');
const treeHash = require('./integrity.cjs');
const releases = 'https://github.com/Soflutionltd/kilnshell/releases';
const key = fs.readFileSync(path.join(__dirname, 'update.pub'));
const maxBytes = 128 * 1024 * 1024;

function parseManifest(bytes, signature, publicKey = key) {
  if (!crypto.verify(null, bytes, publicKey, Buffer.from(signature.trim(), 'base64'))) {
    throw new Error('Invalid Kilnshell release signature');
  }
  const m = JSON.parse(bytes.toString('utf8'));
  if (m.name !== 'kilnshell' || typeof m.version !== 'string' ||
      !/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(m.version) ||
      !Number.isSafeInteger(m.size) || m.size < 1 || m.size > maxBytes ||
      typeof m.tree !== 'string' || !/^[0-9a-f]{64}$/.test(m.tree) ||
      typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) {
    throw new Error('Invalid Kilnshell release manifest');
  }
  return m;
}

async function download(url, limit, timeout) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), cache: 'no-store' });
  if (!response.ok || !response.body || !response.url.startsWith('https://') ||
      Number(response.headers.get('content-length')) > limit) {
    throw new Error('Unexpected GitHub release response ' + response.status);
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new Error('Release exceeds size limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

async function latest() {
  const url = releases + '/latest/download/latest.json';
  const [body, sig] = await Promise.all([
    download(url, 4096, 15000),
    download(url + '.sig', 256, 15000),
  ]);
  return { body, sig, manifest: parseManifest(body, sig.toString('ascii')) };
}

function checkBundle(bytes, manifest) {
  if (bytes.length !== manifest.size ||
      crypto.createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
    throw new Error('Kilnshell bundle does not match the signed release');
  }
}

function extract(bytes, manifest, dest) {
  checkBundle(bytes, manifest);
  const zip = new PizZip(bytes);
  const info = JSON.parse(zip.file('package.json').asText());
  if (info.name !== 'kilnshell' || info.version !== manifest.version || !zip.file('dist/index.js')) {
    throw new Error('Wrong server or version inside Kilnshell release');
  }
  let unpacked = 0;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    if (name.includes('\\') || name.includes(':') || name.includes('\0') ||
        name.split('/').some(part => !part || part === '.' || part === '..' || /[ .]$/.test(part)) ||
        (entry.unixPermissions & 0o170000) === 0o120000) {
      throw new Error('Unsafe path in release');
    }
    const file = path.join(dest, name);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const data = entry.asNodeBuffer();
    unpacked += data.length;
    if (unpacked > 512 * 1024 * 1024) throw new Error('Unpacked release too large');
    const executable = name === 'bin/Kilnshell.app/Contents/MacOS/Kilnshell' || name.startsWith('node_modules/@vscode/ripgrep/bin/rg-');
    fs.writeFileSync(file, data, { flag: 'wx', mode: executable ? 0o700 : 0o600 });
  }
  if (treeHash(dest) !== manifest.tree) throw new Error('Invalid Kilnshell contents');
}

async function install(release, home) {
  const { version, size } = release.manifest;
  const bytes = await download(releases + '/download/v' + version + '/kilnshell.mcpb', size, 120000);
  const stage = fs.mkdtempSync(path.join(home, '.stage-'));
  const dest = path.join(home, version);
  try {
    extract(bytes, release.manifest, stage);
    fs.writeFileSync(path.join(stage, '.signed.json'), release.body, {flag: 'wx'});
    fs.writeFileSync(path.join(stage, '.signed.sig'), release.sig, {flag: 'wx'});
    fs.renameSync(stage, dest);
    return dest;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function installed(home, version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const dir = path.join(home, version);
  try {
    const manifest = parseManifest(fs.readFileSync(path.join(dir, '.signed.json')),
      fs.readFileSync(path.join(dir, '.signed.sig'), 'ascii'));
    return manifest.version === version && treeHash(dir) === manifest.tree &&
      fs.statSync(path.join(dir, 'dist/index.js')).isFile();
  } catch {
    return false;
  }
}
module.exports = { parseManifest, checkBundle, extract, latest, install, installed };
