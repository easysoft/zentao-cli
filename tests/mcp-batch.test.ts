import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMcpTestClient, toolData } from './mcp-helpers.js';

test('MCP batches preserve input order, deduplicate targets and distinguish partial and complete failure', async () => {
    const calls: number[] = [];
    const mcp = await createMcpTestClient(req => {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        const id = Number(url.pathname.split('/').at(-1));
        calls.push(id);
        if (id === 2 || id === 4) return Response.json({ message: 'private-response' }, { status: 403 });
        return Response.json({ bug: { id, title: `Bug ${id}` } });
    }, ['--modules', 'bug', '--read-only', '--split-tools']);
    try {
        const name = 'zentao_bug_read';
        const { tools } = await mcp.client.listTools();
        const tool = tools.find(tool => tool.name === name)!;
        expect(tool.inputSchema.properties?.ids).toMatchObject({ type: 'array', minItems: 1, items: { type: 'integer' } });
        expect(tool.inputSchema.properties?.batchFailFast).toMatchObject({ type: 'boolean' });
        expect(tool.outputSchema?.properties?.status).toMatchObject({ enum: ['success', 'partial', 'fail'] });
        expect(tools.some(tool => tool.name === 'zentao_bug_write')).toBe(false);
        const call = (ids: number[], batchFailFast?: boolean) => mcp.client.callTool({
            name, arguments: { action: 'get', ids, batchFailFast, pick: 'title' },
        });
        const result = await call([3, 2, 3, 1]);
        expect(result.isError).not.toBe(true);
        expect(calls.splice(0)).toEqual([3, 2, 1]);
        expect(result.structuredContent).toMatchObject({
            status: 'partial', meta: { success: 2, failed: 1, skipped: 0 },
            data: [
                { objectID: 3, ok: true, data: { title: 'Bug 3' }, meta: { resultObjectType: 'bug' } },
                { objectID: 2, ok: false, error: { code: 'E2006', module: 'bug', action: 'get' } },
                { objectID: 1, ok: true, data: { title: 'Bug 1' } },
            ],
        });
        expect(result.structuredContent).not.toHaveProperty('data.0.data.id');
        expect(toolData(result)).toEqual(result.structuredContent);
        expect(JSON.stringify(result)).not.toContain('private-response');

        const stopped = await call([1, 2, 3, 3], true);
        expect(stopped.isError).not.toBe(true);
        expect(stopped.structuredContent).toMatchObject({
            status: 'partial', meta: { success: 1, failed: 1, skipped: 1 },
            data: [{ objectID: 1, ok: true }, { objectID: 2, ok: false }, { objectID: 3, ok: false, skipped: true }],
        });
        expect(calls.splice(0)).toEqual([1, 2]);

        const failed = await call([2, 4], false);
        expect(failed).toMatchObject({ isError: true, structuredContent: {
            status: 'fail', meta: { success: 0, failed: 2, skipped: 0 },
            data: [{ objectID: 2, error: { code: 'E2006' } }, { objectID: 4, error: { code: 'E2006' } }],
        } });
        expect(toolData(failed)).toEqual(failed.structuredContent);
        expect(calls).toEqual([2, 4]);
    } finally { await mcp.close(); }
});

test('MCP rejects conflicting targets, invalid IDs and shared upload batches before authentication', async () => {
    const calls: string[] = [];
    const mcp = await createMcpTestClient(req => {
        calls.push(req.url);
        return Response.json({ version: '23.0' });
    }, ['--modules', 'bug,product,file']);
    try {
        const ids = [1, 2];
        for (const [name, args] of [
            ['bug', { action: 'get', ids, id: 1 }],
            ['bug', { action: 'get', ids, params: { id: 2 } }],
            ['bug', { action: 'update', ids, params: { bugID: 99, title: 'Invalid' } }],
            ['product', { action: 'delete', ids, product: 1 }],
            ['product', { action: 'update', ids, params: { uid: 'batch' } }],
            ['product', { action: 'update', ids, params: { data: { uid: 'batch' } } }],
            ['file', { action: 'read', ids, url: '/file-read-1.png' }],
            ['bug', { action: 'list', ids }],
            ['product', { action: 'create', ids, params: { name: 'Sample' } }],
            ['bug', { action: 'get', id: 1, batchFailFast: true }],
            ['bug', { action: 'get', ids, all: true }],
        ] as const) {
            const result = await mcp.client.callTool({ name: `zentao_${name}`, arguments: args });
            expect(result, JSON.stringify(args)).toMatchObject({ isError: true, structuredContent: { error: { code: 'E2009' } } });
        }
        for (const invalid of [[], [1, 0], [1, -2], [1, 2.5], [1, '2'], [Number.MAX_SAFE_INTEGER + 1], '1,2']) {
            const result = await mcp.client.callTool({ name: 'zentao_bug', arguments: { action: 'delete', ids: invalid } });
            expect(result.isError, JSON.stringify(invalid)).toBe(true);
        }
        expect(calls).toEqual([]);
    } finally { await mcp.close(); }
});

test('MCP reports a mismatched autofill ID as not-sent and continues with the correct target', async () => {
    const calls: string[] = [];
    const mcp = await createMcpTestClient(req => {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        calls.push(req.method + ' ' + url.pathname.replace('/api.php/v2', ''));
        if (req.method === 'GET') return Response.json({ bug: { id: '7', title: 'Original' } });
        return Response.json({ status: 'success' });
    }, ['--modules', 'bug']);
    try {
        const result = await mcp.client.callTool({ name: 'zentao_bug',
            arguments: { action: 'update', ids: [8, 7], params: { title: 'Updated' } } });
        expect(result.structuredContent).toMatchObject({ status: 'partial', data: [
            { objectID: 8, ok: false, error: { code: 'E2008', writeOutcome: 'not-sent' } },
            { objectID: 7, ok: true },
        ] });
        expect(toolData(result)).toEqual(result.structuredContent);
        expect(calls).toEqual(['GET /bugs/8', 'GET /bugs/7', 'PUT /bugs/7']);
    } finally { await mcp.close(); }
});

test('MCP batch updates keep warnings and unconfirmed writes with the corresponding upload IDs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zentao-mcp-batch-'));
    const uids: string[] = [];
    let fileID = 70;
    const mcp = await createMcpTestClient(async req => {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        if (url.pathname.endsWith('/files')) return Response.json({ id: ++fileID, url: '/image.png' });
        if (req.method === 'GET') return Response.json({ product: { name: 'Sample' } });
        const body = await req.json();
        uids.push(body.uid);
        return Response.json(url.pathname.endsWith('/2') ? { diagnostic: 'private-receipt' } : { status: 'success' });
    }, ['--modules', 'product']);
    try {
        writeFileSync(join(dir, 'image.png'), 'image fixture');
        const desc = ['image.png', 'missing.png'].map(name => `<img src="${pathToFileURL(join(dir, name)).href}">`).join('');
        const result = await mcp.client.callTool({ name: 'zentao_product',
            arguments: { action: 'update', ids: [1, 2], params: { data: { desc } } } });
        expect(uids).toEqual([expect.any(String), expect.any(String)]);
        expect(uids[0]).not.toBe(uids[1]);
        expect(result.structuredContent).toMatchObject({
            status: 'partial',
            data: [
                { objectID: 1, ok: true, meta: { fileWarnings: [{ objectID: 1, uid: uids[0], field: 'desc' }] } },
                { objectID: 2, ok: false, error: { code: 'E2016', writeOutcome: 'unknown', details: {
                    uid: uids[1], fileIDs: [72], fileWarnings: [{ objectID: 2, uid: uids[1] }],
                } } },
            ],
        });
        expect(toolData(result)).toEqual(result.structuredContent);
        expect(JSON.stringify(result)).not.toContain('private-receipt');
    } finally {
        await mcp.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('MCP batch file reads preserve the single-file Base64 representation', async () => {
    const mcp = await createMcpTestClient(req => {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        return new Response(new Uint8Array([Number(url.pathname.split('/').at(-2))]));
    }, ['--modules', 'file', '--read-only']);
    try {
        const result = await mcp.client.callTool({ name: 'zentao_file', arguments: { action: 'read', ids: [1, 2] } });
        expect(result.structuredContent).toMatchObject({ status: 'success', data: [
            { objectID: 1, data: { encoding: 'base64', content: 'AQ==' } },
            { objectID: 2, data: { encoding: 'base64', content: 'Ag==' } },
        ] });
    } finally { await mcp.close(); }
});

test('MCP batches auto-fill each update separately and deduplicate deletes and workflow actions', async () => {
    const calls: string[] = [];
    const bodies: unknown[] = [];
    const mcp = await createMcpTestClient(async req => {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0' });
        const path = url.pathname.replace('/api.php/v2', '');
        calls.push(`${req.method} ${path}`);
        if (req.method === 'GET') return Response.json({ product: { name: 'Product ' + path.split('/').at(-1) } });
        if (req.method !== 'DELETE') bodies.push(await req.json());
        return Response.json({ status: 'success' });
    }, ['--modules', 'product,bug', '--split-tools']);
    try {
        const update = await mcp.client.callTool({ name: 'zentao_product_write',
            arguments: { action: 'update', ids: [3, 1], params: { data: { desc: 'Shared' } } } });
        expect(update.structuredContent).toMatchObject({ status: 'success', meta: { success: 2, failed: 0, skipped: 0 } });
        expect(calls.splice(0)).toEqual(['GET /products/3', 'PUT /products/3', 'GET /products/1', 'PUT /products/1']);
        expect(bodies.splice(0)).toMatchObject([{ name: 'Product 3', desc: 'Shared' }, { name: 'Product 1', desc: 'Shared' }]);

        const deleted = await mcp.client.callTool({ name: 'zentao_bug_write', arguments: { action: 'delete', ids: [7, 7] } });
        expect(deleted.structuredContent).toMatchObject({ status: 'success', data: [{ objectID: 7, ok: true, data: null }] });
        expect(calls.splice(0)).toEqual(['DELETE /bugs/7']);

        const resolved = await mcp.client.callTool({ name: 'zentao_bug_write',
            arguments: { action: 'resolve', ids: [2, 3, 2], params: { resolution: 'fixed' } } });
        expect(resolved.structuredContent).toMatchObject({ status: 'success', data: [{ objectID: 2 }, { objectID: 3 }] });
        expect(calls).toEqual(['PUT /bugs/2/resolve', 'PUT /bugs/3/resolve']);
        expect(bodies).toMatchObject([{ resolution: 'fixed' }, { resolution: 'fixed' }]);
    } finally { await mcp.close(); }
});
