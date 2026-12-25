import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let directory: string;
let server: ReturnType<typeof Bun.serve>;
let html: string;
let uploadUid: string | null;
let status: number;
let receipt: unknown;
const calls: string[] = [];

beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'zentao-write-outcomes-'));
    const image = join(directory, 'image.png');
    writeFileSync(image, 'fixture');
    html = '<img src="' + pathToFileURL(image).href + '" alt="截图"><img src="file:42">';
    calls.length = 0;
    uploadUid = null;
    status = 200;
    receipt = { status: 'success' };
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.get('mode') === 'getconfig') return Response.json({ version: '23.0', requestType: 'PATH_INFO', requestFix: '-' });
        const path = url.pathname.replace('/api.php/v2', '');
        calls.push(req.method + ' ' + path);
        if (req.method === 'POST' && path === '/files') {
            uploadUid = url.searchParams.get('uid');
            if (url.searchParams.get('extra') === 'editor') return Response.json({ data: { id: '71', url: '/preview.png' } });
        }
        if (req.method === 'DELETE' && path === '/files/71') return Response.json({ status: 'success' });
        return receipt instanceof Response ? receipt.clone() : Response.json(receipt, { status });
    } });
});

afterEach(() => {
    server.stop(true);
    rmSync(directory, { recursive: true, force: true });
});

async function run(format: string, ...args: string[]) {
    const child = Bun.spawn([process.execPath, '--no-env-file', 'src/index.ts', '--no-input', '--yes', '--format=' + format, ...args], {
        env: { ...process.env, ZENTAO_URL: server.url.href, ZENTAO_TOKEN: 'fixture', ZENTAO_ACCOUNT: 'tester', ZENTAO_PASSWORD: '',
            ZENTAO_CONFIG_FILE: join(directory, 'config.json') },
        stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
    });
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { exit, out, err };
}

const fatal = '<br />\n<b>Fatal error</b>: Uncaught ValueError: mt_rand(0, -5) in /app/model.php:568\nStack trace:\n#0 /app/file.php';

test('file create rejects an HTTP 200 PHP fatal error', async () => {
    receipt = new Response(fatal, { headers: { 'Content-Type': 'text/html' } });
    const { exit, out, err } = await run('json', 'file', 'create', '--file', join(directory, 'image.png'),
        '--object-type=bug', '--object-id=115', '--extra=');
    expect(uploadUid).toBeTruthy();
    expect(exit).toBe(1);
    expect(out).toBe('');
    expect(JSON.parse(err)).toMatchObject({ ok: false, error: {
        code: '2008', message: expect.stringContaining('Fatal error: Uncaught ValueError: mt_rand(0, -5)'),
    } });
    expect(err).not.toContain('Stack trace');
    expect(calls).toEqual(['POST /files']);
});

test.each(['json', 'raw'])('%s rejects a plain PHP fatal error on a list request', async format => {
    receipt = new Response('PHP Fatal error: Uncaught Error: missing function');
    const { exit, out, err } = await run(format, 'product', 'list');
    expect(exit).toBe(1);
    expect(out).toBe('');
    expect(JSON.parse(err)).toMatchObject({ ok: false, error: { code: '2008' } });
    expect(calls).toEqual(['GET /products']);
});

test('a PHP fatal error during autofill prevents the subsequent write', async () => {
    receipt = new Response('Fatal error: Uncaught Error: missing function');
    const { exit, err } = await run('json', 'product', 'update', '7', '--name=Updated');
    expect(exit).toBe(1);
    expect(JSON.parse(err)).toMatchObject({ ok: false, error: { code: '2008' } });
    expect(calls).toEqual(['GET /products/7']);
});

test.each([
    ['json', {}],
    ['raw', { id: 8, title: 'Another bug' }],
] as const)('%s stops before image upload and update when autofill returns invalid details', async (format, bug) => {
    receipt = { status: 'success', bug };
    const { exit, out, err } = await run(format, 'bug', 'update', '7', '--steps', html);
    expect(exit).toBe(1);
    expect(out).toBe('');
    expect(JSON.parse(err)).toMatchObject({ ok: false, error: { code: '2008', message: expect.stringContaining('bug/update ID 7') } });
    expect(calls).toEqual(['GET /bugs/7']);
});

test('a PHP fatal error after sending a write preserves the upload batch for reconciliation', async () => {
    receipt = new Response(fatal);
    const { exit, err } = await run('json', 'bug', 'create', '--product=1', '--opened-build=trunk', '--title=Sample', '--steps', html);
    expect(exit).toBe(1);
    expect(uploadUid).toBeTruthy();
    expect(JSON.parse(err).error).toMatchObject({ code: '2008', details: { uid: uploadUid, fileIDs: [71] } });
    expect(calls).toEqual(['POST /files', 'POST /bugs']);
});

test('a bug can quote a PHP fatal error in its steps', async () => {
    receipt = { bug: { id: 115, steps: fatal } };
    const { exit, out, err } = await run('json', 'bug', 'get', '115');
    expect(exit, err).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ ok: true, data: { id: 115, steps: fatal } });
});

test('raw rejects a nested deletion failure and retains the original receipt', async () => {
    receipt = { status: 'success', message: 'Request received', data: { result: 'fail', message: 'File in use' } };
    const { exit, out, err } = await run('raw', 'file', 'delete', '42');
    expect(exit).toBe(1);
    expect(out).toBe('');
    expect(JSON.parse(err).error).toMatchObject({ code: '2008', message: expect.stringContaining('File in use'), details: receipt });
    expect(calls).toEqual(['DELETE /files/42']);
});

test('raw reports an ID-only deletion as unconfirmed', async () => {
    receipt = { id: 42 };
    const { exit, out, err } = await run('raw', 'file', 'delete', '42');
    expect(exit).toBe(1);
    expect(out).toBe('');
    expect(JSON.parse(err).error).toMatchObject({ code: '2016', details: { response: receipt } });
    expect(calls).toEqual(['DELETE /files/42']);
});

test.each(['manual', 'automatic'])('raw retains the receipt and %s attachment batch for an unconfirmed save', async mode => {
    receipt = { message: 'No confirmation' };
    const automatic = mode === 'automatic';
    const args = automatic ? ['--desc', html] : ['--uid=manual_batch'];
    const { exit, out, err } = await run('raw', 'product', 'create', '--name=Sample', ...args);
    expect(exit).toBe(1);
    expect(out).toBe('');
    if (automatic) expect(uploadUid).toBeTruthy();
    expect(JSON.parse(err).error).toMatchObject({ code: '2016', details: {
        response: receipt, uid: automatic ? uploadUid : 'manual_batch', ...(automatic && { fileIDs: [71] }),
    } });
    expect(calls).toEqual(automatic ? ['POST /files', 'POST /products'] : ['POST /products']);
});

test('raw prints the full confirmed receipt after uploading an image', async () => {
    receipt = { status: 'success', data: { id: '49' }, message: 'Saved' };
    const { exit, out, err } = await run('raw', 'product', 'create', '--name=Sample', '--desc', html);
    expect(exit).toBe(0);
    expect(err).toBe('');
    expect(JSON.parse(out)).toEqual(receipt);
    expect(calls).toEqual(['POST /files', 'POST /products']);
});

const transportCases = [['json', 422], ['raw', 422], ['json', 500], ['raw', 500]] as const;
for (const module of ['product', 'bug']) {
    test.each(transportCases)(`${module} %s handles its uploaded attachment after HTTP %i`, async (format, httpStatus) => {
        status = httpStatus;
        const args = module === 'product' ? ['--name=Sample', '--desc', html]
            : ['--product=1', '--opened-build=trunk', '--title=Sample', '--steps', html];
        const { exit, out, err } = await run(format, module, 'create', ...args);
        expect(exit).toBe(1);
        expect(out).toBe('');
        expect(uploadUid).toBeTruthy();
        expect(calls).toEqual(['POST /files', 'POST /' + module + 's', ...(status === 422 ? ['DELETE /files/71'] : [])]);
        expect(JSON.parse(err).error).toMatchObject({ code: '2008', details: {
            status, uid: uploadUid, fileIDs: status === 422 ? [] : [71],
        } });
    });
}
