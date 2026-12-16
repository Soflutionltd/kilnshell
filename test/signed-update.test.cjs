'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const PizZip = require('pizzip');
const updates = require('../bin/signed-update.cjs');
const treeHash = require('../bin/integrity.cjs');
const pair = crypto.generateKeyPairSync('ed25519');
const info = {name: 'kilnshell', version: '1.0.8'};
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const sig = data => crypto.sign(null, data, pair.privateKey).toString('base64');
const release = bytes => ({...info, tree: hash(''), size: bytes.length, sha256: hash(bytes)});
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilnshell-test-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}
test('only signed exact bytes and safe fixed versions', () => {
  const body = Buffer.from(JSON.stringify(release(Buffer.from('ok'))));
  assert.equal(updates.parseManifest(body, sig(body), pair.publicKey).version, info.version);
  assert.throws(() => updates.parseManifest(body, sig(body)), /signature/);
  assert.throws(() => updates.parseManifest(Buffer.concat([body, Buffer.from(' ')]), sig(body), pair.publicKey), /signature/);
  for (const change of [{version: '../a'}, {version: '1.0.8-beta'}, {size: 1e9}, {name: 'other'}, {tree: 'abc'}]) {
    const bad = Buffer.from(JSON.stringify({...JSON.parse(body), ...change}));
    assert.throws(() => updates.parseManifest(bad, sig(bad), pair.publicKey), /manifest/);
  }
});
test('reject corruption, wrong server, traversal and links', t => {
  const dest = temp(t);
  const bytes = Buffer.from('test');
  assert.throws(() => updates.checkBundle(Buffer.from('tEst'), release(bytes)), /signed/);
  for (const [name, expected] of [['../escape', /Unsafe/], ['C:/escape', /Unsafe/], ['root\\escape', /Unsafe/], ['other', /version/], ['symlink', /Unsafe/]]) {
    const z = new PizZip();
    z.file('package.json', JSON.stringify(name === 'other' ? {} : info));
    z.file('dist/index.js', 'test');
    z.file(name, 'x', name === 'symlink' ? {unixPermissions: 0o120777} : {});
    const data = z.generate({type: 'nodebuffer', platform: 'UNIX'});
    const dir = path.join(dest, crypto.randomUUID());
    assert.throws(() => updates.extract(data, release(data), dir), expected);
    assert.equal(fs.existsSync(path.join(dest,'escape')), false);
  }
});
test('cache integrity covers file contents and additions', t => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'index.js'), 'ok');
  const digest = treeHash(dir);
  fs.writeFileSync(path.join(dir, 'index.js'), 'ko');
  assert.notEqual(treeHash(dir), digest);
  fs.writeFileSync(path.join(dir, 'index.js'), 'ok');
  fs.writeFileSync(path.join(dir, 'extra.js'), '');
  assert.notEqual(treeHash(dir), digest);
  assert.equal(updates.installed(dir, '../other'), false);
});
test('only the packaged visual app binary gets execution permission', t => {
  const source = temp(t);
  const target = temp(t);
  const zip = new PizZip();
  const executable = 'bin/Kilnshell.app/Contents/MacOS/Kilnshell';
  for (const [file, contents] of Object.entries({
    'package.json': JSON.stringify(info), 'dist/index.js': 'server', [executable]: 'test-binary',
    'bin/Kilnshell.app/Contents/not-executable': 'data', 'bin/visual-windows.exe': 'windows'
  })) {
    fs.mkdirSync(path.dirname(path.join(source,file)),{recursive:true});
    fs.writeFileSync(path.join(source,file),contents);
    zip.file(file,contents);
  }
  const bytes = zip.generate({ type: 'nodebuffer' });
  updates.extract(bytes,{ ...release(bytes),tree:treeHash(source) },target);
  assert.equal(fs.readFileSync(path.join(target,executable),'utf8'),'test-binary');
  if (process.platform !== 'win32') {
    assert.ok(fs.statSync(path.join(target,executable)).mode & 0o100);
    assert.equal(fs.statSync(path.join(target,'bin/Kilnshell.app/Contents/not-executable')).mode & 0o111,0);
  }
});
test('packaged update including Windows search can be installed and verified', {skip: !process.env.CHECK_MCPB}, t => {
  const data = fs.readFileSync(process.env.CHECK_MCPB);
  const zip = new PizZip(data);
  const manifest = {...release(data), version: require('../package.json').version, tree: treeHash('mcpb-bundle')};
  assert.equal(zip.file('.tree.sha256').asText().trim(), manifest.tree);
  const dir = temp(t);
  updates.extract(data, manifest, dir);
  assert.equal(fs.readFileSync(path.join(dir, 'node_modules/@vscode/ripgrep/bin/rg-x86_64-pc-windows-msvc.exe')).subarray(0,2).toString(), 'MZ');
  assert.equal(fs.readFileSync(path.join(dir,'bin/update.pub'),'utf8'), fs.readFileSync('bin/update.pub','utf8'));
});
