import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMcpTestClient, toolData } from './mcp-helpers.js';

test('MCP all processes the entire list once and rejects incomplete or failed pages', async () => {
    const pages: number[] = [];
    let lastPage: 'complete' | 'empty' | 'denied' = 'complete';
    const mcp = await createMcpTestClient(req => {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        const pageID = Number(url.searchParams.get('pageID'));
        pages.push(pageID);
        if (pageID === 2 && lastPage === 'denied') return Response.json({ error: 'Forbidden' }, { status: 403 });
        const products = pageID === 1 ? [{ id: 1, status: 'active' }, { id: 2, status: 'closed' }]
            : lastPage === 'empty' ? [] : [{ id: 3, status: 'active' }];
        return Response.json({ products, pager: { pageID, recPerPage: Number(url.searchParams.get('recPerPage')), recTotal: 3 } });
    }, ['--modules', 'product,db', '--split-tools']);
    try {
        const { tools } = await mcp.client.listTools();
        const schema = (name: string) => tools.find(tool => tool.name === name)?.inputSchema.properties;
        expect(schema('zentao_product_read')?.all).toMatchObject({ type: 'boolean' });
        expect(schema('zentao_product_read')).not.toHaveProperty('view');
        expect(schema('zentao_product_write')).not.toHaveProperty('all');
        expect(schema('zentao_db_read')).not.toHaveProperty('all');
        expect(schema('zentao_db_write')?.all).toMatchObject({ type: 'boolean' });
        const call = () => mcp.client.callTool({ name: 'zentao_product_read', arguments: {
            action: 'list', all: true, recPerPage: 2, filter: ['status=active'], sort: 'id:desc', pick: 'id',
        } });
        const result = await call();
        expect(result.isError).not.toBe(true);
        expect(pages.splice(0)).toEqual([1, 2]);
        expect(result.structuredContent).toEqual({
            data: [{ id: 3 }, { id: 1 }], resultObjectType: 'product', pager: { pageID: 2, recPerPage: 2, recTotal: 3 },
            meta: { processingScope: 'all', returnedCount: 2, totalScope: 'serverBeforeLocalProcessing' },
        });
        expect(toolData(result)).toEqual(result.structuredContent);
        for (const [scenario, code] of [['empty', 'E2008'], ['denied', 'E2006']] as const) {
            lastPage = scenario;
            expect(await call()).toMatchObject({ isError: true, structuredContent: { data: null, error: { code } } });
            expect(pages.splice(0)).toEqual([1, 2]);
        }
    } finally { await mcp.close(); }
});

test('MCP all rejects explicit pages and unpaged actions before authentication', async () => {
    const calls: string[] = [];
    const mcp = await createMcpTestClient(req => {
        calls.push(req.url);
        return Response.json({ version: '23.0' });
    }, ['--modules', 'product,db,knowledge']);
    try {
        for (const [name, args] of [
            ['zentao_product', { action: 'list', page: 1 }],
            ['zentao_product', { action: 'list', params: { pageID: 2 } }],
            ['zentao_product', { action: 'get', id: 7 }],
            ['zentao_product', { action: 'repos', id: 7 }],
            ['zentao_db', { action: 'query', params: { data: { sql: 'select 1', page: 1 } } }],
            ['zentao_knowledge', { action: 'search', params: { data: { keywords: ['test'], libIDs: [1], pageID: 2 } } }],
        ] as const) {
            const result = await mcp.client.callTool({ name, arguments: { ...args, all: true } });
            expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: 'E2009' } } });
        }
        expect(calls).toEqual([]);
    } finally { await mcp.close(); }
});

test('MCP all advances the page in POST request bodies without changing the native limit', async () => {
    const bodies: unknown[] = [];
    const mcp = await createMcpTestClient(async req => {
        if (new URL(req.url).searchParams.has('mode')) return Response.json({ version: '23.0' });
        const body = await req.json() as { page: number; limit: number };
        bodies.push(body);
        return Response.json({ rows: [{ id: body.page }], page: body.page, limit: body.limit, total: 2 });
    }, ['--modules', 'db']);
    try {
        const data = { sql: 'select 1', limit: 1 };
        const result = await mcp.client.callTool({ name: 'zentao_db', arguments: { action: 'query', all: true, params: { data } } });
        expect(result.structuredContent).toMatchObject({ data: [{ id: 1 }, { id: 2 }], meta: { processingScope: 'all' } });
        expect(bodies).toEqual([{ ...data, page: 1 }, { ...data, page: 2 }]);
    } finally { await mcp.close(); }
});

test('MCP returns stable structured data, contextual errors and explicit page processing metadata', async () => {
    let fail = false;
    const product = { id: 1, name: 'Product', status: 'closed', customField: 'kept' };
    const mcp = await createMcpTestClient(req => {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '22.5' });
        if (fail) return Response.json({ error: 'Unauthorized' }, { status: 401 });
        if (url.pathname.endsWith('/products')) return Response.json({ products: [product], pager: { pageID: 2, recPerPage: 1, recTotal: 10 } });
        return Response.json({ product });
    });
    try {
        const { tools } = await mcp.client.listTools();
        expect(tools.every(tool => tool.outputSchema?.type === 'object')).toBe(true);
        const single = await mcp.client.callTool({ name: 'zentao_product', arguments: { action: 'get', id: 1 } });
        expect(single.isError).not.toBe(true);
        expect(single.structuredContent).toEqual({ data: product, resultObjectType: 'product' });
        expect(toolData(single)).toEqual(product);
        const unfiltered = await mcp.client.callTool({ name: 'zentao_product', arguments: { action: 'list' } });
        expect(unfiltered.structuredContent).toMatchObject({ data: [product] });
        const list = await mcp.client.callTool({ name: 'zentao_product', arguments: { action: 'list', page: 2, recPerPage: 1, filter: ['status=active'] } });
        expect(list.isError).not.toBe(true);
        expect(list.structuredContent).toEqual({
            data: [], resultObjectType: 'product', pager: { pageID: 2, recPerPage: 1, recTotal: 10 },
            meta: { processingScope: 'page', returnedCount: 0, totalScope: 'serverBeforeLocalProcessing' },
        });
        expect(toolData(list)).toEqual(list.structuredContent);
        fail = true;
        const failed = await mcp.client.callTool({ name: 'zentao_product', arguments: { action: 'get', id: 1 } });
        expect(failed.isError).toBe(true);
        expect(failed.structuredContent).toMatchObject({ error: {
            code: 'E1004', module: 'product', action: 'get', message: expect.any(String),
        } });
        expect(failed.structuredContent).not.toHaveProperty('resultObjectType');
        expect(failed.structuredContent).not.toHaveProperty('error.writeOutcome');
        const invalid = await mcp.client.callTool({ name: 'zentao_product', arguments: { action: 'list', params: { browseType: 'invalid' } } });
        expect(invalid.structuredContent).toMatchObject({ error: { code: 'E2009', module: 'product', action: 'list' } });
        expect(invalid.structuredContent).not.toHaveProperty('error.writeOutcome');
    } finally {
        await mcp.close();
    }
}, { timeout: 10_000 });

test('MCP preserves SDK write outcomes for partial links, rejected writes and unsent requests', async () => {
    const writes: string[] = [];
    const mcp = await createMcpTestClient(req => {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '22.7' });
        writes.push(url.pathname);
        if (url.pathname.endsWith('/linkCase')) {
            return Response.json({ status: 'success', message: { case: ['Case already linked'] }, diagnostic: 'private-receipt' });
        }
        return Response.json({ message: 'Assignment rejected' }, { status: 422 });
    }, ['--modules', 'testtask']);
    try {
        const name = 'zentao_testtask';
        const cases = [
            { action: 'linkCase', params: { case: [42, 53], version: [2, 1] }, code: 'E2008', writeOutcome: 'unknown' },
            { action: 'batchAssign', params: { caseIdList: [42], assignedTo: 'qa' }, code: 'E2008', writeOutcome: 'rejected' },
            { action: 'linkCase', params: { case: [42, 53], version: [2] }, code: 'E2004', writeOutcome: 'not-sent' },
        ];
        const results = await Promise.all(cases.map(({ action, params }) => mcp.client.callTool({ name, arguments: { action, id: 17, params } })));
        for (const [index, result] of results.entries()) {
            const { action, code, writeOutcome } = cases[index];
            expect(result).toMatchObject({
                isError: true, structuredContent: { data: null, error: { module: 'testtask', action, code, writeOutcome } },
            });
            expect(result.content).toEqual([expect.objectContaining({ text: expect.stringContaining(JSON.stringify({ writeOutcome })) })]);
            expect(JSON.stringify(result)).not.toContain('private-receipt');
        }
        expect(writes.sort()).toEqual(['/api.php/v2/testtasks/17/batchAssign', '/api.php/v2/testtasks/17/linkCase']);
        const { tools } = await mcp.client.listTools();
        expect(tools.find(tool => tool.name === name)?.outputSchema)
            .toHaveProperty('properties.error.properties.writeOutcome.enum', ['not-sent', 'rejected', 'unknown', 'confirmed']);
    } finally {
        await mcp.close();
    }
});

test('MCP reports partial image uploads and preserves reconciliation details for unconfirmed saves', async () => {
    let confirmSave = true;
    const savedUids: string[] = [];
    const calls: string[] = [];
    const mcp = await createMcpTestClient(async req => {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '23.0' });
        calls.push(`${req.method} ${url.pathname}`);
        if (url.pathname.endsWith('/files')) {
            return confirmSave
                ? Response.json({ status: 'fail', message: 'upload interrupted' }, { status: 503 })
                : Response.json({ id: 42, url: '/uploads/image.png' });
        }
        const body = await req.json();
        savedUids.push(body.uid);
        return Response.json(confirmSave ? { status: 'success', id: 7 } : { diagnostic: 'private-upstream-detail' });
    }, ['--modules', 'product']);
    const directory = mkdtempSync(join(tmpdir(), 'zentao-mcp-file-results-'));
    try {
        const image = join(directory, 'image.png');
        writeFileSync(image, Buffer.from([137, 80, 78, 71]));
        const call = () => mcp.client.callTool({
            name: 'zentao_product',
            arguments: { action: 'create', params: { name: '测试产品', desc: `<img src="${pathToFileURL(image).href}">` } },
        });
        const partial = await call();
        expect(partial.isError).not.toBe(true);
        expect(savedUids[0]).toEqual(expect.any(String));
        expect(partial.structuredContent).toMatchObject({
            fileWarnings: [{ stage: 'upload', field: 'desc', uid: savedUids[0] }],
        });
        expect(toolData(partial)).toEqual(partial.structuredContent);

        confirmSave = false;
        const uncertain = await call();
        expect(savedUids[1]).toEqual(expect.any(String));
        expect(uncertain).toMatchObject({
            isError: true, structuredContent: { data: null, error: { writeOutcome: 'unknown', details: { uid: savedUids[1], fileIDs: [42] } } },
        });
        expect(JSON.stringify(uncertain.content)).toContain(savedUids[1]!);
        expect(JSON.stringify(uncertain.content)).toContain('42');
        expect(JSON.stringify(uncertain)).not.toContain('private-upstream-detail');
        expect(calls).toEqual(['POST /api.php/v2/files', 'POST /api.php/v2/products', 'POST /api.php/v2/files', 'POST /api.php/v2/products']);
    } finally {
        await mcp.close();
        rmSync(directory, { recursive: true, force: true });
    }
}, { timeout: 10_000 });
