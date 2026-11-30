import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockProfile, stripAnsi } from './helpers.js';

describe('auth status and profile isolation', () => {
    let directory: string;
    let configFile: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'zentao-effective-'));
        configFile = join(directory, 'config.json');
        writeFileSync(configFile, JSON.stringify({
            currentProfile: `${mockProfile.account}@${mockProfile.server}`, profiles: [mockProfile],
        }));
    });

    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    async function runProfile(args = ['auth', 'status', '--format=json'], env: NodeJS.ProcessEnv = {}) {
        const child = Bun.spawn({
            cmd: [process.execPath, '--no-env-file', 'src/index.ts', '--config', configFile, ...args],
            env: { ...process.env, ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_TOKEN: '', ZENTAO_PASSWORD: '', ...env },
            stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
        });
        const [stdout, stderr, exitCode] = await Promise.all([
            new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
        ]);
        return { stdout: stripAnsi(stdout), stderr: stripAnsi(stderr), exitCode };
    }

    test.each(['token', 'password'])('reports environment %s without reading config or making requests', async (credentialType) => {
        const original = '{ invalid local config';
        writeFileSync(configFile, original);
        let requests = 0;
        const server = Bun.serve({
            hostname: '127.0.0.1', port: 0,
            fetch() { requests++; return new Response('No requests expected', { status: 500 }); },
        });
        try {
            const result = await runProfile(undefined, {
                ZENTAO_URL: server.url.toString(), ZENTAO_ACCOUNT: 'env-user',
                ZENTAO_TOKEN: credentialType === 'token' ? 'private-token' : '',
                ZENTAO_PASSWORD: 'private-password',
            });
            expect(result.exitCode).toBe(0);
            expect(result.stderr).toBe('');
            expect(JSON.parse(result.stdout).data).toEqual({ source: 'environment', server: server.url.toString().replace(/\/$/, ''),
                account: 'env-user', credentialType, configFile: null, verified: false,
            });
            expect(requests).toBe(0);
            expect(readFileSync(configFile, 'utf8')).toBe(original);
        } finally {
            server.stop(true);
        }
    });

    test.each(['json', 'markdown'])('reports saved credentials in %s and preserves a read-only file', async (format) => {
        if (process.platform !== 'win32') chmodSync(configFile, 0o400);
        const original = readFileSync(configFile, 'utf8');
        const before = statSync(configFile);
        const result = await runProfile(['auth', 'status', '--profile', mockProfile.account, `--format=${format}`], {
            ZENTAO_URL: 'https://partial.example.com', ZENTAO_TOKEN: 'unused-partial-token',
        });
        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe('');
        if (format === 'markdown') {
            expect(result.stdout).toContain(mockProfile.account);
            expect(result.stdout).toContain(configFile);
        } else {
            expect(JSON.parse(result.stdout).data).toEqual({ source: 'profile', server: mockProfile.server, account: mockProfile.account,
                credentialType: 'token', configFile, verified: false,
            });
        }
        expect(result.stdout).not.toContain(mockProfile.token);
        expect(result.stdout).not.toContain('unused-partial-token');
        expect(readFileSync(configFile, 'utf8')).toBe(original);
        expect(statSync(configFile).mode).toBe(before.mode);
        expect(statSync(configFile).mtimeMs).toBe(before.mtimeMs);
    });

    test('password preference stays offline until verification and verifies with the issued token', async () => {
        const paths: string[] = [];
        const server = Bun.serve({
            hostname: '127.0.0.1', port: 0,
            fetch(request) {
                const url = new URL(request.url);
                paths.push(url.pathname);
                if (url.pathname.endsWith('/users/login')) return Response.json({ status: 'success', token: 'issued-token' });
                if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '22.5' });
                expect(request.headers.get('Token')).toBe('issued-token');
                if (url.pathname.endsWith('/users')) return Response.json({ users: [{ account: 'env-user' }] });
                if (url.pathname === '/api.php/v1/user') return Response.json({ profile: { account: 'env-user' } });
                return new Response(null, { status: 404 });
            },
        });
        try {
            const args = ['--prefer-password', 'auth', 'status', '--format=json'];
            const env = { ZENTAO_URL: server.url.origin, ZENTAO_ACCOUNT: 'env-user', ZENTAO_PASSWORD: 'password', ZENTAO_TOKEN: 'old-token' };
            const offline = await runProfile(args, env);
            expect(offline.exitCode, offline.stderr).toBe(0);
            expect(JSON.parse(offline.stdout).data).toMatchObject({ credentialType: 'password', verified: false });
            const explicit = await runProfile([...args, '--profile', mockProfile.account], env);
            expect(explicit.exitCode, explicit.stderr).toBe(0);
            expect(JSON.parse(explicit.stdout).data).toMatchObject({ source: 'profile', credentialType: 'token', account: mockProfile.account });
            expect(paths).toEqual([]);
            const online = await runProfile([...args, '--verify'], env);
            expect(online.exitCode, online.stderr).toBe(0);
            expect(JSON.parse(online.stdout).data).toMatchObject({ credentialType: 'password', verified: true });
            expect(paths).toEqual(['/api.php/v2/users/login', '/', '/api.php/v2/users', '/api.php/v1/user']);
        } finally {
            server.stop(true);
        }
    });

    test('rejects combining inspection and account switching without changing config', async () => {
        const original = readFileSync(configFile, 'utf8');
        const result = await runProfile(['auth', 'status', mockProfile.account, '--format=json']);
        expect(result.exitCode).toBe(2);
        expect(JSON.parse(result.stderr).error.code).toBe('2009');
        expect(readFileSync(configFile, 'utf8')).toBe(original);
    });

    test('partial environment fails instead of falling back', async () => {
        const result = await runProfile(undefined, { ZENTAO_URL: 'https://partial.example.com' });
        expect(result.exitCode).toBe(1);
        expect(JSON.parse(result.stderr).error.code).toBe('1001');
    });

    test('environment config reads use defaults and raw mutations are rejected before writing', async () => {
        const original = readFileSync(configFile, 'utf8');
        const raw = await runProfile(['config', 'set', 'timeout', '5000', '--format=raw']);
        expect(raw.exitCode).toBe(2);
        expect(readFileSync(configFile, 'utf8')).toBe(original);
        writeFileSync(configFile, '{ invalid local config');
        const result = await runProfile(['config', 'get', 'timeout', '--format=json'], {
            ZENTAO_URL: 'https://env.example.com', ZENTAO_ACCOUNT: 'env-user', ZENTAO_TOKEN: 'token',
        });
        expect(result.exitCode, result.stderr).toBe(0);
        expect(JSON.parse(result.stdout).data).toEqual({ key: 'timeout', value: 10000, source: 'default' });
    });

    test('lists and selects profiles with the same account on different servers', async () => {
        const other = { ...mockProfile, server: 'https://other.example.test' };
        const key = `${other.account}@${other.server}`;
        writeFileSync(configFile, JSON.stringify({ currentProfile: 'missing', profiles: [mockProfile, other] }));
        const list = () => runProfile(['profile', 'list', '--format=json']);
        const before = await list();
        expect(JSON.parse(before.stdout).data.map((item: { current: boolean }) => item.current)).toEqual([false, false]);
        const selected = await runProfile(['profile', 'use', key, '--format=json']);
        expect(JSON.parse(selected.stdout).data).toEqual({ key, account: other.account, server: other.server, current: true });
        const after = await list();
        expect(JSON.parse(after.stdout).data.map((item: { current: boolean }) => item.current)).toEqual([false, true]);
    });

    test('reports missing credentials without creating a config file', async () => {
        rmSync(configFile);
        const result = await runProfile();
        expect(result.exitCode).toBe(1);
        expect(JSON.parse(result.stderr).error.code).toBe('1006');
        expect(existsSync(configFile)).toBe(false);
    });

    test('keeps the local listing separate and preserves config errors', async () => {
        const listed = await runProfile(['profile', 'list', '--format=json'], {
            ZENTAO_URL: 'https://env.example.com', ZENTAO_ACCOUNT: 'env-user', ZENTAO_TOKEN: 'private-token',
        });
        expect(JSON.parse(listed.stdout).data).toEqual([{
            key: `${mockProfile.account}@${mockProfile.server}`, server: mockProfile.server,
            account: mockProfile.account, current: true,
        }]);
        writeFileSync(configFile, '{"profiles":42}');
        const invalid = await runProfile();
        expect(invalid.exitCode).toBe(1);
        expect(JSON.parse(invalid.stderr).error).toMatchObject({ code: '1005', details: { reason: 'invalid_structure' } });
    });
});
