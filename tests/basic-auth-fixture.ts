// Preloaded only in the CLI subprocesses of basic-auth.test.ts.
import { mock } from 'bun:test';
import * as childProcess from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const directory = dirname(process.env.ZENTAO_CONFIG_FILE!);

// Keep all keyring commands inside the test's temporary directory. Windows uses DPAPI in memory.
if (process.platform !== 'win32') {
    mock.module('node:child_process', () => ({
        ...childProcess,
        execFileSync(file: string, args: string[], { input }: { input: string }) {
            const mac = file === '/usr/bin/security';
            if (!mac && file !== '/usr/bin/secret-tool') throw new Error('Unexpected helper');
            const store = args[0] === '-i' || args[0] === 'store';
            const lookup = args[0] === 'find-generic-password' || args[0] === 'lookup';
            const operation = store ? 'store' : lookup ? 'lookup' : 'clear';
            if (operation === process.env.FAIL_KEYRING) throw new Error('private helper diagnostics');
            const words = mac && store ? input.trim().split(' ') : args;
            const id = words[words.indexOf(mac ? '-a' : 'id') + 1];
            if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid credential reference');
            const fileName = join(directory, 'key-' + id);
            if (lookup) return readFileSync(fileName, 'utf8');
            if (store) writeFileSync(fileName, mac ? words[words.indexOf('-w') + 1] : input);
            else unlinkSync(fileName);
            return '';
        },
    }));
}

let revoked = false;
globalThis.fetch = (async (url: string, init: RequestInit) => {
    const { pathname, search } = new URL(url);
    const headers = new Headers(init.headers);
    const expected = Buffer.from('gateway:' + process.env.EXPECTED_PASSWORD).toString('base64');
    if (headers.get('Authorization') !== 'Basic ' + expected) return new Response(null, { status: 401 });
    const token = headers.get('Token');
    if (search === '?mode=getconfig' && !token) return Response.json({ version: process.env.TEST_VERSION ?? '23.0' });
    if (pathname.endsWith('/users/login') && !token) {
        const { account } = JSON.parse(String(init.body));
        return Response.json({ status: 'success', token: 'token-' + account });
    }
    if (!token?.startsWith('token-') || revoked) return new Response(null, { status: 401 });
    const user = { account: token.slice(6) };
    if (pathname.endsWith('/my/profile')) return Response.json({ user });
    if (pathname.endsWith('/v1/user')) return Response.json({ profile: user });
    if (pathname.endsWith('/users/logout')) {
        revoked = true;
        return Response.json({ status: 'success' });
    }
    throw new Error('Unexpected request');
}) as unknown as typeof fetch;
