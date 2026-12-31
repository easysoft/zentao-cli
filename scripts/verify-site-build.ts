import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'cli-site-check-'));
const temporary = join(directory, 'tmp');
mkdirSync(temporary);

function build(brand: string) {
    return Bun.spawn([process.execPath, 'scripts/build-site.ts', '--brand', join(directory, brand + '.json'),
        '--outdir', join(directory, brand)], {
        env: { ...process.env, TMPDIR: temporary, TMP: temporary, TEMP: temporary },
        stdout: 'inherit', stderr: brand === 'invalid' ? 'pipe' : 'inherit',
    });
}

try {
    const brands = ['north', 'south'];
    for (const brand of brands) {
        const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><title>${brand}</title><rect width="8" height="8"/></svg>`;
        writeFileSync(join(directory, brand + '.svg'), logo);
        writeFileSync(join(directory, brand + '.json'), JSON.stringify({
            displayName: brand, commandName: brand, packageName: brand + '-cli', repository: null,
            homepage: 'https://' + brand + '.example/', logo: brand + '.svg',
        }));
    }
    assert.deepEqual(await Promise.all(brands.map(brand => build(brand).exited)), [0, 0]);
    for (const brand of brands) {
        const output = join(directory, brand);
        assert.equal(readFileSync(join(output, 'brand/logo.svg'), 'utf8'), readFileSync(join(directory, brand + '.svg'), 'utf8'));
        // Syntax highlighting wraps the command name in a span.
        const overview = readFileSync(join(output, 'docs/overview.html'), 'utf8').replace(/<\/?span\b[^>]*>/g, '');
        assert.ok(overview.includes(`>${brand} product list</code>`));
        assert.ok(readFileSync(join(output, 'docs/index.html'), 'utf8').includes('接入 Agent'));
        assert.ok(readFileSync(join(output, 'llms.txt'), 'utf8').includes('# ' + brand));
        assert.ok(readFileSync(join(output, 'docs/overview.md'), 'utf8').includes(brand + ' product list'));
        assert.ok(readFileSync(join(output, 'index.html'), 'utf8').includes(brand + ' mcp-server https://'));
        for (const file of ['index.html', 'docs/index.html', 'docs/overview.en.html', 'docs/development.html',
            'docs/mcp-server.html', 'docs/mcp-server-standalone.html']) {
            assert.doesNotMatch(readFileSync(join(output, file), 'utf8'), /tab-standalone|panel-standalone|(?:install|deploy)=standalone|releases\/latest\/download|zentao-cli\.catou\.se/);
        }
    }
    writeFileSync(join(directory, 'invalid.json'), '{}');
    const invalid = build('invalid');
    const error = await new Response(invalid.stderr).text();
    assert.notEqual(await invalid.exited, 0);
    assert.match(error, /Invalid brand displayName/);
    assert.ok(!readdirSync(directory).includes('.site-inputs'), 'shared staging directory left beside output');
    assert.ok(!readdirSync(temporary).some(name => name.startsWith('zentao-site-')), 'staging directory leaked');
} finally {
    rmSync(directory, { recursive: true, force: true });
}
