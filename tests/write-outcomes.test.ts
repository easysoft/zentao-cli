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
            return Response.json({ data: { id: '71', url: '/preview.png' } });
        }
        if (req.method === 'DELETE' && path === '/files/71') return Response.json({ status: 'success' });
        return Response.json(receipt, { status });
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
