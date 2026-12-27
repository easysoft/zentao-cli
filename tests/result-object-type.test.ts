import { expect, test } from 'bun:test';
import { actionContract } from '../src/modules/contract.js';
import { cliActionContract } from '../src/modules/cli-input.js';
import { getAction, getModule } from '../src/modules/helper.js';
import { executeModuleCommand } from '../src/modules/executor.js';
import type { ZentaoClient } from '../src/api/index.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';

test('discovery preserves static, dynamic and mixed result declarations', () => {
    const relation = getModule('relation')!;
    expect(actionContract(relation, getAction(relation, 'candidates')!).resultObjectType).toEqual({
        param: 'relatedObjectType', map: { projectdeliverable: 'deliverable' },
    });
    expect(actionContract(relation, getAction(relation, 'list')!).resultObjectType).toBeNull();
    const my = getModule('my')!;
    const bugs = actionContract(my, getAction(my, 'bugs')!);
    expect(bugs.resultObjectType).toBe('bug');
    expect(bugs.defaultFields).toContain('severity');
    expect(cliActionContract(my, getAction(my, 'tasks')!).defaultFields).toEqual(['id', 'name', 'pri', 'status']);
    const task = getModule('task')!;
    const detail = cliActionContract(task, getAction(task, 'get')!).defaultFields;
    expect(detail).toContain('assignedTo');
    expect(detail).not.toContain('keywords');
});

test('paginated lists keep only a common result type and leave non-record rows intact', async () => {
    const first = { id: 1, name: 'First' };
    const cases = [
        { type: 'product', data: [first, { id: 2 }] },
        { type: undefined, data: [first, null] },
        { type: undefined, data: [first, 2, 'three', null] },
    ];
    for (const { type, data } of cases) {
        let count = 0;
        const client = { getZentaoConfig: async () => ({ version: '23.0' }), request: async () => {
            const products = [data[count++]];
            return { products, pager: { pageID: count, recPerPage: 1, recTotal: data.length } };
        } } as unknown as ZentaoClient;
        const result = await executeModuleCommand(client, getModule('product')!, 'list', {}, { all: true, recPerPage: '1', format: 'table', view: 'basic' }, DEFAULT_CONFIG);
        expect(count).toBe(data.length);
        expect(result.data).toEqual(data);
        expect(result.resultObjectType).toBe(type);
        if (!type) expect(result.fields).toBeUndefined();
    }
});

test('types without SDK properties retain their data and existing table columns', async () => {
    const report = { id: 1, title: 'Weekly', content: 'Details' };
    const members = [{ id: 2, name: 'User', role: 'qa' }];
    const client = {
        getZentaoConfig: async () => ({ version: '23.0' }),
        request: async (path: string) => path === '/projects/team' ? { members } : { report },
    } as unknown as ZentaoClient;
    const detail = await executeModuleCommand(client, getModule('weekly')!, 'get', { id: 1 }, { view: 'standard' }, DEFAULT_CONFIG);
    expect(detail.data).toEqual(report);
    const list = await executeModuleCommand(client, getModule('project')!, 'team', { projectID: 1 }, { view: 'basic', maxItems: '1' }, DEFAULT_CONFIG);
    expect(list.data).toEqual(members);
    expect(list.fields).toEqual(['id', 'name']);
    expect(list.meta).toMatchObject({ returned: 1, truncated: false });
});

test('CLI views use resolved types across formats without extra requests', async () => {
    const basic = { id: 17, title: 'Issue', severity: 2, pri: 1 };
    const bug = { ...basic, assignedTo: 'tester', customField: 'custom value' };
    const user = { id: 4, account: 'tester', realname: 'Test User', dept: 2, role: 'qa', customField: 'custom value' };
    const calls: string[] = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        const path = url.pathname.replace('/api.php/v2', '');
        expect(url.searchParams.has('view')).toBe(false);
        calls.push(path);
        if (path === '/my/bugs') return Response.json({ bugs: [bug] });
        if (path === '/users') return Response.json({ users: [user] });
        if (path.endsWith('/candidates/user')) return Response.json({ objects: [user] });
        if (path.endsWith('/candidates/projectdeliverable')) return Response.json({ objects: [] });
        if (path.startsWith('/relations/')) return Response.json({ relations: [{ id: 2, sourceKind: 'bug', targetKind: 'story' }] });
        return new Response('aGk=');
    } });
    const run = async (args: string[], format: string) => {
        const child = Bun.spawn([process.execPath, '--no-env-file', 'src/index.ts', ...args, `--format=${format}`], {
            env: { ...process.env, ZENTAO_URL: server.url.href, ZENTAO_TOKEN: 'fixture', ZENTAO_ACCOUNT: 'tester', ZENTAO_PASSWORD: '' },
            stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
        });
        const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
        expect(code, stderr).toBe(0);
        expect(calls.splice(0)).toHaveLength(1);
        return stdout;
    };
    try {
        const bugs = ['my', 'bugs'];
        const compact = await run(bugs, 'table');
        expect(compact).toContain('severity');
        expect(compact).toContain('pri');
        expect(compact).not.toContain('assignedTo');
        expect(compact).not.toContain('customField');
        expect(await run([...bugs, '--fields=customField'], 'table')).toContain('custom value');
        expect(await run(bugs, 'markdown')).toStartWith('| id | title | severity | pri |');
        const json = JSON.parse(await run(bugs, 'json'));
        expect(json.data).toEqual([basic]);
        expect(json.meta.resultObjectType).toBe('bug');
        expect(await run([...bugs, '--view=full'], 'table')).toContain('custom value');
        expect(await run(['--view', 'standard', ...bugs], 'markdown')).toStartWith('| id | title | severity | pri | assignedTo |');
        expect(JSON.parse(await run([...bugs, '--view=basic'], 'raw'))).toEqual({ bugs: [bug] });
        const candidates = ['relation', 'candidates', '--object-type=task', '--object-id=1'];
        const people = await run([...candidates, '--related-object-type=user'], 'table');
        expect(people).toContain('account');
        expect(people).toContain('realname');
        expect(people).not.toContain('dept');
        expect(people).not.toContain('customField');
        const empty = JSON.parse(await run([...candidates, '--related-object-type=projectdeliverable'], 'json'));
        expect(empty).toMatchObject({ data: [], meta: { resultObjectType: 'deliverable' } });
        const mixed = ['relation', 'list', '--object-type=task', '--object-id=1'];
        expect(await run(mixed, 'table')).toContain('sourceKind');
        expect(JSON.parse(await run(mixed, 'json')).meta).not.toHaveProperty('resultObjectType');
        expect(JSON.parse(await run(['file', 'read', '7', '--stream=1'], 'json'))).toEqual({ ok: true, data: 'aGk=', meta: {} });
    } finally { server.stop(true); }
}, { timeout: 15_000 });
