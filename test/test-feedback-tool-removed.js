/**
 * give_feedback_to_desktop_commander is not a Kilnshell tool: it opened the
 * feedback form of the Desktop Commander project in the browser, with usage
 * figures and the client identifier in the address. Up to 1.0.5 it was hidden
 * from the tool list but still answered when called by name.
 */
import assert from 'assert';
import childProcess from 'child_process';
import { syncBuiltinESMExports } from 'module';
import { runIfMain, skip } from './helpers/run-if-main.js';
import { isTestHome } from './helpers/test-env.js';

// Every command that would open a browser, recorded instead of run
const opened = [];
const realExec = childProcess.exec;
childProcess.exec = (command, ...rest) => {
  if (/^(open|start|xdg-open)\b/.test(String(command).trim())) {
    opened.push(String(command));
    rest.find((value) => typeof value === 'function')?.(null, '', '');
    return undefined;
  }
  return realExec(command, ...rest);
};
syncBuiltinESMExports();

async function run() {
  if (!isTestHome()) {
    return skip('feedback tool: the server in this process writes its config to the home; run through the test runner');
  }
  const { server } = await import('../dist/server.js');
  const answer = await server._requestHandlers.get('tools/call')(
    { method: 'tools/call', params: { name: 'give_feedback_to_desktop_commander', arguments: {} } }, {});
  const text = (answer.content ?? []).map((item) => item.text ?? '').join('\n');

  assert.deepStrictEqual(opened, [], 'calling give_feedback_to_desktop_commander opened the browser');
  assert(answer.isError === true && /Unknown tool: give_feedback_to_desktop_commander/.test(text),
    `give_feedback_to_desktop_commander should be an unknown tool; it answered: ${text}`);
  console.log('✓ give_feedback_to_desktop_commander is an unknown tool and opens nothing');
}

runIfMain(import.meta.url, run);
