import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const site = 'https://proxy.example.com/zentao';
const first = 'gateway-secret:一';
const second = 'gateway-secret:二';
const login = ['login', '-s', site, '-u', 'alice', '-p', 'test-password'];
const verify = ['auth', 'status', '--verify'];
const basic = (password: string) => ['--basic-user', 'gateway', '--basic-password', password];
let directory: string;
let config: string;
const stored = () => readFileSync(config, 'utf8');
const keys = () => readdirSync(directory).filter(name => name.startsWith('key-'));

beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'zentao-basic-'));
    config = join(directory, 'config.json');
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

async function run(args: string[], expected = first, env: Record<string, string> = {}) {
    const child = Bun.spawn([process.execPath, '--no-env-file', '--preload', './tests/basic-auth-fixture.ts',
        ...(args[0] === '-e' ? args : ['src/index.ts', '--format=json', ...args])], {
        env: { ...process.env, ZENTAO_CONFIG_FILE: config, XDG_CACHE_HOME: directory,
            ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_TOKEN: '', ZENTAO_PASSWORD: '',
            ZENTAO_BASIC_URL: '', ZENTAO_BASIC_USER: '', ZENTAO_BASIC_PASSWORD: '', EXPECTED_PASSWORD: expected, ...env },
        stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
    });
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(out + err).not.toMatch(/gateway-secret|test-password|private helper diagnostics/);
    return { exit, out, err };
}

test('both CLI logins bind proxy credentials to the selected account and retain them after a failed login', async () => {
    expect(await run([...login, ...basic(first)])).toMatchObject({ exit: 0, err: '' });
    expect(await run(['auth', 'login', '-s', site, '-u', 'bob', '-t', 'token-bob', ...basic(second)], second)).toMatchObject({ exit: 0 });
    expect(stored()).not.toContain('gateway-secret');
    expect(JSON.parse(stored()).profiles[0].basicAuth).toMatch(/^(keyring|dpapi):/);
    expect((await run(login)).exit).toBe(0);
    const previous = stored();
    for (const credentials of [login, ['auth', 'login', '-s', site, '-u', 'alice', '-t', 'token-alice']]) {
        const denied = await run([...credentials, ...basic(second)]);
        expect(denied.exit).toBe(1);
        expect(JSON.parse(denied.err).error.code).toBe('1016');
        expect(denied.err).not.toContain('Token 已失效');
    }
    expect(stored()).toBe(previous);
    expect((await run(verify, first, { ZENTAO_BASIC_URL: site, ZENTAO_BASIC_USER: 'gateway', ZENTAO_BASIC_PASSWORD: second })).exit).toBe(0);
    expect((await run(['profile', 'use', 'bob'])).exit).toBe(0);
    expect((await run(verify, second)).exit).toBe(0);
    expect((await run(['profile', 'remove', 'alice'])).exit).toBe(0);
    const beforeRevoke = stored();
    const denied = await run(['logout', '--revoke'], first);
    expect(denied.exit).toBe(1);
    expect(JSON.parse(denied.err).error.code).toBe('1012');
    expect(stored()).toBe(beforeRevoke);
    expect((await run(['logout', '--revoke'], second)).exit).toBe(0);
    expect(JSON.parse(stored()).profiles).toEqual([]);
    expect(keys()).toEqual([]);
}, 20000);

test('site-bound environment credentials work without storing a proxy password or reference', async () => {
    const env = { ZENTAO_URL: site, ZENTAO_ACCOUNT: 'alice', ZENTAO_TOKEN: 'token-alice',
        ZENTAO_BASIC_URL: site + '/', ZENTAO_BASIC_USER: 'gateway', ZENTAO_BASIC_PASSWORD: first };
    expect((await run(['login', '--use-env'], first, env)).exit).toBe(0);
    expect(stored()).not.toMatch(/gateway-secret|basicAuth/);
    expect(keys()).toEqual([]);
    expect((await run(verify)).exit).toBe(1);
    expect((await run(verify, first, env)).exit).toBe(0);
});

test('proxy credentials cannot be reused by copying a reference to another account or site', async () => {
    expect((await run([...login, ...basic(first)])).exit).toBe(0);
    const { profiles: [alice] } = JSON.parse(stored());
    for (const profile of [{ ...alice, account: 'bob' }, { ...alice, server: site + '-other' }]) {
        writeFileSync(config, JSON.stringify({ profiles: [profile], currentProfile: profile.account + '@' + profile.server }));
        const result = await run(verify);
        expect(result.exit).toBe(1);
        expect(JSON.parse(result.err).error.code).toBe('1015');
    }
}, 15000);

test('basic login flags cannot be mixed with browser login, environment login or insecure TLS', async () => {
    for (const args of [['login', '--web', '--no-open'], ['auth', 'login', '--use-env'], [...login, '--insecure']]) {
        const denied = await run([...args, ...basic(first)]);
        expect(denied.exit, denied.err).toBe(2);
        expect(JSON.parse(denied.err).error.code).toBe('2009');
    }
    expect(keys()).toEqual([]);
});

test.skipIf(process.platform === 'win32')('keyring failures preserve the outcome of the profile transaction', async () => {
    expect((await run([...login, ...basic(first)])).exit).toBe(0);
    const previous = stored();
    const replace = [...login, ...basic(second)];
    const failed = await run(replace, second, { FAIL_KEYRING: 'store' });
    expect(JSON.parse(failed.err).error.code).toBe('1015');
    expect(stored()).toBe(previous);
    const changed = await run(replace, second, { FAIL_KEYRING: 'clear' });
    expect(changed.exit).toBe(0);
    expect(changed.err).toContain('未能清理');
    expect((await run(verify, second)).exit).toBe(0);
    const removed = await run(['logout'], second, { FAIL_KEYRING: 'clear' });
    expect(removed.exit).toBe(0);
    expect(removed.err).toContain('未能清理');
    expect(JSON.parse(stored()).profiles).toEqual([]);
});

test.skipIf(process.platform === 'win32')('failed config writes clean up new credentials and preserve the original error', async () => {
    writeFileSync(config, 'invalid');
    for (const cleanup of ['', 'clear']) {
        const failed = await run([...login, ...basic(first)], first, { FAIL_KEYRING: cleanup });
        expect(failed.exit).toBe(1);
        expect(JSON.parse(failed.err).error.code).toBe('1005');
        expect(stored()).toBe('invalid');
        if (!cleanup) expect(keys()).toEqual([]);
    }
});

test.skipIf(process.platform === 'win32')('cached help needs no keyring access and a locked keyring cannot silently fall back to the environment', async () => {
    expect((await run([...login, ...basic(first)])).exit).toBe(0);
    const data = JSON.parse(stored());
    delete data.profiles[0].loginTime;
    delete data.profiles[0].serverConfig;
    writeFileSync(config, JSON.stringify(data));
    const help = ['bug', '--help'];
    expect((await run(help)).exit).toBe(0);
    const env = { FAIL_KEYRING: 'lookup', ZENTAO_BASIC_URL: site, ZENTAO_BASIC_USER: 'gateway', ZENTAO_BASIC_PASSWORD: first };
    expect((await run(help, first, env)).exit).toBe(0);
    expect((await run(['completion', 'candidates', '--', 'bug', ''], first, env)).exit).toBe(0);
    expect(JSON.parse((await run(verify, first, env)).err).error.code).toBe('1015');
});

test('MCP refreshes both discovery and API credentials after a switch or same-token rotation', async () => {
    const result = await run(['-e', `
        import { createAuthProvider } from './src/mcp/server.ts';
        import { saveProfile, setConfigPath } from './src/config/store.ts';
        import { verifySession } from './src/auth/session.ts';
        import assert from 'node:assert/strict';
        setConfigPath(process.env.ZENTAO_CONFIG_FILE);
        const provider = createAuthProvider({ profile: 'alice' });
        for (const [account, version] of [['alice', '22.5'], ['bob', '22.6'], ['bob', '23.0']]) {
            const profile = { account, server: '${site}', token: 'token-' + account };
            const password = 'gateway-secret-' + version;
            saveProfile(profile, { user: 'gateway', password });
            process.env.EXPECTED_PASSWORD = password;
            process.env.TEST_VERSION = version;
            if (version === '22.6') await provider.switchProfile(account);
            assert.equal(await provider.getVersion(), version);
            const context = await provider.getContext();
            assert.equal(context.identity.account, account);
            await verifySession(context.client, profile);
        }
    `]);
    expect(result).toMatchObject({ exit: 0, err: '' });
    if (process.platform !== 'win32') expect(keys()).toHaveLength(2);
}, 20000);
