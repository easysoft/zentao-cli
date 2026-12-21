import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFileReference, VERSION } from 'zentao-api';

const html = readFileSync(join(import.meta.dir, '../docs/zentao-api-files.html'), 'utf8');
const between = (from: string, to: string) => html.split(from)[1].split(to)[0];
const moduleCode = between('id="module-code">', '</script>');

// Exercise the page's actual module assembly, including the filtered imports in each download.
const guide = new Function('document', [
    'const groups = ' + between('const groups = ', 'function highlight('),
    'function installation(' + between('function installation(', 'const install='),
    'return { groups, recipes, source, parts, fullModule }',
].join('\n'))({ querySelector: () => ({ textContent: moduleCode }) });
const load = (code: string) => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('the single-file guide parses links offline with the installed SDK rules', () => {
    const offline = between('</script>\n<script>\n', '// END SDK URL PARSER');
    expect(offline).toContain('zentao-api@' + VERSION + '/url');
    const parse = new Function('globalThis', offline + '\nreturn globalThis.parseFileReference')({});
    const site = 'https://pm.example.com/pm';
    for (const src of [
        '42', 'file:42', '/pm/file-read-5.png', '/pm/file-download-8-left.html', site + '/?m=file&amp;f=read&amp;fileID=7',
        '/pm/file-ajaxQuery-Zy1hYmM=-doc-7--editor.html', '/pm/?module=file&method=ajaxquery&objectType=doc&objectID=7&extra=editor&fileID=Zy1hYmM',
        '/pm/file-read-1.png?fileID=2', '/file-read-1.png', 'https://other.example/pm/file-read-1.png',
    ]) expect(parse(src, site)).toEqual(parseFileReference(src, site));
});

test('all file guide downloads load independently and keep valid step ranges', async () => {
    const full = await load(guide.fullModule);
    for (const name of Object.values<string[]>(guide.groups).flat()) {
        const code = guide.source(name);
        expect(code).toContain('bun add zentao-api@' + VERSION);
        expect(typeof (await load(code))[name]).toBe('function');
        expect(typeof full[name]).toBe('function');
        const count = guide.parts[name].split('\n').length;
        for (const [, , range] of guide.recipes[name].steps) {
            expect(Number(range.split('-').at(-1)), name).toBeLessThanOrEqual(count);
        }
    }
});

test('the guide writes SDK links under the installation root and rejects unrelated upload receipts', async () => {
    let receipt: { id: number; url?: string } = { id: 8 };
    const calls: string[] = [];
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0', requestType: 'PATH_INFO', requestFix: '-' });
        calls.push(url.pathname);
        if (url.pathname.endsWith('/files')) return Response.json(receipt);
        if (url.pathname.endsWith('/files/8')) return Response.json({ file: { id: 8, title: 'screen.PNG' } });
        return new Response(null, { status: 404 });
    } });
    try {
        const { connect, uploadMarkdown } = await load(guide.source('uploadMarkdown'));
        const { linkAttachment } = await load(guide.source('linkAttachment'));
        const site = new URL('pm/', server.url).href;
        const client = connect(site, 'fixture');
        const assets = new Map([['file:./shot.png', new File(['image'], 'shot.png', { type: 'image/png' })]]);
        const markdown = '![a](file:./shot.png) ![b](file:./shot.png)';
        const batch = await uploadMarkdown(client, markdown, assets);
        expect(batch.content).toBe(markdown.replaceAll('file:./shot.png', site + 'file-read-8.png'));
        expect(calls).toEqual(['/pm/api.php/v2/files', '/pm/api.php/v2/files/8']);
        expect(linkAttachment(client, 'file-download-8.html', 'file')).toBe('[file](<' + site + 'file-download-8.html>)');
        expect(() => linkAttachment(client, '/file-download-8.html')).toThrow('当前站点');
        receipt = { id: 8, url: '/pm/file-read-7.png' };
        await expect(uploadMarkdown(client, markdown, assets)).rejects.toMatchObject({ batch: { fileIDs: [8] } });
    } finally { server.stop(true); }
});

test('the guide resolves document copies once, checks ownership and streams the verified file', async () => {
    const src = '/pm/file-ajaxQuery-Zy1hYmM=-doc-7--editor.html';
    const calls: string[] = [];
    const bytes = Uint8Array.of(0, 128, 255);
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
        const url = new URL(req.url);
        if (url.searchParams.has('mode')) return Response.json({ version: '23.0', requestType: 'PATH_INFO', requestFix: '-' });
        calls.push(url.pathname + url.search);
        const file = { id: 42, title: 'shot.png', gid: 'abc', objectType: 'doc', objectID: 7 };
        if (url.pathname.endsWith('/docs/7')) return Response.json({ doc: {
            id: 7, contentType: 'doc', content: `![a](${src}) ![b](${src}) [file](/pm/file-download-42.html)`,
            html: `<img alt="shot.png" src="${src}">`,
        } });
        if (url.pathname.endsWith('/files/Zy1hYmM')) return Response.json({ file: { ...file, id: 8, objectID: 9 } });
        if (url.pathname.endsWith('/files/0')) return Response.json({ data: file });
        if (url.pathname.endsWith('/files/42')) return Response.json({ file });
        if (url.pathname.endsWith('/files/42/read')) return new Response(bytes);
        return new Response(null, { status: 404 });
    } });
    const root = mkdtempSync(join(tmpdir(), 'zentao-file-guide-'));
    try {
        const sdk = await load(guide.fullModule);
        const client = sdk.connect(new URL('pm/', server.url).href, 'fixture');
        expect(sdk.parseDocImage(src, client.siteUrl)).toEqual({ docID: 7, gid: 'abc', fileID: 'Zy1hYmM' });
        const { readDocument } = await load(guide.source('readDocument'));
        const { files, refs } = await readDocument(client, 7);
        expect(files.get(42)).toEqual(bytes);
        expect(refs.map((ref: { fileID: number }) => ref.fileID)).toEqual([42, 42, 42]);
        expect(calls.splice(0)).toEqual([
            '/pm/api.php/v2/doc/docs/7', '/pm/api.php/v2/files/Zy1hYmM?objectType=doc&objectID=7',
            '/pm/api.php/v2/files/0?objectType=doc&objectID=7&extra=editor&title=' + encodeURIComponent(btoa('shot.png')),
            '/pm/api.php/v2/files/42/read?stream=0',
        ]);
        await expect(sdk.verifyOwner(client, 42, 'bug', 7)).rejects.toThrow('归属');
        expect((await sdk.verifyOwner(client, 42, 'doc', 7)).id).toBe(42);
        const { streamAttachment } = await load(guide.source('streamAttachment'));
        const destination = join(root, 'image.png');
        await streamAttachment(client, 42, destination);
        expect(readFileSync(destination)).toEqual(Buffer.from(bytes));
        expect(calls.slice(-2)).toEqual(['/pm/api.php/v2/files/42', '/pm/api.php/v2/files/42/read?stream=0']);
    } finally {
        server.stop(true);
        rmSync(root, { recursive: true, force: true });
    }
});
