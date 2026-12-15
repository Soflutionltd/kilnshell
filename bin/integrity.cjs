'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Use relative POSIX names and byte hashes, independent of OS permissions.
function treeHash(root) {
  const hash = crypto.createHash('sha256');
  const metadata = new Set(['.tree.sha256', '.signed.json', '.signed.sig']);
  function visit(base) {
    for (const name of fs.readdirSync(path.join(root, base)).sort()) {
      const rel = base ? base + '/' + name : name;
      const full = path.join(root, rel);
      const stat = fs.lstatSync(full);
      if (stat.isDirectory()) visit(rel);
      else if (!stat.isFile()) throw new Error('Unsupported file in Kilnshell');
      else if (!metadata.has(rel)) {
        const digest = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        hash.update(JSON.stringify([rel, digest]) + '\n');
      }
    }
  }
  if (!fs.lstatSync(root).isDirectory()) throw new Error('Unexpected Kilnshell directory');
  visit('');
  return hash.digest('hex');
}
module.exports = treeHash;
