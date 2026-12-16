#!/usr/bin/env node
// Builds the .mcpb bundle (Claude Desktop extension, MCP Registry package) from .mcp/manifest.json.
// Usage: node scripts/build-mcpb.mjs [version]   (defaults to package.json's version)
// Build on the Soflution VPS after npm ci --ignore-scripts and npm run build.
import treeHash from '../bin/integrity.cjs';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, chmodSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = (process.argv[2] || pkg.version).replace(/^v/, '');
const manifest = JSON.parse(readFileSync(join(root, '.mcp/manifest.json'), 'utf8'));
if (version !== pkg.version) throw new Error('Version differs from package.json');
manifest.version = version;
const out = join(root, 'mcpb-bundle');
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ['dist', 'bin', 'README.md', 'LICENSE']) {
  if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f), { recursive: true });
}
if (existsSync(join(root, '.mcp/icon.png'))) {
  copyFileSync(join(root, '.mcp/icon.png'), join(out, 'icon.png'));
  manifest.icon = 'icon.png';
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
// Never run dependency install scripts when packaging a release.
for (const name of ['package.json', 'package-lock.json']) copyFileSync(join(root, name), join(out, name));
run('npm ci --omit=dev --ignore-scripts --no-fund --no-audit --no-bin-links', out);
rmSync(join(out, 'package-lock.json'));
writeFileSync(join(out, 'package.json'), JSON.stringify({
  name: pkg.name, version, type: pkg.type || 'commonjs', private: true, dependencies: pkg.dependencies || {},
}, null, 2));


// One bundle for every platform: ripgrep binaries for all of them, picked at runtime.
const rgScript = join(root, 'scripts/download-all-ripgrep.cjs');
if (existsSync(rgScript) && existsSync(join(out, 'node_modules/@vscode/ripgrep'))) {
  if (!existsSync(join(root, 'node_modules/@vscode/ripgrep/bin/rg-x86_64-pc-windows-msvc.exe'))) {
    run('node scripts/download-all-ripgrep.cjs');
  }
  const src = join(root, 'node_modules/@vscode/ripgrep/bin');
  const dest = join(out, 'node_modules/@vscode/ripgrep/bin');
  mkdirSync(dest, { recursive: true });
  for (const b of readdirSync(src).filter((f) => f.startsWith('rg-'))) {
    copyFileSync(join(src, b), join(dest, b));
    if (!b.endsWith('.exe')) chmodSync(join(dest, b), 0o755);
  }
  copyFileSync(join(root, 'scripts/ripgrep-wrapper.js'), join(out, 'node_modules/@vscode/ripgrep/lib/index.js'));
}
for (const required of ['node_modules/@img/sharp-wasm32', 'node_modules/@vscode/ripgrep/bin/rg-x86_64-pc-windows-msvc.exe',
  'bin/Kilnshell.app/Contents/MacOS/Kilnshell', 'bin/Kilnshell.app/Contents/Info.plist',
  'bin/Kilnshell.app/Contents/_CodeSignature/CodeResources', 'bin/visual-windows.exe',
  'bin/update.pub', 'bin/supervise.cjs', 'dist/index.js']) {
  if (!existsSync(join(out, required))) throw new Error('Missing ' + required);
}
chmodSync(join(out, 'bin/Kilnshell.app/Contents/MacOS/Kilnshell'), 0o755);
run('node_modules/.bin/mcpb validate mcpb-bundle/manifest.json');
writeFileSync(join(out, '.tree.sha256'), treeHash(out) + '\n');
rmSync(join(root, 'kilnshell.mcpb'), { force: true });
run('zip -q -X -r ../kilnshell.mcpb .', out);
console.log('kilnshell.mcpb');
