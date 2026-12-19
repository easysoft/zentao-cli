import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { referenceDiff } from '../scripts/command-reference-diff.js';

test('reference checks preserve whitespace, line numbers and end-of-file changes', () => {
    expect(referenceDiff('file', 'a\n', 'a\n')).toBeUndefined();
    expect(referenceDiff('file', 'a\nb\nc\n', 'a\nx\nc\n')).toBe(
        'Stale file:2\n@@ -1,3 +1,3 @@\n a\n-b\n+x\n c',
    );
    expect(referenceDiff('file', 'a\n', 'a\nb\n')).toContain('Stale file:2');
    expect(referenceDiff('file', 'a\r\n', 'a\n')).toContain('-a\\r\n+a');
    expect(referenceDiff('file', 'a', 'a\n')).toContain('No newline at end of file');
});

test('reference diffs focus on edits deep inside the embedded HTML data', () => {
    const prefix = '中'.repeat(1_000_000);
    const result = referenceDiff('page', `head\n${prefix}old text\ntail\n`, `head\n${prefix}new text\ntail\n`)!;
    expect(result).toContain('old text');
    expect(result).toContain('new text');
    expect(result.length).toBeLessThan(500);
});

test('reference diffs bound the number of hunks, lines and total edits', () => {
    const text = 'a\nb\nc\nd\ne\n'.repeat(6);
    const result = referenceDiff('file', text, text.replaceAll('a', 'x'))!;
    expect(result.match(/^@@/gm)).toHaveLength(3);
    expect(result).toContain('omitted hunks');
    expect(referenceDiff('file', '', 'x\n'.repeat(50))).toContain('omitted lines');
    expect(referenceDiff('file', 'same\n', 'same\n' + 'x\n'.repeat(2000))).toMatch(/^Stale file:2 .*diff omitted/);
});

test('--check reports both stale and missing references without writing files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'reference check-'));
    try {
        mkdirSync(join(dir, 'docs'));
        const md = join(dir, 'docs/command-reference.md');
        writeFileSync(md, 'outdated');
        const result = Bun.spawnSync([process.execPath, '--no-env-file', 'scripts/generate-command-reference.ts', '--check', '--outdir', dir]);
        const message = result.stderr.toString();
        expect(result.exitCode).toBe(1);
        expect(message).toContain('Stale docs/command-reference.md:1');
        expect(message).toContain('Missing docs/command-reference.html');
        expect(message).toContain(`Run bun run scripts/generate-command-reference.ts --outdir ${Bun.$.escape(dir)}`);
        expect(readFileSync(md, 'utf8')).toBe('outdated');
        expect(existsSync(join(dir, 'docs/command-reference.html'))).toBe(false);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
