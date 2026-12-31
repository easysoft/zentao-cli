import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { supportsFileBinding } from 'zentao-api';
import { getAction, getModule, getModuleActionParams } from '../src/modules/helper.js';
import { prepareCliParams } from '../src/modules/cli-input.js';
import { normalizeActionParams } from '../src/modules/params.js';

async function run(url: URL, args: string[], token = 'test-token') {
    const child = Bun.spawn([process.execPath, '--no-env-file', 'src/index.ts', '--format=json', ...args], {
        env: { ...process.env, ZENTAO_URL: url.href, ZENTAO_TOKEN: token, ZENTAO_ACCOUNT: 'tester', ZENTAO_PASSWORD: 'test-password' },
        stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { code, stdout, stderr };
}

test('file/create follows the SDK file binding minimums in every edition', async () => {
    for (const version of ['22.6', '22.7', '23.0', 'biz13.7', 'biz14.0', 'max8.7', 'max9.0', 'ipd5.7', 'ipd6.0']) {
        const actions = getModule('file', version)!.actions.map(action => action.name);
        expect(await supportsFileBinding({ version }), version).toBe(actions.includes('create'));
    }
});

test('CLI rejects file/create on legacy sites before reading the file or uploading it', async () => {
    const requests: string[] = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '22.6' });
        requests.push(req.method + ' ' + url.pathname);
        return Response.json({ id: 32 });
    } });
    try {
        for (const args of [
            ['file', 'create', '--file', import.meta.path, '--object-type=bug', '--object-id=20'],
            ['file', 'create', '--data', JSON.stringify({ file: 'missing.png', extra: 'editor' })],
            ['help', 'file', 'create'],
        ]) {
            const result = await run(server.url, args);
            expect(result.code, result.stderr).toBe(1);
            expect(result.stdout).toBe('');
            expect(JSON.parse(result.stderr).error).toMatchObject({ code: '2010', message: expect.stringContaining('file/create') });
        }
        const help = JSON.parse((await run(server.url, ['help', 'file'])).stdout).data;
        const names = help.commands.map((item: { name: string }) => item.name);
        expect(names).not.toContain('create');
        expect(names).toEqual(expect.arrayContaining(['update', 'delete', 'get', 'read']));
        expect(requests).toEqual([]);
    } finally { server.stop(true); }
});

test('CLI isolates ordinary attachments and preserves explicit batches and editor uploads', async () => {
    const uploads: Array<{ uid: string | null; extra: string | null; formExtra: FormDataEntryValue | null }> = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '23.0' });
        const form = await req.formData();
        expect(form.has('uid')).toBe(false);
        expect(req.headers.get('token')).toBe('test-token');
        uploads.push({ uid: url.searchParams.get('uid'), extra: url.searchParams.get('extra'), formExtra: form.get('extra') });
        return Response.json({ id: 32 });
    } });
    const directory = mkdtempSync(join(tmpdir(), 'zentao-cli-extra-'));
    try {
        const file = join(directory, 'attachment.txt');
        writeFileSync(file, 'fixture');
        const attach = ['file', 'create', '--file', file, '--object-type=bug', '--object-id=115'];
        for (const flags of [[], ['--extra='], ['--extra=editor'], ['--data={"extra":"editor"}'], ['--uid=manual']]) {
            const result = await run(server.url, [...attach, ...flags]);
            expect(result.code, result.stderr).toBe(0);
        }
        const batch = await run(server.url, ['file', 'create', '--file', file, '--uid=ordinary']);
        expect(batch.code, batch.stderr).toBe(0);
        const isolated = { uid: expect.stringMatching(/^[A-Za-z0-9_-]+$/), extra: '', formExtra: null };
        const editor = { uid: null, extra: null, formExtra: 'editor' };
        expect(uploads).toEqual([
            isolated, isolated, editor, editor,
            { uid: 'manual', extra: '', formExtra: null },
            { uid: 'ordinary', extra: '', formExtra: null },
        ]);
        expect(uploads[0].uid).not.toBe(uploads[1].uid);
        const help = JSON.parse((await run(server.url, ['help', 'file', 'create'])).stdout).data;
        expect(help.minVersion).toEqual(['23.0', 'biz14.0', 'max9.0', 'ipd6.0']);
        expect(help.parameters).toContainEqual(expect.objectContaining({ name: 'extra', defaultValue: '' }));
        expect(help.requestBody.schema.properties.extra.defaultValue).toBe('');
    } finally { server.stop(true); rmSync(directory, { recursive: true, force: true }); }
}, { timeout: 10_000 }); // Seven sequential CLI processes share the test deadline.

test('CLI binds a pre-uploaded image with the same token and uid', async () => {
    const calls: unknown[] = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '23.0', requestType: 'PATH_INFO', requestFix: '-' });
        const token = req.headers.get('token');
        if (url.pathname.endsWith('/files')) {
            const form = await req.formData();
            calls.push({ path: url.pathname, token, query: Object.fromEntries(url.searchParams), fields: [...form.keys()], file: await (form.get('file') as File).text() });
            return Response.json({ id: 32 });
        }
        calls.push({ path: url.pathname + url.search, token, body: await req.json() });
        return Response.json({ status: 'success', id: 13 });
    } });
    const directory = mkdtempSync(join(tmpdir(), 'zentao-cli-uid-'));
    try {
        const file = join(directory, 'image.png');
        writeFileSync(file, 'fixture');
        const help = await run(server.url, ['help', 'product', 'create']);
        expect(help.code, help.stderr).toBe(0);
        expect(JSON.parse(help.stdout).data.parameters).toContainEqual(expect.objectContaining({ flag: '--uid', name: 'uid', role: 'body', required: false }));
        for (const uid of ['using-flag', 'using_body']) {
            const uploaded = await run(server.url, ['file', 'create', '--file', file, '--uid', uid, '--extra=editor']);
            expect(uploaded.code, uploaded.stderr).toBe(0);
            const desc = '<img src="file:' + JSON.parse(uploaded.stdout).data.id + '" alt="image.png">';
            const options = uid === 'using-flag' ? ['--uid', uid, '--desc', desc] : ['--data', JSON.stringify({ uid, desc })];
            const saved = await run(server.url, ['product', 'create', '--name=Sample', ...options]);
            expect(saved.code, saved.stderr).toBe(0);
            expect(calls.splice(0)).toEqual([
                { path: '/api.php/v2/files', token: 'test-token', query: { uid, extra: 'editor' }, fields: ['file'], file: 'fixture' },
                { path: '/api.php/v2/products', token: 'test-token', body: expect.objectContaining({ uid, name: 'Sample', desc: expect.stringContaining('/file-read-32.png') }) },
            ]);
        }
    } finally { server.stop(true); rmSync(directory, { recursive: true, force: true }); }
});

test('CLI rejects invalid, conflicting, unsupported and multi-target uids before login', async () => {
    const calls: string[] = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
        calls.push(req.url);
        return Response.json({}, { status: 403 });
    } });
    try {
        for (const args of [
            ['file', 'create', '--file=image.png', '--uid=used'],
            ['product', 'create', '--name=Sample', '--uid='],
            ['product', 'create', '--name=Sample', '--uid=one', '--data={"uid":"two"}'],
            ['file', 'update', '12', '--data={"fileName":"image.png","uid":"batch"}'],
            ['product', 'update', '--ids=2,3', '--uid=batch'],
            ['product', 'update', '--ids=2,3', '--data={"uid":"batch"}'],
        ]) {
            const result = await run(server.url, args, '');
            expect(result.code, result.stderr).toBe(2);
            expect(JSON.parse(result.stderr).error).toMatchObject({ code: '2009', message: expect.stringContaining('uid') });
        }
        expect(calls).toEqual([]);
    } finally { server.stop(true); }
});

test('shared uid validation matches SDK values, roles and single-target batch semantics', async () => {
    const product = getModule('product')!;
    const create = getAction(product, 'create')!;
    const update = getAction(product, 'update')!;
    for (const uid of ['', null, 2, '0', '1', 'apiv2', 'used', 'bad uid', 'bad/uid', 'uid\n', 'é']) {
        expect(() => normalizeActionParams(product, create, { params: { name: 'Sample', data: { uid } } })).toThrow();
    }
    const uid = 'Ab-0_1';
    expect(normalizeActionParams(product, create, { params: { name: 'Sample', uid, data: { uid } } }).data).toEqual({ uid });
    expect(await prepareCliParams(product, update, undefined, { ids: '7,07', data: JSON.stringify({ uid }) }, {})).toMatchObject({ data: { uid } });
    expect(getModuleActionParams('file', 'create').filter(p => p.name === 'uid')).toMatchObject([{ role: 'query' }]);
    expect(getModuleActionParams('product', 'update', { roles: ['query'] }).some(p => p.name === 'uid')).toBe(false);
    expect(getModuleActionParams('db', 'query').some(p => p.name === 'uid')).toBe(false);
});
