import { expect, test } from 'bun:test';
import { executeModuleCommand } from '../src/modules/executor.js';
import { getModule } from '../src/modules/helper.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import type { ZentaoClient } from '../src/api/index.js';

function productPage(pageID: number, recPerPage: number, recTotal: unknown, ...ids: number[]) {
    return { products: ids.map(id => ({ id })), pager: { pageID, recPerPage, recTotal } };
}

const first = productPage(1, 2, 4, 1, 2);
test.each([
    { reason: 'a short last page', pages: [first, productPage(2, 2, 4, 3)] },
    { reason: 'an empty last page', pages: [first, productPage(2, 2, 4)] },
    { reason: 'a missing list', pages: [{ products: null, pager: { pageID: 1, recPerPage: 2, recTotal: 0 } }] },
    { reason: 'a short intermediate page', pages: [productPage(1, 2, 4, 1)] },
    { reason: 'more records than reported', pages: [productPage(1, 2, 1, 1, 2)] },
    { reason: 'a changed total', pages: [first, productPage(2, 2, 3, 3)] },
    { reason: 'a changed page size', pages: [first, productPage(2, 3, 4, 3, 4)] },
    { reason: 'a repeated page number', pages: [first, productPage(1, 2, 4, 3, 4)] },
    { reason: 'a repeated page of records', pages: [first, productPage(2, 2, 4, 1, 2)] },
    { reason: 'a missing second pager', pages: [first, { products: [{ id: 3 }, { id: 4 }] }] },
    { reason: 'an invalid page size', pages: [productPage(1, 0, 0)] },
    { reason: 'a negative total', pages: [productPage(1, 2, -1)] },
    { reason: 'a fractional total', pages: [productPage(1, 2, 1.5, 1, 2)] },
    { reason: 'a missing total', pages: [productPage(1, 2, null)] },
])('all rejects $reason without fetching further pages', async ({ pages }) => {
    let calls = 0;
    const client = { getZentaoConfig: async () => ({ version: '22.7' }), request: async () => pages[calls++] } as unknown as ZentaoClient;
    await expect(executeModuleCommand(client, getModule('product')!, 'list', {}, { all: true }, DEFAULT_CONFIG))
        .rejects.toMatchObject({ code: '2008' });
    expect(calls).toBe(pages.length);
});

test('all accepts an empty list with zero total and a server-selected page size', async () => {
    let calls = 0;
    const client = { getZentaoConfig: async () => ({ version: '22.7' }), request: async () => {
        calls++;
        return productPage(1, 10, '0');
    } } as unknown as ZentaoClient;
    const result = await executeModuleCommand(client, getModule('product')!, 'list', {}, { all: true }, DEFAULT_CONFIG);
    expect(result.data).toEqual([]);
    expect(result.meta).toMatchObject({ fetched: 0, total: 0, hasMore: false, processingScope: 'all' });
    expect(calls).toBe(1);
});

test('all rejects an explicit starting page before contacting the server', async () => {
    let calls = 0;
    const client = { getZentaoConfig: async () => { calls++; return { version: '22.7' }; } } as unknown as ZentaoClient;
    for (const [params, options] of [[{}, { page: '1' }], [{ pageID: 2 }, {}]] as const) {
        await expect(executeModuleCommand(client, getModule('product')!, 'list', params, { all: true, ...options }, DEFAULT_CONFIG))
            .rejects.toMatchObject({ code: '2009' });
    }
    expect(calls).toBe(0);
});

test('all pages are fetched once, processed together, then capped independently of page size', async () => {
    const pages: number[] = [];
    const client = { getZentaoConfig: async () => ({ version: '22.7' }), request: async (_path: string, options: { query: { pageID: string; recPerPage: string } }) => {
        const page = Number(options.query.pageID); pages.push(page);
        return { products: [{ id: page * 2 - 1 }, ...(page < 3 ? [{ id: page * 2 }] : [])], pager: { pageID: page, recPerPage: 2, recTotal: 5 } };
    } } as unknown as ZentaoClient;
    const result = await executeModuleCommand(client, getModule('product')!, 'list', {}, { all: true, recPerPage: '2', maxItems: '3', sort: 'id:desc' }, DEFAULT_CONFIG);
    expect(pages).toEqual([1, 2, 3]);
    expect(result.data).toEqual([{ id: 5 }, { id: 4 }, { id: 3 }]);
    expect(result.meta).toMatchObject({ returned: 3, fetched: 5, total: 5, hasMore: false, truncated: true, processingScope: 'all' });
});
test('preserves a large single-page result in server order', async () => {
    const products = Array.from({ length: 150_000 }, (_, i) => i);
    const client = { getZentaoConfig: async () => ({ version: '22.7' }), request: async () => ({ products }) } as unknown as ZentaoClient;
    const result = await executeModuleCommand(client, getModule('product')!, 'list', {}, { format: 'json' }, DEFAULT_CONFIG);
    expect(result.data).toHaveLength(products.length);
    expect((result.data as number[]).at(-1)).toBe(products.at(-1));
});
test('an empty filtered page retains server next-page information', async () => {
    const client = { getZentaoConfig: async () => ({ version: '22.7' }), request: async () => ({ products: [{ id: 1 }], pager: { pageID: 1, recPerPage: 1, recTotal: 2 } }) } as unknown as ZentaoClient;
    const result = await executeModuleCommand(client, getModule('product')!, 'list', {}, { filter: ['id=2'] }, DEFAULT_CONFIG);
    expect(result.data).toEqual([]);
    expect(result.meta).toMatchObject({ returned: 0, hasMore: true, total: 2 });
    await expect(executeModuleCommand(client, getModule('product')!, 'list', {}, { all: true }, DEFAULT_CONFIG)).rejects.toMatchObject({ code: '2008' });
});
test('native SQL limit never acts as a local cap, and raw rejects processing', async () => {
    const client = { getZentaoConfig: async () => ({ version: '22.7' }), request: async () => Response.json({ rows: [{ x: 1 }, { x: 2 }], total: 2, page: 1, limit: 1 }) } as unknown as ZentaoClient;
    const result = await executeModuleCommand(client, getModule('db')!, 'query', { data: { sql: 'select 1', limit: 1 } }, {}, DEFAULT_CONFIG);
    expect(result.data).toHaveLength(2);
    await expect(executeModuleCommand(client, getModule('product')!, 'list', {}, { format: 'raw', pick: 'id' }, DEFAULT_CONFIG)).rejects.toMatchObject({ code: '2009' });
});
