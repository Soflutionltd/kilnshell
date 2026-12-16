import { execFile, spawn } from 'node:child_process';
import { closeSync, constants, fchmodSync, fstatSync, mkdtempSync, openSync, readSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// LaunchServices gives the signed application its own macOS privacy identity.
// Private FIFOs keep text, screenshots and controls out of argv and regular files.
export async function macVisual(input: Record<string, unknown>): Promise<unknown> {
    const app = fileURLToPath(new URL('../../bin/Kilnshell.app', import.meta.url));
    // The 1.0.7 supervisor extracted all non-ripgrep files as 0600. Validate
    // the publisher and exact app identity before restoring owner execute.
    const binary = join(app, 'Contents', 'MacOS', 'Kilnshell');
    const executable = openSync(binary, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const info = fstatSync(executable);
        if (!info.isFile() || info.nlink !== 1) throw new Error('Invalid visual executable');
        if (!(info.mode & 0o100)) {
            const requirement = 'anchor apple generic and identifier "com.soflution.kilnshell.visual" and certificate leaf[subject.OU] = "TB8CC687M3"';
            await promisify(execFile)('/usr/bin/codesign', ['--verify', '--strict', '-R=' + requirement, app]);
            fchmodSync(executable, 0o700);
        }
    } finally { closeSync(executable); }
    const directory = mkdtempSync(join(tmpdir(), 'kilnshell-ui-'));
    const stdin = join(directory, 'request');
    const stdout = join(directory, 'response');
    const descriptors: number[] = [];
    try {
        await promisify(execFile)('/usr/bin/mkfifo', ['-m', '600', stdin, stdout]);
        const flags = constants.O_RDWR | constants.O_NONBLOCK;
        const reader = openSync(stdout, flags);
        descriptors.push(reader);
        const writer = openSync(stdin, flags);
        descriptors.push(writer);
        const request = Buffer.from(JSON.stringify(input) + '\n');
        if (request.length > 15000 || writeSync(writer, request) !== request.length) throw new Error('Request too large');
        return await new Promise((resolve, reject) => {
            const child = spawn('/usr/bin/open', ['-n', '-g', '-W', '--stdin', stdin, '--stdout', stdout,
                app, '--args', '--visual'], { stdio: 'ignore' });
            const buffer = Buffer.alloc(65536);
            const output: Buffer[] = [];
            let length = 0;
            let finished = false;
            const finish = (cause?: Error) => {
                if (finished) return;
                finished = true;
                clearInterval(interval);
                clearTimeout(timeout);
                if (cause) { child.kill(); reject(cause); return; }
                try { resolve(JSON.parse(Buffer.concat(output).toString('utf8'))); }
                catch { reject(new Error('Invalid visual response')); }
            };
            const drain = () => {
                if (finished) return;
                try {
                    for (;;) {
                        const n = readSync(reader, buffer, 0, buffer.length, null);
                        if (!n) break;
                        length += n;
                        if (length > 16 * 1024 * 1024) throw new Error('Image too large');
                        output.push(Buffer.from(buffer.subarray(0,n)));
                    }
                } catch (cause) {
                    if ((cause as NodeJS.ErrnoException).code !== 'EAGAIN') finish(new Error('Visual response failed'));
                }
            };
            const interval = setInterval(drain, 5);
            const timeout = setTimeout(() => finish(new Error('Visual timeout')),
                input.op === 'visual_permissions' ? 120000 : 15000);
            child.once('error', finish);
            child.once('close', code => {
                // A short-lived app can finish before open installs its exit observer.
                // Accept only a complete JSON reply from this request's private pipe.
                drain();
                if (code !== 0 && !length) return finish(new Error('Kilnshell launch failed'));
                finish();
            });
        });
    } finally {
        for (const fd of descriptors) closeSync(fd);
        rmSync(directory, { recursive: true, force: true });
    }
}
