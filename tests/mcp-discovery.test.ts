import { expect, test } from 'bun:test';
import { getAllModules } from '../src/modules/helper.js';
import { normalizeActionParams } from '../src/modules/params.js';
import { supportsBatch } from '../src/modules/targets.js';
import { createMcpTestClient, toolData } from './mcp-helpers.js';

test('action help examples and processing schemas match every action contract without authentication', async () => {
    let requests = 0;
    const mcp = await createMcpTestClient(() => { requests++; return Response.json({}); }, ['--split-tools'], 'mcp serve', { ZENTAO_URL: '' });
    try {
        const { tools } = await mcp.client.listTools();
        const modules = getAllModules();
        expect(tools.find(tool => tool.name === 'zentao_product_write')?.outputSchema?.properties).toHaveProperty('fileWarnings');
        expect(JSON.stringify(tools.find(tool => tool.name === 'zentao_file_write')?.outputSchema)).not.toContain('fileWarnings');
        for (const mod of modules) for (const action of mod.actions) {
            const result = await mcp.client.callTool({ name: 'zentao_action_help', arguments: { module: mod.name, action: action.name } });
            expect(result.isError).not.toBe(true);
            const help = toolData(result);
            expect(help.available).toBe(true);
            expect(help.minVersion).toEqual(action.minVersion);
            expect(help.resultObjectType).toEqual(action.resultObjectType);
            expect(help.batch).toBe(supportsBatch(action));
            expect(tools.some(tool => tool.name === help.example.name)).toBe(true);
            expect(help.example.arguments.action).toBe(action.name);
            expect(() => normalizeActionParams(mod, action, help.example.arguments)).not.toThrow();
            if (mod.name === 'caselib' && ['batchCreateCase', 'import'].includes(action.name)) {
                expect(help.example.arguments.params.cases).toMatchObject([{ title: expect.any(String), type: 'feature' }]);
            }
            if (mod.name === 'effort' && action.name === 'batchCreate') {
                expect(help.example.arguments.params.efforts).toMatchObject([{
                    date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), work: expect.any(String),
                    consumed: expect.any(Number), left: expect.any(Number),
                }]);
            }
        }
        expect(requests).toBe(0);
        for (const tool of tools.filter(tool => /_(read|write)$/.test(tool.name))) {
            const mod = modules.find(mod => tool.name.replace(/_(read|write)$/, '') === `zentao_${mod.name}`)!;
            const names = (tool.inputSchema.properties!.action as { enum: string[] }).enum;
            const actions = mod.actions.filter(action => names.includes(action.name));
            const hasBatch = actions.some(supportsBatch);
            expect(Object.hasOwn(tool.inputSchema.properties!, 'ids')).toBe(hasBatch);
            expect(Object.hasOwn(tool.inputSchema.properties!, 'batchFailFast')).toBe(hasBatch);
            expect(Object.hasOwn(tool.outputSchema?.properties ?? {}, 'status')).toBe(hasBatch);
            // POST actions can return lists while remaining in the write tool group.
            const hasList = actions.some(action => action.type === 'list');
            expect(Object.hasOwn(tool.inputSchema.properties!, 'filter')).toBe(hasList);
            expect(Object.hasOwn(tool.inputSchema.properties!, 'pick')).toBe(hasList || actions.some(action => action.type === 'get'));
            expect(Object.hasOwn(tool.outputSchema?.properties ?? {}, 'pager')).toBe(hasList);
        }
    } finally {
        await mcp.close();
    }
}, { timeout: 15_000 });

test('testcase action help keeps string-array step examples in the request body schema', async () => {
    let requests = 0;
    const mcp = await createMcpTestClient(() => { requests++; return Response.json({}); }, [], 'mcp serve', { ZENTAO_URL: '' });
    try {
        for (const action of ['create', 'update']) {
            const result = await mcp.client.callTool({ name: 'zentao_action_help', arguments: { module: 'testcase', action } });
            expect(result.isError).not.toBe(true);
            const help = toolData(result);
            expect(help.requestBody.schema.properties).toMatchObject({
                steps: { type: 'array', description: '用例步骤（字符串数组），例如 ["步骤1", "步骤1.1"]' },
                expects: { type: 'array', description: '用例步骤期望（字符串数组），例如 ["期望1", "期望1.1"]' },
                stepType: { type: 'array', description: '用例步骤类型（字符串数组，元素为 step 或 group），例如 ["group", "step"]' },
            });
            expect(JSON.stringify(help.requestBody.schema.properties)).not.toContain('嵌套');
        }
        expect(requests).toBe(0);
    } finally {
        await mcp.close();
    }
}, { timeout: 10_000 });

test('help marks unavailable actions and rejects irrelevant data processing options', async () => {
    let requests = 0;
    const mcp = await createMcpTestClient(() => { requests++; return Response.json({ version: '22.0' }); }, ['--read-only', '--modules', 'product']);
    try {
        const { tools } = await mcp.client.listTools();
        for (const tool of tools) expect(JSON.stringify(tool.outputSchema)).not.toContain('fileWarnings');
        for (const [module, action, available] of [['product', 'get', true], ['product', 'create', false], ['task', 'list', false]] as const) {
            const result = await mcp.client.callTool({ name: 'zentao_action_help', arguments: { module, action } });
            expect(toolData(result).available).toBe(available);
        }
        const result = await mcp.client.callTool({ name: 'zentao_product', arguments: { action: 'get', id: 1, filter: ['id=1'] } });
        expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: 'E2009' } } });
        expect(requests).toBe(1);
    } finally {
        await mcp.close();
    }
}, { timeout: 10_000 });
