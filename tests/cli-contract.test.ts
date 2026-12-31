import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
let dir: string;
let server: ReturnType<typeof Bun.serve>;
let calls: Array<{ path: string; body?: unknown; query: Record<string, string> }>;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'zentao-contract-'));
    calls = [];
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
        const url = new URL(req.url);
        calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), ...(req.method === 'POST' ? { body: await req.json() } : {}) });
        if (url.searchParams.has('mode')) return Response.json({ version: '22.7' });
        if (req.method === 'POST' && url.pathname.endsWith('/products')) return Response.json({ status: 'success', data: { id: 1, code: 'P' } });
        if (url.pathname.endsWith('/products/1')) return Response.json({ product: { id: 1, name: 'Original' } });
        return Response.json({ status: 'success', id: 1, products: [], data: [], rows: [], fields: [] });
    } });
    const url = `http://127.0.0.1:${server.port}`;
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ currentProfile: `test@${url}`, profiles: [{
        server: url, account: 'test', token: 'test-token', loginTime: new Date().toISOString(), serverConfig: { version: '22.7' },
    }] }));
});
afterEach(() => { server.stop(true); rmSync(dir, { recursive: true, force: true }); });
async function run(args: string[], stdin = '', env: Record<string, string> = {}) {
    const child = Bun.spawn([process.execPath, '--no-env-file', 'src/index.ts', '--config', join(dir, 'config.json'), ...args], {
        env: { ...process.env, XDG_CACHE_HOME: dir, ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_TOKEN: '', ZENTAO_PASSWORD: '', ...env },
        stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
    });
    child.stdin.write(stdin);
    child.stdin.end();
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { stdout, stderr, exitCode };
}
test('CLI help and shell completion use the selected site and omit empty modules', async () => {
    const profile = (account: string, version: string) => ({ server: server.url.origin, account, token: 'test-token',
        serverConfig: { version }, loginTime: new Date().toISOString() });
    const config = join(dir, 'config.json');
    writeFileSync(config, JSON.stringify({ currentProfile: `old@${server.url.origin}`, profiles: [
        profile('old', '22.0'), profile('new', 'biz13.5'),
    ] }));
    const names = async (...args: string[]) => {
        const result = await run([...args, '--format=json']);
        expect(result.exitCode, result.stderr).toBe(0);
        return JSON.parse(result.stdout).data.commands.map((command: { name: string }) => command.name);
    };
    const help = (await run(['help'])).stdout;
    const [builtins, modules] = help.split('\n\n禅道模块命令:\n');
    expect(builtins).toContain('\n\n内置命令:\n  help ');
    expect(builtins).toContain('\n  self ');
    expect(builtins).not.toContain('\n  story ');
    expect(modules).toContain('  story ');
    expect(modules).not.toContain('  self ');
    expect(modules).not.toContain('  repo ');
    expect((await run(['--help'])).stdout).toBe(help);
    expect(await names('help')).not.toContain('repo');
    expect(await names('help', 'story')).not.toContain('get-grades');
    const story = (await run(['story', '--help'])).stdout;
    expect(story).toContain('\n\n命令:\n');
    expect(story).not.toContain('get-grades');
    expect((await run(['story'])).stdout).not.toContain('get-grades');
    expect((await run(['completion', 'candidates', '--', 'story', 'get-g'])).stdout).toBe('');
    expect((await run(['completion', 'candidates', '--', '--profile', 'new', 'story', 'get-g'])).stdout.trim()).toBe('get-grades');
    expect(await names('--profile=new', 'help', 'story')).toContain('get-grades');
    const unsupported = await run(['help', 'story', 'get-grades', '--format=json']);
    expect(JSON.parse(unsupported.stderr).error).toMatchObject({ code: '2010', message: expect.stringContaining('22.0') });
    const flagHelp = await run(['story', 'get-grades', '--help', '--format=json']);
    expect(JSON.parse(flagHelp.stderr).error).toMatchObject({ code: '2010' });
    const withOptions = await run(['repo', 'list', '--page', '1', '--help', '--format=json']);
    expect(JSON.parse(withOptions.stderr).error).toMatchObject({ code: '2010' });
    expect(calls).toEqual([]);

    const env = { ZENTAO_URL: server.url.href };
    const live = await run(['help', 'story', '--format=json'], '', env);
    expect(JSON.parse(live.stdout).data.commands).toContainEqual(expect.objectContaining({ name: 'get-grades' }));
    expect((await run(['--profile=old', 'story', '--help'], '', env)).stdout).not.toContain('get-grades');
    expect(calls).toEqual([{ path: '/', query: { mode: 'getconfig' } }]);
});
test('help and completion share a refreshed version without rewriting the profile', async () => {
    const url = server.url.origin;
    const config = join(dir, 'config.json');
    const original = JSON.stringify({ currentProfile: `test@${url}`, profiles: [{
        server: url, account: 'test', token: 'test-token', loginTime: '2000-01-01T00:00:00Z', serverConfig: { version: '22.0' },
    }] });
    writeFileSync(config, original);
    const connected = await run(['story', '--help']);
    expect(connected.stdout).toContain('get-grades');
    expect((await run(['completion', 'candidates', '--', 'story', 'get-g'])).stdout.trim()).toBe('get-grades');
    expect(calls).toEqual([{ path: '/', query: { mode: 'getconfig' } }]);
    expect(readFileSync(config, 'utf8')).toBe(original);
    server.stop(true);
    const offline = await run(['story', '--help']);
    expect(offline.exitCode, offline.stderr).toBe(0);
    expect(offline.stdout).toContain('get-grades');
});
test('offline discovery uses a stale profile or the full tree when no version is known', async () => {
    const url = server.url.origin;
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ currentProfile: `test@${url}`, profiles: [{
        server: url, account: 'test', token: 'test-token', serverConfig: { version: '22.0' },
    }] }));
    server.stop(true);
    const saved = await run(['story', '--help']);
    expect(saved.exitCode, saved.stderr).toBe(0);
    expect(saved.stdout).toContain('创建');
    expect(saved.stdout).not.toContain('get-grades');
    const env = { ZENTAO_URL: url + '/other' };
    const help = await run(['help', 'file', 'read', '--format=json'], '', env);
    expect(help.exitCode, help.stderr).toBe(0);
    expect(JSON.parse(help.stdout).data.command).toBe('file read');
    expect(help.stderr).toBe('');
    const tab = await run(['completion', 'candidates', '--', 'file', 're'], '', env);
    expect(tab).toEqual({ exitCode: 0, stdout: 'read\n', stderr: '' });
});
test('URL-only discovery caches by installation and never bypasses business version checks', async () => {
    const env = { ZENTAO_URL: server.url.origin };
    const tab = await run(['completion', 'candidates', '--', 'file', 're'], '', env);
    expect(tab).toEqual({ exitCode: 0, stdout: 'read\n', stderr: '' });
    const same = await run(['help', 'file', '--format=json'], '', { ZENTAO_URL: env.ZENTAO_URL + '/' });
    expect(JSON.parse(same.stdout).data.commands.map((cmd: { name: string }) => cmd.name)).toContain('read');
    expect(calls).toHaveLength(1);
    await run(['--help'], '', { ZENTAO_URL: env.ZENTAO_URL + '/other' });
    expect(calls.map(call => call.path)).toEqual(['/', '/other/']);
    const business = await run(['my', 'profile', '--format=json'], '', { ...env, ZENTAO_ACCOUNT: 'test', ZENTAO_TOKEN: 'test-token' });
    expect(JSON.parse(business.stderr).error.code).toBe('2010');
    expect(calls.map(call => call.path)).toEqual(['/', '/other/', '/']);
});
test('a timed-out refresh preserves the last version and respects command cancellation', async () => {
    const env = { ZENTAO_URL: server.url.origin, ZENTAO_ACCOUNT: 'tester', ZENTAO_TOKEN: 'private-token' };
    const args = ['completion', 'candidates', '--', 'story', 'get-g'];
    expect((await run(args, '', env)).stdout.trim()).toBe('get-grades');
    const cacheDir = join(dir, 'zentao', 'versions');
    const cache = join(cacheDir, readdirSync(cacheDir)[0]);
    expect(JSON.parse(readFileSync(cache, 'utf8'))).toEqual({ version: '22.7', fetchedAt: expect.any(Number) });
    const stale = JSON.stringify({ version: '22.0', fetchedAt: Date.now() - 25 * 60 * 60 * 1000 });
    writeFileSync(cache, stale);
    server.reload({ async fetch() {
        await Bun.sleep(200);
        return Response.json({ version: '22.7' });
    } });
    expect(await run(['--timeout=40', ...args], '', env)).toEqual({ exitCode: 0, stdout: '', stderr: '' });
    expect(readFileSync(cache, 'utf8')).toBe(stale);
    const cancelled = await run(['--command-timeout=40', 'help', 'story', '--format=json'], '', env);
    expect(cancelled.exitCode).toBe(1);
    expect(JSON.parse(cancelled.stderr).error.code).toBe('5001');
    expect((await run(['--timeout=1000', ...args], '', env)).stdout.trim()).toBe('get-grades');
});
test('consecutive completions avoid repeated timeouts and explicit help can retry immediately', async () => {
    const env = { ZENTAO_URL: server.url.origin };
    const args = ['completion', 'candidates', '--', 'file', 're'];
    let requests = 0;
    server.reload({ async fetch() {
        if (++requests === 1) await Bun.sleep(900);
        return Response.json({ version: '22.4' });
    } });
    for (let i = 0; i < 3; i++) {
        expect(await run(args, '', env)).toEqual({ exitCode: 0, stdout: 'read\n', stderr: '' });
    }
    expect(requests).toBe(1);
    const online = await run(['file', '--help'], '', env);
    expect(online.exitCode, online.stderr).toBe(0);
    expect(await run(args, '', env)).toEqual({ exitCode: 0, stdout: '', stderr: '' });
    expect(requests).toBe(2);
});
test('unwritable or malformed version caches do not break discovery', async () => {
    const env = { ZENTAO_URL: server.url.origin };
    const args = ['help', 'file', '--format=json'];
    const noCache = await run(args, '', { ...env, XDG_CACHE_HOME: join(dir, 'config.json') });
    expect(noCache.exitCode, noCache.stderr).toBe(0);
    expect((await run(args, '', env)).stdout).toBe(noCache.stdout);
    const cacheDir = join(dir, 'zentao', 'versions');
    const cache = join(cacheDir, readdirSync(cacheDir)[0]);
    writeFileSync(cache, JSON.stringify({ version: 'invalid', fetchedAt: Date.now() }));
    expect((await run(args, '', env)).stdout).toBe(noCache.stdout);
    expect(calls).toHaveLength(3);
});
test('testcase step help uses string-array examples for create and update', async () => {
    for (const action of ['create', 'update']) {
        const result = await run(['testcase', action, '--help']);
        expect(result.exitCode, result.stderr).toBe(0);
        const help = result.stdout.replace(/\s+/g, ' ');
        expect(help).toContain('用例步骤（字符串数组），例如 ["步骤1", "步骤1.1"]');
        expect(help).toContain('用例步骤期望（字符串数组），例如 ["期望1", "期望1.1"]');
        expect(help).toContain('用例步骤类型（字符串数组，元素为 step 或 group），例如 ["group", "step"]');
        expect(help).not.toContain('嵌套');
        const json = await run(['help', 'testcase', action, '--format=json']);
        expect(json.exitCode, json.stderr).toBe(0);
        const properties = JSON.parse(json.stdout).data.requestBody.schema.properties;
        expect(properties).toMatchObject({
            steps: { type: 'array', description: '用例步骤（字符串数组），例如 ["步骤1", "步骤1.1"]' },
            expects: { type: 'array', description: '用例步骤期望（字符串数组），例如 ["期望1", "期望1.1"]' },
            stepType: { type: 'array', description: '用例步骤类型（字符串数组，元素为 step 或 group），例如 ["group", "step"]' },
        });
        expect(JSON.stringify(properties)).not.toContain('嵌套');
    }
});
test('typed flags preserve string values and the view does not alter writes', async () => {
    const result = await run(['product', 'create', '--name', '007', '--desc=true', '--format=json', '--view=basic']);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ name: '007', desc: 'true' });
    expect(calls.at(-1)?.body).not.toHaveProperty('view');
    expect(JSON.parse(result.stdout).data).toEqual({ id: 1, code: 'P' });
});
test.each([
    ['bug', 'update', '1e2', '--title=Test'],
    ['bug', 'update', '--bug-id=1.0', '--title=Test'],
    ['product', 'get', '+7'],
    ['product', 'get', '0x10'],
    ['product', 'get', '12abc'],
    ['product', 'get', '1,,2'],
    ['product', 'get', '9007199254740992'],
    ['product', 'get', '--product-id=1e2', '--product-id=100'],
    ['file', 'get', '1e03', '--object-id=2e1'],
    ['story', 'create', '--product-id=1e2', '--title=Test'],
    ['story', 'create', '--product', '0x10', '--title=Test'],
    ['story', 'create', '--product=7', '--execution=1.0', '--title=Test'],
    ['story', 'create', '--product=7', '--module=2e1', '--title=Test'],
    ['task', 'update', '123', '--story=1e2'],
    ['testtask', 'link-case', '17', '--case=42', '--case=1e2', '--data-version=2', '--data-version=1'],
    ['knowledge', 'search', '--keywords=test', '--lib-ids=1e2'],
    ['bug', 'list', '--project='],
    ['bug', 'list', '--execution=1e2', '--execution=100'],
    ['story', 'create', '--product', '7', '--product=9', '--title=Test'],
    ['bug', 'list', '--project=7', '--project', '9'],
    ['bug', 'update', '--ids=1', '--ids', '2', '--title=Test'],
    ['bug', 'update', '--ids=1e2', '--ids=100', '--title=Test'],
    ['product', 'create', '--data={bad', '--data', '{"name":"Test"}'],
    ['product', 'create', '--data=@-', '--data={"name":"Test"}'],
    ['product', 'create', '--data', '{"name":"First"}', '--data={"name":"Last"}'],
].map(args => ({ args })))('rejects ambiguous IDs and conflicting options before HTTP: $args', async ({ args }) => {
    const result = await run([...args, '--format=json']);
    expect(calls).toEqual([]);
    expect(result.exitCode, result.stderr).toBe(2);
    expect(JSON.parse(result.stderr).error.code).toBe('2009');
});
test('equivalent IDs preserve typed arrays, signed decimals and dash-leading text', async () => {
    const result = await run([
        'story', 'create', '--product', '007', '--product=7', '--product-id=07', '--execution=0', '--module=0',
        '--title', '-draft', '--estimate', '-1.5', '--reviewer', 'alice', '--reviewer=bob', '--format=json',
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({
        productID: 7, execution: 0, module: 0, title: '-draft', estimate: -1.5, reviewer: ['alice', 'bob'],
    });
});
test('identical repeated --data and --ids do not repeat requests', async () => {
    const create = await run(['product', 'create', '--data={"name":"Test"}', '--data', '{"name":"Test"}']);
    expect(create.exitCode, create.stderr).toBe(0);
    const get = await run(['product', 'get', '--ids=1,01', '--ids', '1,01']);
    expect(get.exitCode, get.stderr).toBe(0);
    expect(calls.filter(call => !call.query.mode).map(call => call.path)).toEqual(['/api.php/v2/products', '/api.php/v2/products/1']);
});
test('bug deadlines are independent of request and command timeouts', async () => {
    const result = await run([
        '--command-timeout', '5000', 'bug', 'create', '--product=12', '--title=Login', '--opened-build=trunk',
        '--deadline', '2027-01-02', '--timeout=1000', '--format=json',
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toEqual({ productID: 12, title: 'Login', openedBuild: ['trunk'], deadline: '2027-01-02' });
});
test.each([['--deadline', '30000'], ['--deadline=30000']].map(args => ({ args })))(
    'rejects a millisecond deadline before sending a write: %j', async ({ args }) => {
        const result = await run(['task', 'update', '123', ...args, '--format=json']);
        expect(result.exitCode).toBe(2);
        expect(JSON.parse(result.stderr).error).toMatchObject({ code: '2009', message: expect.stringContaining('--command-timeout') });
        expect(calls).toEqual([]);
    },
);
test('link-case sends paired case versions through the business flag', async () => {
    const result = await run([
        'testtask', 'link-case', '17', '--case', '42', '--case', '53',
        '--data-version', '2', '--data-version', '1', '--format=json',
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).ok).toBe(true);
    expect(calls.at(-1)).toMatchObject({
        path: '/api.php/v2/testtasks/17/linkCase',
        body: { case: [42, 53], version: [2, 1] },
    });
});
test.each([['--color', 'auto'], ['--color=always'], ['--color', 'never']].map(args => ({ args })))(
    'rejects the old terminal color mode before updating a testcase: %j', async ({ args }) => {
        const result = await run(['testcase', 'update', '7', ...args, '--format=json']);
        expect(result.exitCode).toBe(2);
        expect(JSON.parse(result.stderr).error).toMatchObject({ code: '2009', message: expect.stringContaining('--output-color') });
        expect(calls).toEqual([]);
    },
);
test('field views use the selected profile, with explicit fields taking priority even in batches', async () => {
    const basic = { id: 1, name: 'Task', pri: 1, status: 'doing' };
    const standard = { ...basic, assignedTo: { account: 'tester', realname: 'Test' }, deadline: '2026-12-31' };
    const task = { ...standard, keywords: 'other', view: 'kanban' };
    server.reload({ fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '22.7' });
        if (url.pathname.endsWith('/my/tasks')) return Response.json({ tasks: [task] });
        return Response.json({ task });
    } });
    const file = join(dir, 'config.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    config.profiles.push({ ...config.profiles[0], account: 'other' });
    writeFileSync(file, JSON.stringify(config));
    const data = async (...args: string[]) => {
        const result = await run([...args, '--format=json']);
        expect(result.exitCode, result.stderr).toBe(0);
        return JSON.parse(result.stdout).data;
    };
    expect(await data('task', 'get', '1')).toEqual(standard);
    await data('config', 'set', 'defaultListView', 'standard');
    await data('config', 'set', 'defaultDetailView', 'full');
    const saved = readFileSync(file, 'utf8');
    expect(await data('config', 'list')).toEqual(expect.arrayContaining([
        { key: 'defaultListView', value: 'standard', source: 'profile' },
        { key: 'defaultDetailView', value: 'full', source: 'profile' },
    ]));
    expect(await data('my', 'tasks')).toEqual([standard]);
    expect(await data('my', 'tasks', '--view=basic', '--fields=id,assignedTo')).toEqual([{ id: task.id, assignedTo: task.assignedTo }]);
    expect(await data('task', 'get', '1')).toEqual(task);
    expect(await data('task', 'get', '1', '--view=basic')).toEqual(basic);
    expect(await data('task', 'get', '--ids=1', '--view=basic', '--fields=view,assignedTo.account'))
        .toEqual([{ objectID: 1, ok: true, data: { view: 'kanban', assignedTo: { account: 'tester' } }, meta: { resultObjectType: 'task' } }]);
    expect(await data('--profile=other', 'my', 'tasks')).toEqual([basic]);
    expect(readFileSync(file, 'utf8')).toBe(saved);
    await data('config', 'unset', 'defaultListView');
    expect(await data('my', 'tasks')).toEqual([basic]);
    expect(await data('config', 'get', 'defaultDetailView')).toMatchObject({ value: 'full', source: 'profile' });
}, { timeout: 15_000 });

test('CLI --all checks the last page before limiting or printing any records', async () => {
    const pages: number[] = [];
    let incomplete = true;
    server.reload({ fetch(req) {
        const query = new URL(req.url).searchParams;
        if (query.has('mode')) return Response.json({ version: '22.7' });
        const pageID = Number(query.get('pageID'));
        pages.push(pageID);
        const ids = pageID === 1 ? [1, 2] : incomplete ? [3] : [3, 4];
        return Response.json({
            products: ids.map(id => ({ id, desc: `<p>Product ${id}</p>` })),
            pager: { pageID, recPerPage: Number(query.get('recPerPage')), recTotal: 4 },
        });
    } });
    const args = ['product', 'list', '--all', '--page-size=2', '--max-items=1', '--sort=id:desc',
        '--search=Product', '--search-fields=desc', '--html-to-markdown', '--fields=desc', '--format=json'];
    const failed = await run(args);
    expect(failed.exitCode).toBe(1);
    expect(failed.stdout).toBe('');
    expect(JSON.parse(failed.stderr)).toMatchObject({ ok: false, error: { code: '2008' } });
    expect(pages.splice(0)).toEqual([1, 2]);

    incomplete = false;
    const result = await run(args);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
        ok: true, data: [{ desc: 'Product 4' }],
        meta: { processingScope: 'all', fetched: 4, returned: 1, total: 4, truncated: true, hasMore: false },
    });
    expect(pages.splice(0)).toEqual([1, 2]);
    const basic = await run(['product', 'list', '--all', '--page-size=2', '--max-items=1', '--sort=desc:desc',
        '--filter=desc~Product', '--search=Product', '--search-fields=desc', '--format=json']);
    expect(basic.exitCode, basic.stderr).toBe(0);
    const output = JSON.parse(basic.stdout);
    expect(output.data).toEqual([{ id: 4 }]);
    expect(output.meta).toMatchObject({ processingScope: 'all', fetched: 4, returned: 1, total: 4, truncated: true });
    expect(pages).toEqual([1, 2]);
});
test('only the parsed output color option enables ANSI for a Markdown detail', async () => {
    const args = ['product', 'get', '1', '--format=markdown'];
    const plain = await run(['--assistant', '--output-color=always', ...args]);
    expect(plain.exitCode, plain.stderr).toBe(0);
    expect(plain.stdout).toBe('* id: 1\n* name: Original\n');
    const colored = await run(['--output-color=always', '--assistant', '--output-color=never', ...args]);
    expect(colored.exitCode, colored.stderr).toBe(0);
    expect(colored.stdout).toBe(Bun.markdown.ansi(plain.stdout.trimEnd()) + '\n');
});
for (const args of [
    ['product', 'list', '--paeg=2'], ['product', 'list', '--view=unknown'], ['product', 'create', '--name=x', '--name=y'],
    ['db', 'query', '--sql=select 1', '--count', '--no-count'],
    ['db', 'query', '--data={"sql":"select 1","page":-1}'],
    ['db', 'query', '--all', '--data={"sql":"select 1","page":2}'],
    ['product', 'list', '--all', '--page=1'], ['product', 'list', '--all', '--format=raw'],
    ['product', 'get', '--ids=1,2', '--format=raw'], ['product', 'list', '--page=-2'],
    ['product', 'list', '--params=[]'], ['product', 'create', '{"name":"old positional JSON"}'], ['product', 'create', '--name=x', '--data={broken'],
    ['product', 'create', '--name=x', '--data={"name":"y"}'],
    ['bug', 'list', '--product=1', '--project=2'],
    ['product', 'get', '1', '--product-id=2'],
    ['product', 'create', '--ids=1,2', '--name=x'],
    ['product', 'delete', '--ids=1,x,2', '--yes'],
    ['knowledge', 'search', '--keywords=test', '--lib-ids=1', '--page-size=101'],
    ['knowledge', 'search', '--keywords=test', '--data={"libIDs":["1"]}'],
]) {
    test(`rejects before HTTP: ${args.join(' ')}`, async () => {
        const result = await run(args);
        expect(result.exitCode, `${args.join(' ')}: ${result.stderr}`).not.toBe(0);
        expect(calls, args.join(' ')).toHaveLength(0);
    });
}
test('only explicit stdin supplies a request body and malformed input fails before HTTP', async () => {
    const args = ['product', 'create', '--format=json'];
    const missing = await run(args, '{"name":"unexpected"}');
    expect(JSON.parse(missing.stderr).error.code).toBe('2003');
    const malformed = await run([...args, '--data=@-'], '{"name":}');
    expect(JSON.parse(malformed.stderr).error.code).toBe('2007');
    expect(calls).toHaveLength(0);
    const created = await run([...args, '--data=@-'], '{"name":"from stdin"}');
    expect(created.exitCode, created.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ name: 'from stdin' });
});
test('POST query bodies accept explicit stdin and boolean negation', async () => {
    for (const args of [ ['--data=@-'], ['--sql', 'select 1', '--no-count'] ]) {
        const result = await run(['db', 'query', ...args, '--format=json'], '{"sql":"select 1","count":false}');
        expect(result.exitCode, result.stderr).toBe(0);
        expect(calls.at(-1)?.body).toMatchObject({ sql: 'select 1', count: false });
    }
});
test('explicit actions, arbitrary path targets, and repeated typed arrays', async () => {
    const noAction = await run(['product']);
    expect(noAction.stdout).toContain('list');
    expect(calls).toHaveLength(0);
    for (const args of [['get', 'product', '1'], ['product', '1'], ['do', 'bug', 'resolve', '1']]) {
        expect((await run(args)).exitCode).not.toBe(0);
    }
    expect(calls).toHaveLength(0);
    expect((await run(['db', 'table', 'zt_user'])).exitCode).toBe(0);
    expect(calls.at(-1)?.path).toContain('zt_user');
    const result = await run(['knowledge', 'search', '--keywords=a', '--keywords=b', '--lib-ids=1', '--lib-ids=2', '--page=3', '--format=json']);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ keywords: ['a', 'b'], libIDs: [1, 2], pageID: 3 });
});

for (const args of [['version'], ['profile', 'list'], ['profile', 'show'], ['config', 'list'],
    ['config', 'get', 'timeout'], ['config', 'set', 'timeout', '2000'], ['config', 'unset', 'timeout'], ['config', 'path'],
    ['auth', 'status'], ['help', 'bug', 'create']]) {
    test(`quiet JSON result: ${args.join(' ')}`, async () => {
        const result = await run(['--format=json', '--quiet', ...args]);
        expect(result.exitCode, `${args}: ${result.stderr}`).toBe(0);
        expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, data: expect.anything(), meta: {} });
        expect(result.stderr).toBe('');
        expect(calls).toHaveLength(0);
    });
}

for (const args of [['unknown'], ['product', 'list', '--paeg=2'], ['product', 'create', '--name=x', '--name=y'],
    ['--command-timeout=0', 'version'], ['--deadline=30000', 'product', 'list'],
    ['--color=always', 'product', 'list'], ['--output-color=red', 'product', 'list'],
    ['task', 'update', '123', '--data-deadline=2027-01-02'],
    ['db', 'query', '--sql=select 1', '--count', '--no-count'],
    ['db', 'query', '--data={"sql":"select 1","page":-1}'],
    ['db', 'query', '--all', '--data={"sql":"select 1","page":2}'],
    ['product', 'get', '--ids=1,2', '--format=raw'], ['--timeout=1oops', 'version'], ['auth', 'login', '--web'], ['skill', 'install'], ['mcp', 'install']]) {
    test(`JSON usage error: ${args.join(' ')}`, async () => {
        const result = await run(['--no-input', '--format=json', ...args]);
        expect(result.exitCode, `${args}: ${result.stderr}`).toBe(2);
        expect(result.stdout).toBe('');
        expect(JSON.parse(result.stderr)).toMatchObject({ ok: false, error: { code: '2009' } });
        expect(calls).toHaveLength(0);
    });
}

for (const flag of ['--steps', '--expects', '--step-type']) {
    test(`rejects nested testcase ${flag} objects before HTTP`, async () => {
        const result = await run([
            'testcase', 'create', '--product-id=1', '--title=Example', '--type=feature',
            `${flag}= {"1":"Example","1.1":"Example child"}`, '--format=json',
        ]);
        expect(result.exitCode, result.stdout).not.toBe(0);
        expect(JSON.parse(result.stderr).error.code).toBe('2009');
        expect(calls).toHaveLength(0);
    });
}

test('testcase update rejects nested steps before fetching the existing case', async () => {
    const result = await run([
        'testcase', 'update', '7', '--title=Example', '--steps={"1":"Example"}', '--format=json',
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(JSON.parse(result.stderr).error.code).toBe('2009');
    expect(calls).toHaveLength(0);
});

test('testcase create keeps braces and commas inside an explicit JSON steps array', async () => {
    const step = '{"a":"x,y"}';
    const result = await run([
        'testcase', 'create', '--product-id=1', '--title=Example', '--type=feature',
        `--steps=${JSON.stringify([step])}`, '--expects=成功', '--step-type=step', '--format=json',
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ steps: [step], expects: ['成功'], stepType: ['step'] });
});

test('testcase create accepts ordinary text starting with a brace', async () => {
    const result = await run([
        'testcase', 'create', '--product-id=1', '--title=Example', '--type=feature',
        '--steps={{username}} 为空时提交', '--format=json',
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ steps: ['{{username}} 为空时提交'] });
});

test('testcase create still rejects a trimmed nested steps object', async () => {
    const result = await run([
        'testcase', 'create', '--product-id=1', '--title=Example', '--type=feature',
        '--steps=  {"1":"Example"}  ', '--format=json',
    ]);
    expect(result.exitCode, result.stdout).not.toBe(0);
    expect(JSON.parse(result.stderr).error.code).toBe('2009');
    expect(calls).toHaveLength(0);
});

test('testcase create accumulates repeated step flags in order', async () => {
    const result = await run([
        'testcase', 'create', '--product-id=1', '--title=Example', '--type=feature',
        '--steps=第一步', '--steps=第二步', '--expects=期望1', '--expects=期望2', '--format=json',
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ steps: ['第一步', '第二步'], expects: ['期望1', '期望2'] });
});
