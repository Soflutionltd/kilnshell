/**
 * start_process with wait_for_exit: true answers once the command exits, with
 * all its output, in one call. Output that looks like a prompt (a progress line
 * ending in "45% ") ends a default wait early (the process looks like it waits
 * for input), but not this one. Without the command exiting, timeout_ms still
 * ends the wait.
 */
import assert from 'assert';
import { startProcess, forceTerminate } from '../dist/tools/improved-process-tools.js';
import { runIfMain, skip } from './helpers/run-if-main.js';

// Prints a line that reads as a prompt, pauses, then prints the rest and exits
const PROGRESS_COMMAND = "printf 'progress 45%% '; sleep 1; printf 'done\\n'";

async function testDefaultWaitEndsAtPromptLikeOutput() {
  const result = await startProcess({ command: PROGRESS_COMMAND, timeout_ms: 10000 });
  try {
    assert(!result.isError, result.content[0].text);
    assert.strictEqual(result.structuredContent.status, 'waiting_for_input',
      'without wait_for_exit, output ending in "% " ends the wait (what wait_for_exit is for)');
    assert(!result.content[0].text.includes('done'), 'the rest of the output is not there yet');
  } finally {
    await forceTerminate({ pid: result.structuredContent.pid });
  }
  console.log('ok: a default wait ends at prompt-like output');
}

async function testWaitForExitReturnsEverything() {
  const started = Date.now();
  const result = await startProcess({ command: PROGRESS_COMMAND, timeout_ms: 10000, wait_for_exit: true });
  assert(!result.isError, result.content[0].text);
  assert.strictEqual(result.structuredContent.status, 'finished', 'with wait_for_exit, the call answers once the command exits');
  assert(result.content[0].text.includes('progress 45% done'), `all the output comes in one call, got: ${result.content[0].text}`);
  assert(Date.now() - started < 9000, 'it answers at the exit, not at timeout_ms');
  console.log('ok: wait_for_exit answers at the exit with all the output');
}

async function testWaitForExitStopsAtTimeout() {
  const started = Date.now();
  const result = await startProcess({ command: "printf 'step 1%% '; sleep 30", timeout_ms: 1000, wait_for_exit: true });
  try {
    assert(!result.isError, result.content[0].text);
    assert.notStrictEqual(result.structuredContent.status, 'finished', 'the command is still running');
    const elapsed = Date.now() - started;
    assert(elapsed >= 900 && elapsed < 5000, `timeout_ms still ends the wait (took ${elapsed}ms)`);
  } finally {
    await forceTerminate({ pid: result.structuredContent.pid });
  }
  console.log('ok: timeout_ms still ends a wait_for_exit wait');
}

export default async function runTests() {
  if (process.platform === 'win32') return skip('the test commands use a POSIX shell');
  await testDefaultWaitEndsAtPromptLikeOutput();
  await testWaitForExitReturnsEverything();
  await testWaitForExitStopsAtTimeout();
  console.log('✅ start_process wait_for_exit tests passed');
}

runIfMain(import.meta.url, runTests);
