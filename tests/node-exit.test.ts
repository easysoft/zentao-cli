import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

let root: string;
let config: string;

beforeAll(() => {
    // Build the npm entry in isolation so a previous build cannot mask a regression.
    root = mkdtempSync(resolve('node_modules/.zentao-node-exit-'));
    config = join(root, 'zentao.json');
    mkdirSync(join(root, 'bin'));
    copyFileSync('bin/zentao.js', join(root, 'bin', 'zentao.js'));
    copyFileSync('package.json', join(root, 'package.json'));
    const build = Bun.spawnSync([process.execPath, '--no-env-file', 'scripts/build.ts', '--minify', '--outdir', join(root, 'dist')]);
    expect(build.exitCode, build.stderr.toString()).toBe(0);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

let server: ReturnType<typeof Bun.serve>;
let loginBody: string;
const requests: string[] = [];
const projects: unknown[] = [];
beforeEach(() => {
    requests.length = 0;
    projects.length = 0;
    loginBody = JSON.stringify({ status: 'success', token: 'new-token' });
    server = Bun.serve({
        hostname: '127.0.0.1', port: 0,
        async fetch(request) {
            const url = new URL(request.url);
            requests.push(request.method + ' ' + url.pathname);
            if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '22.2' });
            if (url.pathname === '/api.php/v2/users/login') return new Response(loginBody, { headers: { 'Content-Type': 'application/json' } });
            if (url.pathname === '/api.php/v2/users') return Response.json({ users: [{ account: 'dev' }] });
            if (url.pathname === '/api.php/v2/projects' && request.method === 'POST') {
                projects.push(await request.json());
                return Response.json({ status: 'fail', message: 'Products does not exist.' });
            }
            return new Response(null, { status: 404 });
        },
    });
    const profile = { server: server.url.origin, account: 'dev', token: 'saved-token' };
    writeFileSync(config, JSON.stringify({ profiles: [profile], currentProfile: `dev@${server.url.origin}` }));
});
afterEach(() => server.stop(true));

async function runNode(args: string[], expectedExit: number) {
    const child = Bun.spawn(['node', 'bin/zentao.js', ...args, '--format', 'json'], {
        cwd: root, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout: 10_000,
        env: {
            ...process.env, HOME: root, USERPROFILE: root, XDG_CONFIG_HOME: root, ZENTAO_CONFIG_FILE: config,
            ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_PASSWORD: '', ZENTAO_TOKEN: '',
            ZENTAO_BASIC_URL: '', ZENTAO_BASIC_USER: '', ZENTAO_BASIC_PASSWORD: '',
        },
    });
    const [stdout, stderr, exit] = await Promise.all([
        new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    expect(stdout + stderr).not.toMatch(/UV_HANDLE_CLOSING|Assertion failed/i);
    expect(child.signalCode, stderr).toBeNull();
    expect(exit, stderr).toBe(expectedExit);
    expect(expectedExit === 0 ? stderr : stdout).toBe('');
    // Parse the entire stream to catch truncated JSON and trailing diagnostics.
    return JSON.parse(expectedExit === 0 ? stdout : stderr);
}

test('#7: Node exits cleanly after a rejected project create', async () => {
    const project = {
        name: 'bad-probe', model: 'scrum', begin: '2026-06-15', end: '2026-06-30',
        // The current API schema requires string product IDs to reach the server.
        products: ['999999'], parent: 999999, workflowGroup: 0,
    };
    const result = await runNode(['project', 'create', '--data', JSON.stringify(project)], 1);
    expect(projects).toEqual([project]);
    expect(result).toMatchObject({ ok: false, error: { code: '2008', message: expect.stringContaining('Products does not exist.') } });
}, 15_000);

test('#6: Node saves the new token and exits cleanly after login', async () => {
    const result = await runNode(['login', '-s', server.url.origin, '-u', 'dev', '-p', 'fixture'], 0);
    expect(result).toMatchObject({ ok: true, data: { saved: `dev@${server.url.origin}`, selected: true } });
    expect(JSON.parse(readFileSync(config, 'utf8')).profiles).toMatchObject([{ token: 'new-token' }]);
}, 15_000);

test.each(['', '{"status":', '{"status":"success"}'])('#6: Node reports invalid login response %j and keeps the profile', async body => {
    loginBody = body;
    const before = readFileSync(config, 'utf8');
    const result = await runNode(['login', '-s', server.url.origin, '-u', 'dev', '-p', 'fixture'], 1);
    expect(requests).toEqual(['POST /api.php/v2/users/login']);
    expect(result).toMatchObject({ ok: false, error: { code: '1017' } });
    expect(readFileSync(config, 'utf8')).toBe(before);
}, 15_000);
