/**
 * wait_for with `path` answers only for paths inside the allowed folders, like
 * every other file tool. Up to 1.0.5 it checked the path as given, so an agent
 * kept to one folder could learn whether any file on the machine exists
 * ("ready") or not ("gone").
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { configManager } from '../dist/config-manager.js';
import { handleWaitFor } from '../dist/handlers/wait-handlers.js';
import { runIfMain, skip } from './helpers/run-if-main.js';
import { createTempDir, isTestHome } from './helpers/test-env.js';

const text = (result) => (result.content ?? []).map((item) => item.text ?? '').join('\n');

async function run() {
  if (!isTestHome()) {
    return skip('wait_for and allowed folders: this test changes allowedDirectories in the config; run through the test runner');
  }
  const allowedDir = createTempDir('dc-wait-allowed-');
  const outsideDir = createTempDir('dc-wait-outside-');
  const insideFile = path.join(allowedDir, 'inside.txt');
  const outsideFile = path.join(outsideDir, 'outside.txt');
  fs.writeFileSync(insideFile, 'inside');
  fs.writeFileSync(outsideFile, 'outside');
  const originalAllowed = await configManager.getValue('allowedDirectories');
  try {
    await configManager.setValue('allowedDirectories', [allowedDir]);

    const outside = await handleWaitFor({ path: outsideFile, timeout_ms: 300 });
    assert(outside.isError === true && /Path not allowed/.test(text(outside)) && !/ready|gone/.test(text(outside)),
      `wait_for on an existing file outside the allowed folders should be refused; it answered: ${text(outside)}`);
    console.log('✓ An existing file outside the allowed folders is refused, not reported as ready');

    const missingOutside = await handleWaitFor({ path: path.join(outsideDir, 'missing.txt'), gone: true, timeout_ms: 300 });
    assert(missingOutside.isError === true && /Path not allowed/.test(text(missingOutside)) && !/ready|gone/.test(text(missingOutside)),
      `wait_for gone=true on a missing file outside the allowed folders should be refused; it answered: ${text(missingOutside)}`);
    console.log('✓ A missing file outside the allowed folders is refused, not reported as gone');

    const inside = await handleWaitFor({ path: insideFile, timeout_ms: 300 });
    assert(inside.isError !== true && /ready/.test(text(inside)),
      `wait_for on a file inside an allowed folder should answer ready; it answered: ${text(inside)}`);
    const missingInside = await handleWaitFor({ path: path.join(allowedDir, 'missing.txt'), gone: true, timeout_ms: 300 });
    assert(missingInside.isError !== true && /gone/.test(text(missingInside)),
      `wait_for gone=true on a missing file inside an allowed folder should answer gone; it answered: ${text(missingInside)}`);
    console.log('✓ Inside an allowed folder, wait_for answers as before');
  } finally {
    await configManager.setValue('allowedDirectories', originalAllowed);
    fs.rmSync(allowedDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
}

runIfMain(import.meta.url, run);
