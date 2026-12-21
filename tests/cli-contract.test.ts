import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
        env: { ...process.env, ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_TOKEN: '', ZENTAO_PASSWORD: '', ...env },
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
    expect(await names('help')).not.toContain('repo');
    expect(await names('help', 'story')).not.toContain('get-grades');
    expect((await run(['story', '--help'])).stdout).not.toContain('get-grades');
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
test('CLI refreshes old profile versions and can still use the saved version offline', async () => {
    const url = server.url.origin;
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ currentProfile: `test@${url}`, profiles: [{
        server: url, account: 'test', token: 'test-token', loginTime: '2000-01-01T00:00:00Z', serverConfig: { version: '22.0' },
    }] }));
    const connected = await run(['story', '--help']);
    expect(connected.stdout).toContain('get-grades');
    expect(calls).toEqual([{ path: '/', query: { mode: 'getconfig' } }]);
    server.stop(true);
    const offline = await run(['story', '--help']);
    expect(offline.exitCode, offline.stderr).toBe(0);
    expect(offline.stdout).toContain('创建');
    expect(offline.stdout).not.toContain('get-grades');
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
    }
});
test('typed flags preserve string values and accept space/equal syntax', async () => {
    const result = await run(['product', 'create', '--name', '007', '--desc=true', '--format=json']);
    expect(result.exitCode, result.stderr).toBe(0);
    expect(calls.at(-1)?.body).toMatchObject({ name: '007', desc: 'true' });
});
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
test('only the parsed color option enables ANSI for a Markdown detail', async () => {
    const args = ['product', 'get', '1', '--format=markdown'];
    const plain = await run(['--assistant', '--color=always', ...args]);
    expect(plain.exitCode, plain.stderr).toBe(0);
    expect(plain.stdout).toBe('* id: 1\n* name: Original\n');
    const colored = await run(['--color=always', '--assistant', '--color=never', ...args]);
    expect(colored.exitCode, colored.stderr).toBe(0);
    expect(colored.stdout).toBe(Bun.markdown.ansi(plain.stdout.trimEnd()) + '\n');
});
for (const args of [
    ['product', 'list', '--paeg=2'], ['product', 'create', '--name=x', '--name=y'],
    ['db', 'query', '--sql=select 1', '--count', '--no-count'],
    ['db', 'query', '--data={"sql":"select 1","page":-1}'],
    ['db', 'query', '--all', '--data={"sql":"select 1","page":2}'],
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
