import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CommanderError } from 'commander';
import { createProgram } from '../src/cli.js';
import { getModule } from '../src/modules/helper.js';
import { agentGuides } from '../site/src/agent-guides.js';
import { runCliWithoutAuth } from './helpers.js';
function markdownFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? markdownFiles(join(dir, entry.name)) : entry.name.endsWith('.md') ? [join(dir, entry.name)] : []);
}
function shellWords(line: string): string[] {
    const words: string[] = []; let value = ''; let quote = '';
    for (const char of line) {
        if (quote) { if (char === quote) quote = ''; else value += char; }
        else if (char === '"' || char === "'") quote = char;
        else if (/\s/.test(char)) { if (value) words.push(value); value = ''; }
        else value += char;
    }
    if (value) words.push(value); return words;
}
async function checkCommand(line: string, source: string) {
    const words = shellWords(line.trim()).slice(1);
    const redirect = words.findIndex(word => ['<', '>', '|', '#'].includes(word));
    if (redirect >= 0) words.splice(redirect);
    const stop = new Error('parsed');
    const program = createProgram().configureOutput({ writeOut: () => {}, writeErr: () => {} });
    program.hook('preAction', (_root, action) => {
        if (action.commands.length && getModule(action.name())) throw new Error('Missing resource action');
        throw stop;
    });
    let error: unknown;
    try { await program.parseAsync(words, { from: 'user' }); } catch (caught) { error = caught; }
    expect(error === stop || error instanceof CommanderError && error.exitCode === 0, `${source}: ${line}\n${String(error)}`).toBe(true);
}

test('concrete bundled skill examples use the real command tree without invoking any action', async () => {
    let checked = 0;
    for (const file of markdownFiles('skills')) {
        let fenced = false;
        for (const line of readFileSync(file, 'utf8').split('\n')) {
            if (line.startsWith('```')) { fenced = !fenced; continue; }
            if (!fenced) {
                for (const match of line.matchAll(/`(zentao [^`]+ <id>)`/g)) {
                    await checkCommand(match[1].replace('<id>', '1'), file);
                }
                continue;
            }
            if (!line.trim().startsWith('zentao ') || /<[^ ]+>|\.\.\./.test(line)) continue;
            await checkCommand(line, file);
            checked++;
        }
    }
    expect(checked).toBeGreaterThan(30);
});
test('homepage and Agent installation recipes resolve to CLI actions', async () => {
    const homepage = readFileSync('site/index.html', 'utf8');
    const examples = new Set<string>();
    for (const match of homepage.matchAll(/<code\b[^>]*>(zentao [^<]+)<\/code\s*>/g)) {
        if (!match[1].includes('&lt;')) examples.add(match[1].replace(/\s+/g, ' '));
    }
    expect(examples.size).toBeGreaterThan(5);
    for (const example of examples) await checkCommand(example, 'site/index.html');
    for (const guide of agentGuides) {
        if (guide.skill) await checkCommand(guide.skill.command, guide.id);
    }
});
test('help and machine schemas are offline and advertise only supported capabilities', async () => {
    for (const args of [['help', 'bug'], ['bug', '--help'], ['bug', 'resolve', '--help'], ['help', 'bug', 'resolve', '--format=json']]) {
        const result = await runCliWithoutAuth(args); expect(result.exitCode, result.stderr).toBe(0);
    }
    const unpaged = await runCliWithoutAuth(['story', 'get-grades', '--help']);
    expect(unpaged.stdout).not.toContain('--all');
    const paged = await runCliWithoutAuth(['release', 'list', '--help']);
    expect(paged.stdout).toContain('--all'); expect(paged.stdout).toContain('--page-size');
    const calendar = JSON.parse((await runCliWithoutAuth(['help', 'resourcecalendar', 'get', '--format=json'])).stdout);
    expect(calendar.data.target).toBeUndefined();
    const product = JSON.parse((await runCliWithoutAuth(['help', 'product', 'get', '--format=json'])).stdout);
    expect(product.data.target).toBe('productID');
});
