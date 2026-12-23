import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startBrowserLogin } from '../src/auth/browser-login.js';
import { getAllProfiles, getCurrentProfile, saveProfile, setConfigPath } from '../src/config/store.js';
import { mockProfile, resetConfigStore } from './helpers.js';

type Session = Awaited<ReturnType<typeof startBrowserLogin>>;
const password = 'fake-password-never-persist';
const token = 'fake-token-never-render';
let directory: string;
let configFile: string;
let cleanup: Array<() => void>;

beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'zentao-browser-login-'));
    configFile = join(directory, 'config.json');
    writeFileSync(configFile, JSON.stringify({ profiles: [] }));
    resetConfigStore();
    setConfigPath(configFile);
    cleanup = [];
});

afterEach(() => {
    for (const close of cleanup.reverse()) close();
    resetConfigStore();
    rmSync(directory, { recursive: true, force: true });
});

async function start(options: Parameters<typeof startBrowserLogin>[0] = {}) {
    const session = await startBrowserLogin({ open: false, ...options });
    cleanup.push(session.cancel);
    return session;
}

function mockZentao(onLogin?: (request: Request) => Response | Promise<Response>) {
    const server = Bun.serve({
        hostname: '127.0.0.1', port: 0,
        fetch(req) {
            const url = new URL(req.url);
            if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '22.5' });
            if (url.pathname.endsWith('/users/login')) {
                return onLogin?.(req) ?? Response.json({ status: 'success', token });
            }
            if (url.pathname.endsWith('/users')) return Response.json({ users: [{ account: 'admin', realname: 'Test Admin' }] });
            return new Response('Not found', { status: 404 });
        },
    });
    cleanup.push(() => server.stop(true));
    return `${server.url.origin}/zentao`;
}

function submit(session: Pick<Session, 'url'>, body: unknown, overrides: Record<string, string | null> = {}, path = '/login') {
    const url = new URL(session.url);
    const headers = new Headers({ Origin: url.origin, 'X-Zentao-Login': url.hash.slice(1), 'Content-Type': 'application/json' });
    for (const [name, value] of Object.entries(overrides)) {
        if (value === null) headers.delete(name);
        else headers.set(name, value);
    }
    return fetch(new URL(path, url), { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

async function runCli(args: string[], credentials: Record<string, string> = {}, onUrl?: (url: string) => Promise<void>) {
    const child = Bun.spawn({
        cmd: [process.execPath, '--no-env-file', resolve('src/index.ts'), '--config', configFile, ...args],
        cwd: directory, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
        env: {
            ...process.env, CI: '1', ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_PASSWORD: '', ZENTAO_TOKEN: '',
            ...credentials,
        },
    });
    const timeout = setTimeout(() => child.kill(), 5_000);
    try {
        const readStderr = async () => {
            let output = '';
            let handled = false;
            const decoder = new TextDecoder();
            for await (const chunk of child.stderr) {
                output += decoder.decode(chunk, { stream: true });
                const url = output.match(/http:\/\/127\.0\.0\.1:\d+\/#\w+/)?.[0];
                if (url && onUrl && !handled) {
                    handled = true;
                    await onUrl(url);
                }
            }
            return output + decoder.decode();
        };
        const [stdout, stderr, exitCode] = await Promise.all([
            new Response(child.stdout).text(), readStderr(), child.exited,
        ]);
        return { stdout, stderr, exitCode };
    } finally {
        clearTimeout(timeout);
        child.kill();
    }
}

describe('browser login session', () => {
    test('saves an authenticated profile without its password, preserves configuration, and closes the listener', async () => {
        let submitted: unknown;
        const server = mockZentao(async req => {
            submitted = await req.json();
            return Response.json({ status: 'success', token });
        });
        saveProfile({ ...mockProfile, server, config: { defaultRecPerPage: 23 }, user: { oldField: 'preserved' } });
        const session = await start();
        const response = await submit(session, { server: `${server}/`, account: ' admin ', password });
        expect(response.status).toBe(200);
        const feedback = await response.text();
        expect(feedback).not.toContain(token);
        expect(feedback).not.toContain(password);
        const profile = await session.result;
        expect(submitted).toEqual({ account: 'admin', password });
        expect(profile).toMatchObject({
            server, account: 'admin', token, config: { defaultRecPerPage: 23 },
            user: { oldField: 'preserved', realname: 'Test Admin' }, serverConfig: { version: '22.5' },
        });
        expect(getAllProfiles()).toHaveLength(1);
        expect(getAllProfiles()[0]?.token).toBe(token);
        expect(getCurrentProfile()).toBeUndefined();
        expect(readFileSync(configFile, 'utf8')).not.toContain(password);
        expect(readFileSync(configFile, 'utf8')).not.toContain('"password"');
        await expect(fetch(new URL('/', session.url))).rejects.toThrow();
    });

    test.each(['AI <browser-login>', ''])('web login forwards runtime attribution without saving it: %j', async assistant => {
        let marker: string | null | undefined;
        const server = mockZentao(req => {
            marker = req.headers.get('ZenTao-Action-Assistant');
            return Response.json({ status: 'success', token });
        });
        const result = await runCli(['--assistant', assistant, 'auth', 'login', '--web', '--no-open'], {}, async url => {
            const response = await submit({ url }, { server, account: 'admin', password });
            expect(response.status).toBe(200);
            await response.text();
        });
        expect(result.exitCode, result.stderr).toBe(0);
        expect(marker).toBe(assistant || null);
        expect(readFileSync(configFile, 'utf8')).not.toContain('assistant');
        expect(readFileSync(configFile, 'utf8')).not.toContain('AI <browser-login>');
    });

    test('keeps failed login retryable and never renders upstream error details', async () => {
        let attempts = 0;
        const server = mockZentao(() => {
            attempts++;
            const status = [500, 401, 200][attempts - 1];
            return status ? new Response(`<script>${password} ${token}</script>`, { status })
                : Response.json({ status: 'success', token });
        });
        const session = await start();
        for (const errorCode of ['loginFailed', 'invalidCredentials', 'invalidLoginResponse']) {
            const failure = await submit(session, { server, account: 'admin', password });
            expect(failure.status).toBe(400);
            const message = await failure.text();
            expect(JSON.parse(message)).toEqual({ errorCode, error: expect.any(String) });
            expect(message).not.toContain(password);
            expect(message).not.toContain(token);
            expect(message).not.toContain('<script>');
            expect(getAllProfiles()).toEqual([]);
        }
        expect((await submit(session, { server, account: 'admin', password })).status).toBe(200);
        expect((await session.result).token).toBe(token);
        expect(attempts).toBe(4);
    });

    test('rejects cross-origin, missing capability and rebound host requests before authentication', async () => {
        let attempts = 0;
        const server = mockZentao(() => { attempts++; return Response.json({ status: 'success', token }); });
        const session = await start();
        const invalidHeaders: Array<Record<string, string | null>> = [
            { Origin: null }, { Origin: 'https://attacker.example' },
            { 'X-Zentao-Login': null }, { 'X-Zentao-Login': 'wrong-session' }, { Host: 'attacker.example' },
        ];
        for (const headers of invalidHeaders) {
            const response = await submit(session, { server, account: 'admin', password }, headers);
            expect(response.status).toBe(403);
            expect(await response.json()).toMatchObject({ errorCode: headers.Host ? 'localOnly' : 'invalidSession' });
            expect((await submit(session, {}, headers, '/cancel')).status).toBe(403);
        }
        const missingHost = await new Promise<string>((resolveResponse, reject) => {
            const socket = createConnection({ host: '127.0.0.1', port: Number(new URL(session.url).port) });
            let response = '';
            socket.on('connect', () => socket.write('GET / HTTP/1.1\r\nConnection: close\r\n\r\n'));
            socket.on('data', data => { response += data; });
            socket.on('end', () => resolveResponse(response));
            socket.on('error', reject);
        });
        expect(missingHost).toMatch(/^HTTP\/1\.1 40[03]\b/);
        expect(attempts).toBe(0);
        expect(getAllProfiles()).toEqual([]);
        expect((await fetch(new URL('/', session.url))).status).toBe(200);
    });

    test('rejects malformed, oversized and unsafe login inputs without contacting ZenTao', async () => {
        let attempts = 0;
        const server = mockZentao(() => { attempts++; return Response.json({ status: 'success', token }); });
        const session = await start();
        const invalidBodies: Array<[unknown, string]> = [
            ['{', 'invalidJson'], [null, 'required'], [[], 'required'], [{}, 'required'],
            [{ server, account: 'admin', password: '' }, 'required'],
            [{ server: 'not-a-url', account: 'admin', password }, 'invalidUrl'],
            ...['file:///etc/passwd', 'https://user:pass@example.com', `${server}?x=1`, `${server}#x`]
                .map(server => [{ server, account: 'admin', password }, 'unsafeUrl'] as [unknown, string]),
        ];
        for (const [body, errorCode] of invalidBodies) {
            const response = await submit(session, body);
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ errorCode, error: expect.any(String) });
        }
        const wrongType = await submit(session, { server, account: 'admin', password }, { 'Content-Type': 'text/plain' });
        expect(wrongType.status).toBe(415);
        expect(await wrongType.json()).toMatchObject({ errorCode: 'invalidRequest' });
        const oversized = await submit(session, { server, account: 'admin', password: 'x'.repeat(17_000) });
        expect(oversized.status).toBe(413);
        expect(await oversized.json()).toMatchObject({ errorCode: 'tooLarge' });
        expect(attempts).toBe(0);
        expect(getAllProfiles()).toEqual([]);
        expect((await submit(session, { server, account: 'admin', password })).status).toBe(200);
        await session.result;
    });

    test.each(['cancel', 'timeout'])('rejects concurrent submissions and %s prevents a late response from saving credentials', async mode => {
        let release!: () => void;
        let entered!: () => void;
        const pending = new Promise<void>(resolve => { release = resolve; });
        const started = new Promise<void>(resolve => { entered = resolve; });
        const server = mockZentao(async () => {
            entered();
            await pending;
            return Response.json({ status: 'success', token });
        });
        cleanup.push(release);
        const session = await start({ waitTimeoutMs: mode === 'timeout' ? 300 : undefined });
        const first = submit(session, { server, account: 'admin', password }).catch(() => undefined);
        await started;
        const duplicate = await submit(session, { server, account: 'admin', password });
        expect(duplicate.status).toBe(409);
        expect(await duplicate.json()).toMatchObject({ errorCode: 'busy' });
        if (mode === 'cancel') expect((await submit(session, {}, {}, '/cancel')).status).toBe(200);
        await expect(session.result).rejects.toMatchObject({ code: mode === 'cancel' ? '1008' : '1009' });
        release();
        await first;
        expect(getAllProfiles()).toEqual([]);
        await expect(fetch(new URL('/', session.url))).rejects.toThrow();
    });

    test('expires and releases its listener without modifying the configuration', async () => {
        const original = readFileSync(configFile, 'utf8');
        const session = await start({ waitTimeoutMs: 20 });
        await expect(session.result).rejects.toMatchObject({ code: '1009' });
        expect(readFileSync(configFile, 'utf8')).toBe(original);
        await expect(fetch(new URL('/', session.url))).rejects.toThrow();
    });

    test('escapes prefilled input and serves a self-contained page without saved credentials or the session key', async () => {
        saveProfile({ ...mockProfile, token });
        const injection = '"><img src=x onerror="alert(1)">&';
        const session = await start({ server: `https://example.com/${injection}`, account: injection, message: injection });
        const response = await fetch(new URL('/', session.url));
        const page = await response.text();
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('referrer-policy')).toBe('no-referrer');
        const csp = response.headers.get('content-security-policy')!;
        expect(csp).toContain("default-src 'none'");
        expect(csp).toContain("frame-ancestors 'none'");
        const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
        expect(nonce).toBeTruthy();
        expect(page).toContain(`<script nonce="${nonce}">`);
        expect(page).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;');
        expect(page).not.toContain(injection);
        expect(page).not.toContain(token);
        expect(page).not.toContain(new URL(session.url).hash.slice(1));
    });
});

describe('CLI login mode selection', () => {
    test.skipIf(!['darwin', 'linux'].includes(process.platform))('falls back when the browser opener is absent and closes the temporary server', async () => {
        const original = readFileSync(configFile, 'utf8');
        const script = `
            import { browserLogin } from ${JSON.stringify(resolve('src/auth/browser-login.ts'))};
            import { setConfigPath } from ${JSON.stringify(resolve('src/config/store.ts'))};
            setConfigPath(${JSON.stringify(configFile)});
            console.log(await browserLogin({ fallbackToTerminal: true }) === undefined ? 'terminal-fallback' : 'unexpected-profile');
        `;
        const child = Bun.spawn({
            cmd: [process.execPath, '--no-env-file', '--eval', script],
            cwd: directory, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
            // Bun can resolve system launchers with an empty PATH; use a directory without executables.
            env: { ...process.env, PATH: directory, ZENTAO_CONFIG_FILE: configFile },
        });
        const timeout = setTimeout(() => child.kill('SIGKILL'), 3_000);
        try {
            const [stdout, stderr, exitCode] = await Promise.all([
                new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
            ]);
            expect(exitCode).toBe(0);
            expect(stdout.trim()).toBe('terminal-fallback');
            expect(stderr).toContain('改用终端登录');
            const url = stderr.match(/http:\/\/127\.0\.0\.1:\d+\/#\w+/)?.[0];
            expect(url).toBeTruthy();
            await expect(fetch(new URL('/', url!))).rejects.toThrow();
            expect(readFileSync(configFile, 'utf8')).toBe(original);
        } finally {
            clearTimeout(timeout);
            child.kill();
        }
    });

    test('explicit web login flushes a successful cancellation response before the CLI exits with E1008', async () => {
        const original = readFileSync(configFile, 'utf8');
        let loginUrl = '';
        const message = '完成登录后，回到 Codex 即可继续使用禅道。';
        const result = await runCli(['auth', 'login', '--web', '--message', message], {}, async url => {
            loginUrl = url;
            const page = await (await fetch(new URL('/', url))).text();
            expect(page).toContain(message);
            const response = await submit({ url }, {}, {}, '/cancel');
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ ok: true });
        });
        expect(loginUrl).toBeTruthy();
        expect(result.exitCode).toBe(130);
        expect(result.stderr).toContain('E1008');
        expect(result.stdout).toBe('');
        expect(readFileSync(configFile, 'utf8')).toBe(original);
        await expect(fetch(new URL('/', loginUrl))).rejects.toThrow();
    });

    test('rejects web conflicts and incomplete secrets before starting an interactive flow', async () => {
        for (const args of [
            ['--web', '--no-browser'], ['--web', '--use-env'], ['--web', '--password', password], ['--web', '--token', token],
        ]) {
            const result = await runCli(['auth', 'login', ...args]);
            expect(result.exitCode).toBe(2);
            expect(result.stderr).toContain('E2009');
            expect(result.stderr).not.toContain('http://127.0.0.1:');
            expect(result.stderr).not.toContain(password);
            expect(result.stderr).not.toContain(token);
        }
        const incomplete = await runCli(['auth', 'login', '--password', password]);
        expect(incomplete.exitCode).toBe(1);
        expect(incomplete.stderr).toContain('E1001');
    });

    test('returns a login hint promptly in a headless environment or with terminal login and no TTY', async () => {
        for (const args of [[], ['--no-browser']]) {
            const result = await runCli(['auth', 'login', ...args]);
            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain('E1006');
            expect(result.stderr).not.toContain('http://127.0.0.1:');
        }
    });

    test('login explains an empty response without replacing the saved profile', async () => {
        const server = mockZentao(() => new Response(''));
        const original = JSON.stringify({ currentProfile: `admin@${server}`, profiles: [{ ...mockProfile, server }] });
        writeFileSync(configFile, original);
        const result = await runCli(['login', '-s', server, '-u', 'admin', '-p', password]);
        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr.trim()).toBe('Error(E1017): 禅道登录响应为空或格式异常，请检查站点根地址和 API v2 登录接口');
        expect(readFileSync(configFile, 'utf8')).toBe(original);
    });

    test.each([
        ['truncated JSON', `{"token":"${token}"`, '1017'],
        ['an HTML page', `<html>${password}</html>`, '1017'],
        ['a PHP error page', `<br>\n<b>Fatal error</b>: ${password}`, '1017'],
        ['a missing token', '{"status":"success"}', '1017'],
        ['an explicit rejection', `{"status":"fail","message":"${password}"}`, '1003'],
    ])('auth login handles %s without exposing credentials in JSON output', async (_, body, code) => {
        const server = mockZentao(() => new Response(body));
        const result = await runCli(['auth', 'login', '--use-env', '--format=json'], {
            ZENTAO_URL: server, ZENTAO_ACCOUNT: 'admin', ZENTAO_PASSWORD: password,
        });
        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe('');
        expect(JSON.parse(result.stderr)).toEqual({ ok: false, error: { code, message: expect.any(String) } });
        expect(result.stderr).not.toContain(password);
        expect(result.stderr).not.toContain(token);
        expect(getAllProfiles()).toEqual([]);
    });

    test('retains explicit and environment authentication without a browser and respects the selected config file', async () => {
        const server = mockZentao();
        for (const mode of ['password', 'token', 'environment']) {
            const args = mode === 'environment' ? ['auth', 'login', '--use-env']
                : ['auth', 'login', '-s', server, '-u', 'admin', mode === 'password' ? '-p' : '-t', mode === 'password' ? password : token];
            const result = await runCli(args, mode === 'environment'
                ? { ZENTAO_URL: server, ZENTAO_ACCOUNT: 'admin', ZENTAO_PASSWORD: password } : {});
            expect(result.exitCode).toBe(0);
            expect(result.stdout).toContain('saved: admin@');
            expect(result.stdout + result.stderr).not.toContain(password);
            expect(result.stdout + result.stderr).not.toContain(token);
            expect(result.stderr).not.toContain('浏览器');
            const saved = JSON.parse(readFileSync(configFile, 'utf8'));
            expect(saved.profiles).toHaveLength(1);
            expect(saved.profiles[0]).toMatchObject({ account: 'admin', server, token });
            expect(saved.profiles[0].password).toBeUndefined();
        }
    });

    test.each(['explicit', 'environment'])('login saves the selected token when both %s credentials are supplied', async (source) => {
        const server = mockZentao();
        const providedToken = 'provided-token';
        const args = source === 'explicit'
            ? ['login', '--server', server, '--user', 'admin', '--password', password, '--token', providedToken]
            : ['auth', 'login', '--use-env'];
        const env = source === 'environment'
            ? { ZENTAO_URL: server, ZENTAO_ACCOUNT: 'admin', ZENTAO_PASSWORD: password, ZENTAO_TOKEN: providedToken } : undefined;
        for (const preferPassword of [false, true]) {
            const result = await runCli([...(preferPassword ? ['--prefer-password'] : []), ...args], env);
            expect(result.exitCode, result.stderr).toBe(0);
            expect(JSON.parse(readFileSync(configFile, 'utf8')).profiles[0].token).toBe(preferPassword ? token : providedToken);
        }
    });

    test('root login selects the account while auth login only saves it unless requested', async () => {
        const server = mockZentao();
        for (const command of [['auth', 'login'], ['auth', 'login', '--select'], ['login']]) {
            writeFileSync(configFile, JSON.stringify({ profiles: [] }));
            const result = await runCli([...command, '-s', server, '-u', 'admin', '-p', password, '--format=json']);
            expect(result.exitCode, result.stderr).toBe(0);
            const selected = command[0] === 'login' || command.includes('--select');
            expect(JSON.parse(result.stdout).data.selected).toBe(selected);
            expect(JSON.parse(readFileSync(configFile, 'utf8')).currentProfile ?? null).toBe(selected ? `admin@${server}` : null);
        }
    });
});
