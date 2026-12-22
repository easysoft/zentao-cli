import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let directory: string;
let target: string;
let version: string;
let upstream: (request: Request) => Response;
let calls: string[];
let server: ReturnType<typeof Bun.serve>;

beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'zentao-download-test-'));
    target = join(directory, 'attachment.bin');
    version = '23.0';
    calls = [];
    upstream = () => new Response(null, { status: 204 });
    server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
        const url = new URL(request.url);
        calls.push(url.pathname + url.search);
        return url.searchParams.has('mode') ? Response.json({ version }) : upstream(request);
    } });
});
afterEach(() => { server.stop(true); rmSync(directory, { recursive: true, force: true }); });

async function download(identifier = '7', ...flags: string[]) {
    const child = Bun.spawn([process.execPath, '--no-env-file', 'src/index.ts', '--format=json',
        'file', 'read', identifier, '--output', target, ...flags], {
        env: { ...process.env, ZENTAO_URL: server.url.href, ZENTAO_TOKEN: 'download-token', ZENTAO_ACCOUNT: 'tester', ZENTAO_PASSWORD: '' },
        stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
    });
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { stdout, stderr, code };
}

test('streams chunks before EOF and atomically replaces the target', async () => {
    writeFileSync(target, 'old');
    const first = new Uint8Array(128 * 1024).fill(0xff);
    let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
    let headers: Headers | undefined;
    upstream = request => {
        headers = request.headers;
        return new Response(new ReadableStream<Uint8Array>({ start(controller) { stream = controller; controller.enqueue(first); } }));
    };
    const pending = download(server.url.href + 'file-download-7.html?session=private-query', '--assistant=test-downloader');
    let stagedBytes = 0;
    for (let attempt = 0; attempt < 300 && stagedBytes < first.length; attempt++) {
        const staged = readdirSync(directory).find(name => name.startsWith('.zentao-download-'));
        if (staged) stagedBytes = statSync(join(directory, staged)).size;
        if (stagedBytes < first.length) await Bun.sleep(10);
    }
    const oldContent = readFileSync(target, 'utf8');
    stream?.enqueue(new Uint8Array([0, 10, 0x80]));
    stream?.close();
    const result = await pending;
    expect(result.code, result.stderr).toBe(0);
    expect(stagedBytes).toBe(first.length);
    expect(oldContent).toBe('old');
    expect(headers?.get('Token')).toBe('download-token');
    expect(headers?.get('ZenTao-Action-Assistant')).toBe('test-downloader');
    expect(calls).toEqual(['/?mode=getconfig', '/api.php/v2/files/7/read?stream=0']);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, data: { path: target, bytes: first.length + 3 }, meta: {} });
    expect(readFileSync(target)).toEqual(Buffer.concat([first, new Uint8Array([0, 10, 0x80])]));
    expect(readdirSync(directory)).toEqual(['attachment.bin']);
});

test.each([
    ['22.5', '7'], ['22.6', '/file-read-7.png'], ['22.7', '/file-download-7.html'],
])('streams a %s attachment through the SDK download route for %s', async (release, identifier) => {
    version = release;
    let headers: Headers | undefined;
    const bytes = Buffer.from([137, 80, 78, 71, 0, 255]);
    upstream = request => {
        headers = request.headers;
        return new Response(bytes, { headers: { 'Content-Type': 'image/png' } });
    };
    const result = await download(identifier, '--assistant=test-downloader');
    expect(result.code, result.stderr).toBe(0);
    expect(calls).toEqual(['/?mode=getconfig', '/api.php/v2/files/7/download']);
    expect(headers?.get('Token')).toBe('download-token');
    expect(headers?.get('ZenTao-Action-Assistant')).toBe('test-downloader');
    expect(readFileSync(target)).toEqual(bytes);
});

test('a legacy JSON response cannot replace an attachment even with HTTP 200', async () => {
    version = '22.7';
    writeFileSync(target, 'old');
    upstream = () => Response.json({ status: 'success' });
    const result = await download();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe('2008');
    expect(readFileSync(target, 'utf8')).toBe('old');
    expect(readdirSync(directory)).toEqual(['attachment.bin']);
});

test('saves an empty attachment and preserves the target on HTTP and version errors', async () => {
    const empty = await download('7', '--stream=0');
    expect(empty.code, empty.stderr).toBe(0);
    expect(statSync(target).size).toBe(0);
    writeFileSync(target, 'old');
    upstream = () => Response.json({ status: 'fail' }, { status: 403 });
    const denied = await download();
    expect(JSON.parse(denied.stderr).error.code).toBe('2006');
    expect(denied.stdout).toBe('');
    version = '22.4';
    calls = [];
    const unsupported = await download();
    expect(JSON.parse(unsupported.stderr).error.code).toBe('2010');
    expect(calls).toEqual(['/?mode=getconfig']);
    expect(readFileSync(target, 'utf8')).toBe('old');
    expect(readdirSync(directory)).toEqual(['attachment.bin']);
});

test('a 200 login page cannot replace an existing screenshot', async () => {
    target = join(directory, 'screenshot.png');
    writeFileSync(target, 'old');
    upstream = () => new Response('<!-- gateway --><html><form action="/user-login.html">private-page</form></html>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    const result = await download('/file-read-7.png?session=private-query');
    expect(result.code, result.stdout).toBe(1);
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: '2008', message: expect.stringContaining('附件') });
    expect(result.stderr).not.toContain('private-page');
    expect(result.stderr).not.toContain('private-query');
    expect(result.stdout).toBe('');
    expect(readFileSync(target, 'utf8')).toBe('old');
    expect(readdirSync(directory)).toEqual(['screenshot.png']);
    expect(calls).toEqual(['/?mode=getconfig', '/api.php/v2/files/7/read?stream=0']);
});

test('recognizes a split HTML response even when it claims to be an image', async () => {
    upstream = () => new Response(new ReadableStream({ start(controller) {
        controller.enqueue(Buffer.from('\uFEFF  <!doc'));
        setTimeout(() => {
            controller.enqueue(Buffer.from('type html><html><body>Sign in</body></html>'));
            controller.close();
        }, 25);
    } }), { headers: { 'Content-Type': 'image/png' } });
    const result = await download();
    expect(result.code, result.stdout).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe('2008');
    expect(result.stdout).toBe('');
    expect(readdirSync(directory)).toEqual([]);
});

test('uses the image URL when the output has no extension and the server sends a generic MIME type', async () => {
    target = join(directory, 'screenshot');
    upstream = () => new Response('<html><body>Login</body></html>'.padEnd(1024), {
        headers: { 'Content-Type': 'application/octet-stream' },
    });
    const result = await download(server.url.href + 'file-read-7.png?session=private-query#preview');
    expect(result.code, result.stdout).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe('2008');
    expect(result.stderr).not.toContain('private-query');
    expect(readdirSync(directory)).toEqual([]);
    expect(calls).toEqual(['/?mode=getconfig', '/api.php/v2/files/7/read?stream=0']);
});

test.each(['application/json', 'application/octet-stream'])('a 200 API failure served as %s does not create a screenshot', async type => {
    target = join(directory, 'screenshot.png');
    upstream = () => Response.json({ status: 'fail', message: 'private-error' }, { headers: { 'Content-Type': type } });
    const result = await download();
    expect(result.code, result.stdout).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe('2008');
    expect(result.stderr).not.toContain('private-error');
    expect(readdirSync(directory)).toEqual([]);
});

test.each([
    ['report.html', 'text/html', Buffer.from('<!doctype html><html><body>Report</body></html>')],
    ['data.json', 'application/json', Buffer.from('{"status":"ready"}')],
    ['screenshot.png', 'application/octet-stream', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')],
] as const)('preserves the contents of a valid %s attachment', async (name, type, bytes) => {
    target = join(directory, name);
    upstream = () => new Response(bytes, { headers: { 'Content-Type': type } });
    const result = await download();
    expect(result.code, result.stderr).toBe(0);
    expect(readFileSync(target)).toEqual(bytes);
    expect(calls).toEqual(['/?mode=getconfig', '/api.php/v2/files/7/read?stream=0']);
});

test('editor images with a shared gid resolve by document and filename and never download the other copy', async () => {
    const image = { objectType: 'doc', objectID: 21, id: 18, gid: 'shared-image=' };
    const lookup = btoa('g-' + image.gid);
    const link = `/file-ajaxQuery-${lookup}-doc-21-${btoa(image.gid)}-editor.html#g=${btoa(image.gid)}`;
    const title = '示例 & 100%+图.gif';
    const html = `<div><img alt="示例 &amp; 100%+图.gif" src="${link}"><img src="${link.replace('-doc-21-', '-doc-22-')}" alt="other.gif"></div>`;
    let scoped = image;
    const headers: Array<string | null> = [];
    upstream = request => {
        const { pathname } = new URL(request.url);
        headers.push(request.headers.get('ZenTao-Action-Assistant'));
        if (pathname.endsWith('/doc/docs/21')) return Response.json({ doc: { id: 21, html } });
        if (pathname.endsWith('/files/0')) return Response.json({ result: 'success', data: scoped });
        if (pathname.endsWith('/files/18/read')) return new Response('GIF89a');
        return Response.json({ file: { ...image, id: 7, objectID: 39 } });
    };
    const result = await download(link, '--assistant=test-image');
    expect(result.code, result.stderr).toBe(0);
    expect(readFileSync(target, 'utf8')).toBe('GIF89a');
    expect(headers).toEqual(Array(4).fill('test-image'));
    expect(calls.map(path => path.split('?')[0])).toEqual([
        '/', '/api.php/v2/files/' + lookup.replace(/=+$/, ''), '/api.php/v2/doc/docs/21',
        '/api.php/v2/files/0', '/api.php/v2/files/18/read',
    ]);
    expect(Object.fromEntries(new URL(calls[1], server.url).searchParams)).toEqual({ objectType: 'doc', objectID: '21' });
    expect(Object.fromEntries(new URL(calls[3], server.url).searchParams)).toEqual({
        objectType: 'doc', objectID: '21', extra: 'editor', title: btoa(encodeURIComponent(title)),
    });
    for (scoped of [{ ...image, gid: 'different' }, { ...image, objectID: 22 }, { ...image, id: 0 }]) {
        calls = [];
        const failed = await download(link);
        expect(JSON.parse(failed.stderr).error.code).toBe('2013');
        expect(calls.some(path => path.includes('/read'))).toBe(false);
        expect(readFileSync(target, 'utf8')).toBe('GIF89a');
    }
    upstream = () => Response.json({ status: 'fail' }, { status: 403 });
    calls = [];
    expect(JSON.parse((await download(link)).stderr).error.code).toBe('2006');
    expect(calls).toHaveLength(2);
    expect(readFileSync(target, 'utf8')).toBe('GIF89a');
    version = '22.4';
    calls = [];
    expect(JSON.parse((await download(link)).stderr).error.code).toBe('2010');
    expect(calls).toEqual(['/?mode=getconfig']);
});

test.each(['--command-timeout=500', '--timeout=500'])('cleans a stalled download on %s', async limit => {
    writeFileSync(target, 'old');
    upstream = () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(32768)); } }));
    const result = await download('7', limit);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error.code).toBe('5001');
    expect(result.stdout).toBe('');
    expect(calls).toContain('/api.php/v2/files/7/read?stream=0');
    expect(readFileSync(target, 'utf8')).toBe('old');
    expect(readdirSync(directory)).toEqual(['attachment.bin']);
});

test('removes partial data after a broken connection', async () => {
    writeFileSync(target, 'old');
    upstream = () => new Response(new ReadableStream({ start(controller) {
        controller.enqueue(new Uint8Array(32768));
        setTimeout(() => server.stop(true), 40);
    } }));
    const broken = await download('/file-read-7.png');
    expect(broken.code, broken.stdout).toBe(1);
    expect(JSON.parse(broken.stderr).error.code).toBe('1002');
    expect(readFileSync(target, 'utf8')).toBe('old');
    expect(readdirSync(directory)).toEqual(['attachment.bin']);
    expect(calls).toEqual(['/?mode=getconfig', '/api.php/v2/files/7/read?stream=0']);
});

test('reports the destination path when the parent directory is missing', async () => {
    target = join(directory, 'missing', 'attachment.bin');
    const result = await download();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stderr).error).toMatchObject({ code: '5005', message: expect.stringContaining(target) });
    expect(readdirSync(directory)).toEqual([]);
});

test('rejects incompatible output options before authentication', async () => {
    for (const flag of ['--stream=1', '--ids=7,8', '--format=raw', '--fields=id', '--html-to-markdown', '--batch-fail-fast']) {
        const result = await download('7', flag);
        expect(result.code, flag).toBe(2);
        expect(JSON.parse(result.stderr).error.code).toBe('2009');
    }
    expect(calls).toHaveLength(0);
    expect(readdirSync(directory)).toEqual([]);
});
