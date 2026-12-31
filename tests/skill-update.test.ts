import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readBundle, skillVersion, type SkillBundle } from '../src/skills/bundle.js';
import { inspectSkill, installBundle, type SkillResult } from '../src/skills/installed.js';

const entry = pathToFileURL(resolve('src/index.ts')).href;
const marker = '.zentao-cli-install.json';
let home: string;
let codex: string;
let cursor: string;
let runner: string;

beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'zentao-skill-test-'));
    codex = join(home, '.agents', 'skills', 'zentao-cli');
    cursor = join(home, '.cursor', 'skills', 'zentao-cli');
    runner = join(home, 'cli.mjs');
    writeFileSync(runner, `
        globalThis.fetch = async url => {
            if (String(url).startsWith('https://test.invalid/')) return Response.json({ version: '23.0', products: [] });
            throw new Error('Unexpected network request');
        };
        if (process.env.TERMINAL) {
            for (const stream of [process.stdin, process.stdout, process.stderr]) {
                Object.defineProperty(stream, 'isTTY', { value: true });
            }
        }
        if (process.env.RELEASE) globalThis.BUILD_VERSION = process.env.RELEASE;
        await import(${JSON.stringify(entry)});
    `);
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function run(args: string[], options: { terminal?: boolean; input?: string; release?: string; code?: number } = {}) {
    const result = Bun.spawnSync([process.execPath, '--no-env-file', runner, ...args], {
        cwd: home, stdin: options.input ? Buffer.from(options.input) : 'ignore', stdout: 'pipe', stderr: 'pipe',
        env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CACHE_HOME: join(home, 'cache'), XDG_CONFIG_HOME: join(home, 'config'),
            ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_PASSWORD: '', ZENTAO_TOKEN: '', ZENTAO_CONFIG_FILE: '', ZENTAO_PROFILE: '',
            PATH: join(home, 'mock-bin'), TERMINAL: options.terminal ? 'yes' : '', RELEASE: options.release ?? '' },
        timeout: 10000,
    });
    const stdout = result.stdout.toString();
    const stderr = result.stderr.toString();
    expect(result.exitCode, stdout + stderr).toBe(options.code ?? 0);
    return { stdout, stderr };
}

function update(...args: string[]): SkillResult[] {
    const { stdout } = run(['skill', 'update', ...args, '--format=json']);
    return JSON.parse(stdout).data;
}

function oldBundle(version = '0.1.0'): SkillBundle {
    return { name: 'zentao-cli', version, files: {
        'SKILL.md': Buffer.from(`---\r\nname: zentao-cli\r\nversion: 99.0.0\r\nmetadata:\r\n  version: "${version}"\r\n---\r\n`),
        'references/old.md': Buffer.from('original'),
    } };
}

function legacy(root: string) {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'SKILL.md'), oldBundle().files['SKILL.md']);
}

test('skill install records two independent versions and export stays unmanaged', () => {
    const { stdout } = run(['skill', 'install', 'codex', '--format=json']);
    expect(JSON.parse(stdout).data[0]).toEqual({ agent: 'codex', skill: 'zentao-cli', path: codex });
    const results = update('--check');
    expect(results.map(item => item.skill)).toEqual(['zentao-cli', 'zentao-tour']);
    for (const item of results) {
        expect(item.status).toBe('current');
        expect(item.installedVersion).toBe(readBundle(item.skill).version);
        expect(item.installedVersion).toBe(item.bundledVersion);
        const record = JSON.parse(readFileSync(join(item.path, marker), 'utf8'));
        expect(record.version).toBe(item.installedVersion);
        expect(record.files['SKILL.md']).toMatch(/^[0-9a-f]{64}$/);
    }
    const exported = join(home, 'export');
    run(['skill', 'export', exported]);
    expect(existsSync(join(exported, 'zentao-cli', marker))).toBe(false);
    legacy(join(exported, 'zentao-cli'));
    expect(update('--yes')).toEqual(results);
    expect(existsSync(cursor)).toBe(false);
});

test('check is read-only, update respects scope and removes only obsolete tracked files', () => {
    installBundle(codex, oldBundle());
    installBundle(cursor, oldBundle());
    const custom = join(codex, 'references', 'mine.md');
    writeFileSync(custom, 'keep');
    const before = readFileSync(join(codex, marker));
    expect(update('Codex', '--check', '--yes')).toMatchObject([{ agent: 'codex', status: 'outdated', installedVersion: '0.1.0' }]);
    expect(readFileSync(join(codex, marker))).toEqual(before);
    expect(existsSync(join(home, 'cache', 'zentao', 'skill-checks'))).toBe(false);
    const refused = run(['skill', 'update', '--no-input', '--format=json'], { code: 2 });
    expect(JSON.parse(refused.stderr).error.code).toBe('2009');
    const updated = update('codex', '--yes', '--no-input');
    expect(updated).toMatchObject([{ status: 'updated', previousVersion: '0.1.0', installedVersion: readBundle('zentao-cli').version }]);
    expect(readFileSync(custom, 'utf8')).toBe('keep');
    expect(existsSync(join(codex, 'references', 'old.md'))).toBe(false);
    expect(readFileSync(join(codex, 'SKILL.md')).equals(readBundle('zentao-cli').files['SKILL.md'])).toBe(true);
    expect(update('codex', '--yes')[0].status).toBe('current');
    expect(update('cursor', '--check')[0].status).toBe('outdated');
    expect(existsSync(join(codex, '..', 'zentao-tour'))).toBe(false);
    expect(run(['skill', 'update', 'constructor'], { code: 2 }).stderr).toContain('不支持的 agent');
});

test('updates skip newer, edited, deleted, unreadable and conflicting files even with --yes', () => {
    const cases = [
        ['.agents', 'newer'], ['.cursor', 'modified'], ['.claude', 'modified'], ['.gemini', 'invalid'], ['.copilot', 'modified'],
    ];
    const targets = cases.map(([dir], i) => {
        const path = join(home, dir, 'skills', 'zentao-cli');
        installBundle(path, oldBundle(i === 0 ? '9999.0.0' : undefined));
        return path;
    });
    writeFileSync(join(targets[1], 'references', 'old.md'), 'changed');
    rmSync(join(targets[2], 'SKILL.md'));
    writeFileSync(join(targets[3], marker), '{');
    writeFileSync(join(targets[4], 'references', 'writes.md'), 'custom');
    const results = update('--yes');
    expect(results.length).toBe(cases.length);
    for (const [index, path] of targets.entries()) {
        expect(results.find(item => item.path === path)?.status).toBe(cases[index][1] as SkillResult['status']);
    }
    expect(readFileSync(join(targets[1], 'references', 'old.md'), 'utf8')).toBe('changed');
    expect(existsSync(join(targets[2], 'SKILL.md'))).toBe(false);
    expect(readFileSync(join(targets[4], 'references', 'writes.md'), 'utf8')).toBe('custom');
});

test('old installations require a separate opt-in even if automatic updates were requested', () => {
    legacy(codex);
    installBundle(cursor, oldBundle());
    expect(update('--yes')).toMatchObject([{ agent: 'cursor', status: 'updated' }, { agent: 'codex', status: 'unverified' }]);
    expect(existsSync(join(codex, marker))).toBe(false);
    const decline = run(['skill', 'update'], { terminal: true, input: '\n' });
    expect(decline.stderr).toContain('可能覆盖本地修改');
    expect(decline.stdout).toContain('已跳过');
    expect(existsSync(join(codex, marker))).toBe(false);
    expect(run(['version'], { terminal: true }).stderr).toBe('');
    const accept = run(['skill', 'update', 'codex'], { terminal: true, input: 'y\n' });
    expect(accept.stdout).toContain('已更新');
    expect(existsSync(join(codex, marker))).toBe(true);
    expect(update('codex', '--check')[0].status).toBe('current');
});

test('a failed installation reports a local error without changing existing files', () => {
    writeFileSync(join(home, '.agents'), 'occupied');
    const { stderr } = run(['skill', 'install', 'codex', '--format=json'], { code: 1 });
    expect(JSON.parse(stderr).error).toMatchObject({ code: '1014', details: { path: codex } });
    expect(readFileSync(join(home, '.agents'), 'utf8')).toBe('occupied');
});

test('only the named skill front matter can authorize a version comparison', () => {
    const name = 'zentao-cli';
    expect(skillVersion(oldBundle('1.1.0-rc.1').files['SKILL.md'].toString(), name)).toBe('1.1.0-rc.1');
    expect(skillVersion(oldBundle().files['SKILL.md'].toString(), 'other')).toBeUndefined();
    expect(skillVersion('---\nname: zentao-cli\nversion: 1.0.0\n---\nmetadata:\n  version: 0.2.0', name)).toBeUndefined();
    expect(skillVersion('---\nname: zentao-cli\nmetadata:\n  version: invalid\n---\n', name)).toBeUndefined();
});

test('a late edit or failed staging leaves the original directory intact', () => {
    const bundle = readBundle('zentao-cli');
    installBundle(codex, oldBundle());
    const [expected] = update('--check');
    const oldFile = join(codex, 'references', 'old.md');
    writeFileSync(oldFile, 'edited during confirmation');
    expect(installBundle(codex, bundle, expected)).toBe('modified');
    expect(readFileSync(oldFile, 'utf8')).toBe('edited during confirmation');
    writeFileSync(oldFile, 'original');
    const broken = { ...bundle, files: { ...bundle.files, collision: Buffer.from('file'), 'collision/sub': Buffer.from('bad') } };
    expect(() => installBundle(codex, broken, expected)).toThrow('目标文件冲突');
    expect(inspectSkill(codex, bundle)?.status).toBe('outdated');
    expect(readFileSync(oldFile, 'utf8')).toBe('original');
    expect(readdirSync(join(codex, '..'))).toEqual(['zentao-cli']);
});

test('a failed swap restores the original skill or reports its retained backup', () => {
    installBundle(codex, oldBundle());
    writeFileSync(join(codex, 'mine.md'), 'custom');
    for (const rollbackFails of [false, true]) {
        writeFileSync(runner, `
            import fs from 'node:fs';
            import { syncBuiltinESMExports } from 'node:module';
            const rename = fs.renameSync;
            fs.renameSync = (from, to) => {
                if (to === ${JSON.stringify(codex)} && (from.endsWith('next') || ${rollbackFails})) {
                    throw Object.assign(new Error('test swap failure'), { code: 'EACCES' });
                }
                return rename(from, to);
            };
            syncBuiltinESMExports();
            await import(${JSON.stringify(entry)});
        `);
        const { stderr } = run(['skill', 'update', '--yes', '--format=json'], { code: 1 });
        const { code, details } = JSON.parse(stderr).error;
        expect(code).toBe('1014');
        expect(details.systemCode).toBe('EACCES');
        expect(!!details.recovery).toBe(rollbackFails);
        const original = details.recovery ?? codex;
        expect(readFileSync(join(original, 'mine.md'), 'utf8')).toBe('custom');
        expect(inspectSkill(original, readBundle('zentao-cli'))?.status).toBe('outdated');
    }
});

test.skipIf(process.platform === 'win32')('links and unsafe manifest paths cannot redirect writes outside a skill', () => {
    installBundle(codex, oldBundle());
    const other = join(home, 'other');
    mkdirSync(other);
    symlinkSync(other, join(codex, 'assets'));
    expect(update('--yes')[0].status).toBe('modified');
    expect(readdirSync(other)).toEqual([]);
    installBundle(cursor, oldBundle());
    const record = JSON.parse(readFileSync(join(cursor, marker), 'utf8'));
    record.files['../outside'] = record.files['SKILL.md'];
    writeFileSync(join(cursor, marker), JSON.stringify(record));
    expect(update('cursor', '--yes')[0].status).toBe('modified');
});

test('only the first interactive invocation of each CLI release checks installed skills', () => {
    legacy(codex);
    installBundle(cursor, oldBundle());
    const tty = { terminal: true, release: '1.0.1' };
    for (const args of [['version', '--format=json'], ['version', '--no-input'], ['version', '--quiet'],
        ['completion', 'bash'], ['mcp'], ['skill', 'update', '--check']]) {
        expect(run(args, tty).stderr).not.toContain('可更新');
    }
    expect(run(['version'], { release: tty.release }).stderr).not.toContain('可更新');
    expect(existsSync(join(home, 'cache', 'zentao', 'skill-checks'))).toBe(false);
    const first = run(['help'], tty);
    expect(first.stderr).toStartWith('\n发现 2 个已安装的技能可更新');
    expect(first.stdout).not.toContain('可更新');
    expect(run(['version'], tty).stderr).toBe('');
    expect(run(['version'], { ...tty, release: '1.0.2' }).stderr).toContain('zentao skill update');
    expect(run(['version'], tty).stderr).toBe('');
    expect(existsSync(join(codex, marker))).toBe(false);
}, 15000);

test('an empty first check is cached and a read-only cache never blocks a command', () => {
    const tty = { terminal: true };
    expect(run(['version'], tty).stderr).toBe('');
    legacy(codex);
    expect(run(['version'], tty).stderr).toBe('');
    rmSync(join(home, 'cache'), { recursive: true });
    writeFileSync(join(home, 'cache'), 'not a directory');
    expect(run(['version'], tty).stderr).toBe('');
});

test('a profile defaulting to JSON does not trigger or consume an interactive reminder', () => {
    legacy(codex);
    const config = join(home, 'profile.json');
    const server = 'https://test.invalid';
    writeFileSync(config, JSON.stringify({ currentProfile: 'user@' + server, profiles: [{
        server, account: 'user', token: 'mock', loginTime: new Date().toISOString(), config: { defaultOutputFormat: 'json' },
    }] }));
    const args = ['product', 'list', '--config', config];
    const { stdout, stderr } = run(args, { terminal: true });
    expect(JSON.parse(stdout).ok).toBe(true);
    expect(stderr).toBe('');
    expect(run([...args, '--format=table'], { terminal: true }).stderr).toContain('zentao skill update');
});

// Use an isolated executable directory. The mock installer only records its arguments in this test's home.
function mockUpgrade(options: { stale?: boolean; fail?: boolean; interactive?: boolean } = {}) {
    const bin = join(home, 'mock-bin');
    mkdirSync(bin);
    const windows = process.platform === 'win32';
    const script = windows
        ? `@echo off\r\necho %*>"%USERPROFILE%\\installed"\r\nexit /b ${options.fail ? 1 : 0}\r\n`
        : `#!/bin/sh\nprintf '%s' "$*" > "$HOME/installed"\nexit ${options.fail ? 1 : 0}\n`;
    for (const pm of ['npm', 'bun']) writeFileSync(join(bin, pm + (windows ? '.cmd' : '')), script, { mode: 0o755 });
    writeFileSync(runner, `
        import { existsSync } from 'node:fs';
        import { join } from 'node:path';
        import { Readable } from 'node:stream';
        const upgraded = existsSync(join(process.env.HOME, 'installed')) && ${!options.stale};
        globalThis.fetch = async () => Response.json({version: '8.0.0'});
        globalThis.BUILD_VERSION = upgraded ? '8.0.0' : '7.0.0';
        if (upgraded) globalThis.BUILD_SKILL_FILES = {
            'zentao-cli/SKILL.md': Buffer.from('---\\nname: zentao-cli\\nmetadata:\\n  version: 2.4.0\\n---\\nNEW').toString('base64')
        };
        if (${!!options.interactive}) {
            Object.defineProperty(process, 'stdin', { value: Readable.from([Buffer.from('y\\n')]) });
            for (const stream of [process.stdin, process.stdout, process.stderr]) Object.defineProperty(stream, 'isTTY', { value: true });
        }
        await import(${JSON.stringify(entry)});
    `);
}

test('self update hands off to the new CLI and returns one JSON result', () => {
    installBundle(codex, oldBundle());
    legacy(cursor);
    mockUpgrade();
    const { stdout } = run(['self', 'update', '--with-skills', '--yes', '--no-input', '--format=json']);
    expect(readFileSync(join(home, 'installed'), 'utf8')).toContain('zentao-cli@8.0.0');
    expect(JSON.parse(stdout).data).toMatchObject({
        previous: '7.0.0', current: '8.0.0', updated: true,
        skills: [{ status: 'unverified' }, { status: 'updated', bundledVersion: '2.4.0' }],
    });
    expect(readFileSync(join(codex, 'SKILL.md'), 'utf8')).toContain('NEW');
    expect(existsSync(join(cursor, marker))).toBe(false);
}, 15000);

test('plain --yes upgrades only the CLI and --with-skills also works when the CLI is current', () => {
    installBundle(codex, oldBundle());
    mockUpgrade();
    const first = run(['--yes', 'self', 'update', '--format=json']);
    expect(JSON.parse(first.stdout).data).toEqual({ previous: '7.0.0', current: '8.0.0', updated: true });
    expect(readFileSync(join(codex, 'SKILL.md')).equals(oldBundle().files['SKILL.md'])).toBe(true);
    const second = run(['self', 'update', '--with-skills', '--yes', '--format=json']);
    expect(JSON.parse(second.stdout).data).toMatchObject({ updated: false, skills: [{ status: 'updated' }] });
    expect(readFileSync(join(codex, 'SKILL.md'), 'utf8')).toContain('NEW');
});

test('an interactive CLI upgrade offers a second confirmation using the new skill version', () => {
    installBundle(codex, oldBundle());
    mockUpgrade({ interactive: true });
    const result = run(['self', 'update']);
    expect(result.stderr).toContain('是否立即升级');
    expect(result.stderr).toContain('0.1.0 → 2.4.0');
    expect(result.stderr).toContain('是否更新以上技能');
    expect(readFileSync(join(codex, 'SKILL.md'), 'utf8')).toContain('NEW');
});

test('a stale CLI entry after an upgrade never writes its old bundled skills', () => {
    installBundle(codex, oldBundle());
    mockUpgrade({ stale: true });
    const { stderr } = run(['self', 'update', '--yes', '--with-skills', '--quiet', '--format=json'], { code: 1 });
    expect(JSON.parse(stderr).error).toMatchObject({ code: '1014', details: { updated: true, current: '8.0.0' } });
    expect(readFileSync(join(codex, 'SKILL.md'), 'utf8')).not.toContain('NEW');
    expect(inspectSkill(codex, readBundle('zentao-cli'))?.installedVersion).toBe('0.1.0');
});

test('a failed package upgrade leaves installed skills untouched', () => {
    installBundle(codex, oldBundle());
    mockUpgrade({ fail: true });
    const { stderr } = run(['self', 'update', '--yes', '--with-skills'], { code: 1 });
    expect(stderr).toContain('升级失败');
    expect(inspectSkill(codex, readBundle('zentao-cli'))?.installedVersion).toBe('0.1.0');
});
