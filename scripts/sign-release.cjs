// Run on the signing machine with the bundle built on the Soflution VPS.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const pkg = require('../package.json');
const bundle = process.argv[2];
if (!bundle || path.basename(bundle) !== 'kilnshell.mcpb') throw new Error('Expected kilnshell.mcpb');
const file = fs.readFileSync(bundle);
const read = name => require('node:child_process').execFileSync('unzip', ['-p', path.resolve(bundle), name], { encoding: 'utf8' });
const tree = read('.tree.sha256').trim();
const info = JSON.parse(read('package.json'));
if (!/^[0-9a-f]{64}$/.test(tree) || info.version !== pkg.version || info.name !== pkg.name ||
    read('bin/update.pub') !== fs.readFileSync(path.join(__dirname, '../bin/update.pub'), 'utf8')) {
  throw new Error('Unexpected version, tree or public key in bundle');
}
const manifest = Buffer.from(JSON.stringify({
  name: pkg.name, version: pkg.version, size: file.length, tree,
  sha256: crypto.createHash('sha256').update(file).digest('hex'),
}, null, 2) + '\n');
const signingKey = process.env.KILNSHELL_SIGNING_KEY_PATH ||
  path.join(require('node:os').homedir(), '.tauri', 'kilnshell_updater.pem');
const sig = crypto.sign(null, manifest, fs.readFileSync(signingKey));
if (!crypto.verify(null, manifest, fs.readFileSync(path.join(__dirname, '../bin/update.pub')), sig)) {
  throw new Error('The signing key does not match the pinned public key');
}
const dest = path.join(path.dirname(bundle), 'latest.json');
fs.writeFileSync(dest, manifest);
fs.writeFileSync(dest + '.sig', sig.toString('base64') + '\n');
