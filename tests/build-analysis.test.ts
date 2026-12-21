import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildSizeReport } from '../scripts/build-analysis.js';

test('size reports distinguish the executable, bundle and bytes attributed to inputs', () => {
    const report = buildSizeReport({
        inputs: {},
        outputs: {
            './cli': {
                entryPoint: 'src/index.ts', bytes: 4096, imports: [], exports: [],
                inputs: {
                    'src/index.ts': { bytesInOutput: 300 },
                    'node_modules/outer/node_modules/@sdk/core/index.js': { bytesInOutput: 700 },
                    'node_modules\\@sdk\\core\\lib.js': { bytesInOutput: 324 },
                    'node_modules/outer/index.js': { bytesInOutput: 512 },
                    'node_modules/unused/index.js': { bytesInOutput: 0 },
                },
            },
        },
    }, 2 ** 20);
    expect(report).toContain('On disk  1.00 MiB (1048576 bytes)');
    expect(report).toContain('Bun bundle  4.0 KiB');
    expect(report).toContain('Project files (1)  300 B');
    expect(report).toContain('Bundled packages (2)  1.5 KiB');
    expect(report).toMatch(/1\.0 KiB +@sdk\/core\n +512 B +outer/);
    expect(report).not.toContain('unused');
});

test('npm build analysis is opt-in and leaves the output unchanged', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cli-build-analysis-'));
    try {
        const build = (...flags: string[]) => {
            const result = Bun.spawnSync([process.execPath, '--no-env-file', 'scripts/build.ts', '--minify', '--outdir', dir, ...flags]);
            expect(result.exitCode, result.stderr.toString()).toBe(0);
            return result.stdout.toString();
        };
        expect(build()).not.toContain('On disk');
        const files = readdirSync(dir).sort();
        const entry = readFileSync(join(dir, 'index.js'));
        const report = build('--analyze');
        expect(report).toContain(relative(process.cwd(), join(dir, 'index.js')));
        expect(report).toContain(`(${entry.length} bytes)`);
        expect(report).toContain('Project files');
        expect(report).toMatch(/External packages .*@modelcontextprotocol\/sdk, .*zentao-api/);
        expect(report).not.toContain('node:fs');
        expect(report).not.toContain('Bundled packages');
        expect(readdirSync(dir).sort()).toEqual(files);
        expect(readFileSync(join(dir, 'index.js'))).toEqual(entry);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
