import { expect, test } from 'bun:test';
import { getAction, getModule } from '../src/modules/helper.js';
import { cliActionContract, prepareCliParams } from '../src/modules/cli-input.js';
import { normalizeActionParams } from '../src/modules/params.js';
import { runCliWithoutAuth } from './helpers.js';
import { createMcpTestClient, toolData } from './mcp-helpers.js';

const members = { account: ['dev', 'qa'], role: ['member', 'member'], group: [[2], []], repo: [[], [9]] };
const provider = { type: 'GitLab', id: 3, host: 'https://git.example.com', slug: 'team/project' };
const imported = { spaceID: 10, name: 'demo', acl: 'open', product: '12', provider };
const update = { product: [12], acl: 'open', defaultBranch: 'main' };
const hook = { name: 'Build', targetURL: 'https://example.com/build' };

test('repository actions appear at the version boundary without changing earlier commands', () => {
    const names = (module: string, version: string) => getModule(module, version)?.actions.map(a => a.name);
    for (const [old, current] of [['23.0', '23.1'], ['biz14.0', 'biz14.1'], ['max9.0', 'max9.1'], ['ipd6.0', 'ipd6.1']]) {
        expect(names('space', old)).toEqual(['list']);
        expect(names('repo', old)).toEqual(['list', 'create']);
        expect(names('ppm', old)).toBeUndefined();
        expect(names('space', current)).toContain('manageMembers');
        expect(names('repo', current)).toContain('listAll');
        expect(names('ppm', current)).toContain('review');
    }
});

test('space member replacement is explicit and limited to one space', async () => {
    const help = await runCliWithoutAuth(['space', 'manage-members', '--help']);
    expect(help.stdout).toContain('未列出的普通成员将被移除');
    expect(help.stdout).not.toContain('--ids');
    const result = await runCliWithoutAuth(['space', 'manage-members', '--ids=10,11', '--data', JSON.stringify(members), '--format=json']);
    expect(JSON.parse(result.stderr).error.code).toBe('2009');
});

test('import distinguishes a required provider from required fields inside it', () => {
    const mod = getModule('repo')!;
    const help = cliActionContract(mod, getAction(mod, 'import')!);
    expect(help.parameters.find(p => p.name === 'provider')?.required).toBe(true);
    expect(help.requestBody?.schema.properties).toMatchObject({ provider: { required: ['type', 'id', 'host', 'slug'] } });
});

const invalid: [string, string, Record<string, number>, Record<string, unknown>][] = [
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, role: ['member'] }],
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, account: ['dev', 'dev'] }],
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, account: ['dev', ' '] }],
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, role: ['manager', 'member'] }],
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, group: [[2, 2], []] }],
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, repo: [[0], []] }],
    ['space', 'manageMembers', { spaceID: 10 }, { ...members, repo: [9, 10] }],
    ['space', 'manageMembers', { spaceID: 10 }, { account: [], role: [], group: [], repo: [] }],
    ['space', 'create', {}, { name: 'Demo', code: 'demo', auth: 'other' }],
    ['repo', 'import', {}, { ...imported, provider: {} }],
    ['repo', 'import', {}, { ...imported, provider: { ...provider, id: '3' } }],
    ['repo', 'import', {}, { ...imported, provider: { ...provider, type: 'Other' } }],
    ['repo', 'import', {}, { ...imported, provider: { ...provider, typo: 'x' } }],
    ['repo', 'import', {}, { ...imported, acl: 'private', members: [] }],
    ['repo', 'update', { repoID: 9 }, { ...update, acl: 'private', members: [''] }],
    ['repo', 'create', {}, { space: 10, name: 'demo', product: [12], acl: 'private' }],
    ['repo', 'createBranch', { repoID: 9 }, { branchName: 'fix', branchFrom: 'main', linkObjectID: 7 }],
    ['repo', 'createBranch', { repoID: 9 }, { branchName: 'fix', branchFrom: 'main', linkObjectType: 'task' }],
    ['repo', 'createWebhook', { repoID: 9 }, { ...hook, triggerEvent: 2 }],
    ['repo', 'createWebhook', { repoID: 9 }, { ...hook, triggerEvent: 1, customEvent: [' '] }],
    ['repo', 'updateWebhook', { repoID: 9, webhookID: 2 }, { ...hook, triggerEvent: 1, customEvent: [] }],
    ['ppm', 'review', { ppmID: 3 }, { decision: 'pass' }],
    ['ppm', 'review', { ppmID: 3 }, { decision: 'rejected' }],
    ['ppm', 'review', { ppmID: 3 }, { decision: 'rejected', opinion: ' ' }],
];

test.each(invalid)('CLI and MCP validate %s/%s inputs before authentication: %j %j', async (name, operation, path, data) => {
    const mod = getModule(name)!;
    const action = getAction(mod, operation)!;
    const flags = Object.fromEntries(Object.entries(path).map(([key, value]) => [key, String(value)]));
    await expect(prepareCliParams(mod, action, undefined, { data: JSON.stringify(data) }, flags)).rejects.toMatchObject({ code: '2009' });
    for (const params of [{ ...path, data }, { ...path, ...data }]) {
        expect(() => normalizeActionParams(mod, action, { params })).toThrow(expect.objectContaining({ code: '2009' }));
    }
});

test('repo update only allows the original name and space as typed compatibility fields in data', () => {
    const mod = getModule('repo')!;
    const action = getAction(mod, 'update')!;
    const params = { repoID: 9, ...update };
    const help = cliActionContract(mod, action);
    expect(help.requestBody?.schema.properties).toMatchObject({ name: { type: 'string' }, space: { type: 'integer', minimum: 1 } });
    expect(help.parameters.some(p => ['name', 'space'].includes(p.name))).toBe(false);
    for (const data of [{ name: 'demo' }, { space: 10 }, { name: 'demo', space: 10 }]) {
        expect(normalizeActionParams(mod, action, { params: { ...params, data } }).data).toEqual(data);
        expect(() => normalizeActionParams(mod, action, { params: { ...params, ...data } })).toThrow();
    }
    for (const data of [{ space: '10' }, { space: 0 }, { name: ' ' }, { name: 3 }, { spaceID: 10 }, { typo: 1 }]) {
        expect(() => normalizeActionParams(mod, action, { params: { ...params, data } })).toThrow();
    }
});

test('stdio MCP uses the same action help, restrictions and request bodies as the CLI', async () => {
    const requests: unknown[] = [];
    const mcp = await createMcpTestClient(async req => {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '23.1' });
        requests.push([req.method, url.pathname, await req.json()]);
        return Response.json({ status: 'success', id: 1 });
    }, ['--modules', 'space,repo,ppm']);
    try {
        const help = async (module: string, action: string) => toolData(await mcp.client.callTool({
            name: 'zentao_action_help', arguments: { module, action },
        }));
        expect(await help('space', 'manageMembers')).toMatchObject({ batch: false, destructive: true });
        expect((await help('repo', 'import')).parameters).toContainEqual(expect.objectContaining({ name: 'provider', required: true }));
        for (const [name, args] of [
            ['space', { action: 'manageMembers', ids: [10, 11], params: members }],
            ['repo', { action: 'import', params: { ...imported, provider: {} } }],
            ['ppm', { action: 'review', id: 3, params: { decision: 'rejected' } }],
        ] as const) {
            const result = await mcp.client.callTool({ name: 'zentao_' + name, arguments: args });
            expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: 'E2009' } } });
        }
        expect(requests).toEqual([]);
        for (const [name, args] of [
            ['space', { action: 'manageMembers', id: 10, params: members }],
            ['repo', { action: 'update', id: 9, params: { ...update, data: { space: 10, name: 'demo' } } }],
            ['repo', { action: 'import', params: { data: imported } }],
            ['ppm', { action: 'review', id: 3, params: { decision: 'rejected', data: { opinion: 'Add tests' } } }],
        ] as const) {
            const result = await mcp.client.callTool({ name: 'zentao_' + name, arguments: args });
            expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
        }
        expect(requests).toEqual([
            ['PUT', '/api.php/v2/spaces/10/members', members],
            ['PUT', '/api.php/v2/repos/9', { ...update, space: 10, name: 'demo' }],
            ['POST', '/api.php/v2/repos/import', imported],
            ['POST', '/api.php/v2/ppms/3/review', { decision: 'rejected', opinion: 'Add tests' }],
        ]);
    } finally { await mcp.close(); }
});
