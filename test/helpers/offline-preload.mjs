// Preloaded (node --import) into a child process that must reach neither the
// network nor another program. Every attempt is appended to the file named by
// KILNSHELL_TEST_ATTEMPTS as one JSON line, then answered locally: a request
// gets an empty 204, a command gets "not found". Nothing leaves the process.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const attemptsFile = process.env.KILNSHELL_TEST_ATTEMPTS;
if (!attemptsFile) throw new Error('offline-preload: KILNSHELL_TEST_ATTEMPTS is not set');

const record = (kind, target) => fs.appendFileSync(attemptsFile, JSON.stringify({ kind, target: String(target) }) + '\n');

const describeRequest = (first) => {
  if (typeof first === 'string') return first;
  if (first instanceof URL) return first.href;
  return `${first?.hostname ?? first?.host ?? 'unknown'}${first?.path ?? ''}`;
};

function fakeRequest(first, ...rest) {
  record('network', describeRequest(first));
  const callback = rest.find((value) => typeof value === 'function');
  const req = new EventEmitter();
  req.write = () => true;
  req.setTimeout = () => req;
  req.destroy = () => {};
  req.end = () => {
    const res = new EventEmitter();
    res.statusCode = 204;
    res.resume = () => res;
    setImmediate(() => {
      callback?.(res);
      req.emit('response', res);
      setImmediate(() => { res.emit('end'); res.emit('close'); });
    });
  };
  return req;
}

for (const module of [http, https]) {
  module.request = fakeRequest;
  module.get = (...args) => { const req = fakeRequest(...args); req.end(); return req; };
}

const refuseSocket = (kind) => (...args) => {
  record('network', `${kind} ${JSON.stringify(args[0])}`);
  throw new Error(`offline-preload: ${kind} is not allowed in this test`);
};
net.connect = refuseSocket('net.connect');
net.createConnection = refuseSocket('net.createConnection');
tls.connect = refuseSocket('tls.connect');
dns.lookup = (hostname, ...rest) => {
  record('network', `dns ${hostname}`);
  rest.find((value) => typeof value === 'function')?.(new Error('offline-preload: no DNS in this test'));
};
globalThis.fetch = async (input) => {
  record('network', describeRequest(input?.url ?? input));
  throw new Error('offline-preload: fetch is not allowed in this test');
};

// Commands (killall Claude, open -a Claude, npm --version...) are recorded and
// answered as failed, so the test never acts on the applications of this machine.
const notRun = (command) => Object.assign(new Error(`offline-preload: command not run: ${command}`), { code: 127 });
const fakeChild = () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => true;
  child.unref = () => child;
  return child;
};
const fakeAsync = (name) => (command, ...rest) => {
  record('command', `${name} ${command}`);
  const callback = rest.find((value) => typeof value === 'function');
  const child = fakeChild();
  setImmediate(() => {
    if (callback) callback(notRun(command), '', '');
    else child.emit('error', notRun(command));
  });
  return child;
};
const fakeSync = (name) => (command) => {
  record('command', `${name} ${command}`);
  throw notRun(command);
};
childProcess.exec = fakeAsync('exec');
childProcess.execFile = fakeAsync('execFile');
childProcess.spawn = fakeAsync('spawn');
childProcess.fork = fakeAsync('fork');
childProcess.execSync = fakeSync('execSync');
childProcess.execFileSync = fakeSync('execFileSync');
childProcess.spawnSync = fakeSync('spawnSync');

syncBuiltinESMExports();
