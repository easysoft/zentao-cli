import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

function fixture() {
    root = mkdtempSync(join(tmpdir(), 'zentao-pre-push-test-'));
    const remote = join(root, 'remote.git');
    const log = join(root, 'checks.log');
    const localBin = join(root, 'node_modules', '.bin');
    const env = {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
        PATH: localBin + delimiter + process.env.PATH, WORKTREE_BIN: localBin,
        GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), CHECK_LOG: log,
    };
    const run = (command: string, ...args: string[]) => execFileSync(command, args, { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }).trim();
    const git = (...args: string[]) => run('git', ...args);
    const staged = () => run(process.execPath, '--no-env-file', resolve('scripts/check-snapshot.ts'), '--staged');
    const setCheck = (check: string) => writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', scripts: { check } }));
    git('init', '-b', 'topic');
    git('init', '--bare', '-b', 'unused', remote);
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.com');
    git('config', 'core.hooksPath', resolve('.githooks'));
    mkdirSync(join(root, 'site'));
    writeFileSync(join(root, 'site/package.json'), '{}');
    setCheck('echo pass >> "$CHECK_LOG"');
    git('add', 'package.json', 'site/package.json');
    const push = () => git('push', remote, 'HEAD:refs/heads/main');
    const checks = () => readFileSync(log, 'utf8').trim().split(/\r?\n/);
    const cache = join(root, git('rev-parse', '--git-path', 'zentao-check.json'));
    return { git, staged, setCheck, push, checks, remote, cache, log };
}

test('pre-push checks only the outgoing main tree and blocks failed checks', () => {
    const { git, setCheck, push, checks, remote } = fixture();
    git('commit', '-m', 'passing');
    const passing = git('rev-parse', 'HEAD');
    setCheck('echo fail >> "$CHECK_LOG" && exit 1');
    git('commit', '-am', 'failing');

    git('push', remote, 'HEAD:refs/heads/topic', 'HEAD:refs/tags/main');
    git('push', remote, 'HEAD:refs/heads/another', 'HEAD~:refs/heads/main');
    expect(checks()).toEqual(['pass']);

    // An uncommitted fix must not let a broken commit through.
    setCheck('echo dirty >> "$CHECK_LOG"');
    expect(push).toThrow();
    expect(push).toThrow();
    expect(git('--git-dir', remote, 'rev-parse', 'refs/heads/main')).toBe(passing);
    git('push', remote, ':refs/heads/main');
    expect(checks()).toEqual(['pass', 'fail', 'fail']);
}, 15000);

test('a staged check covers the index and later commits with the same tree, but not new content', () => {
    const { git, setCheck, staged, push, checks, cache } = fixture();
    setCheck('exit 1');
    staged();
    const original = readFileSync(cache, 'utf8');
    git('commit', '-m', 'staged');
    push();
    git('commit', '--allow-empty', '-m', 'same tree');
    push();
    expect(readFileSync(cache, 'utf8')).toBe(original);
    expect(checks()).toEqual(['pass']);

    // Even a documentation-only change must require a fresh full check.
    writeFileSync(join(root, 'README.md'), 'new');
    git('add', 'README.md');
    git('commit', '-m', 'new tree');
    push();
    expect(checks()).toEqual(['pass', 'pass']);
}, 15000);

test('a failed staged recheck invalidates an earlier pass for the same tree', () => {
    const { git, staged, setCheck, push, checks, log } = fixture();
    setCheck('echo run >> "$CHECK_LOG" && test ! -f "$CHECK_LOG.fail"');
    git('add', 'package.json');
    staged();
    git('commit', '-m', 'validated');
    writeFileSync(log + '.fail', '');
    expect(staged).toThrow();
    expect(push).toThrow();
    expect(checks()).toEqual(['run', 'run', 'run']);
}, 15000);

test('pre-push discards expired, invalid and environment-mismatched results', () => {
    const { git, push, checks, cache } = fixture();
    git('commit', '-m', 'first');
    push();
    const original = JSON.parse(readFileSync(cache, 'utf8'));
    const changes = [
        { bun: 'other' }, { node: 'other' }, { platform: 'other' }, { arch: 'other' }, { passed: false },
        { checkedAt: Date.now() - 3600000 }, { checkedAt: Date.now() + 3600000 }, null,
    ];
    for (const [i, change] of changes.entries()) {
        writeFileSync(cache, change ? JSON.stringify({ ...original, ...change }) : '{');
        git('commit', '--allow-empty', '-m', 'same tree');
        push();
        expect(checks()).toHaveLength(i + 2);
    }
}, 30000);

test('a new tree inherits test timings, never a passing result or worktree files', () => {
    const { git, setCheck, push, checks } = fixture();
    const timings = (ms: number) => JSON.stringify({ version: 1, files: { 'tests/example.test.ts': ms } });
    mkdirSync(join(root, '.cache'));
    const timingPath = join(root, '.cache/test-timings.json');
    writeFileSync(timingPath, timings(10));
    setCheck('echo "$ZENTAO_SNAPSHOT $(cat .cache/test-timings.json)" >> "$CHECK_LOG" && echo \'' + timings(20) + '\' > .cache/test-timings.json');
    git('commit', '-am', 'first');
    push();
    writeFileSync(join(root, 'source.ts'), 'changed');
    git('add', 'source.ts');
    git('commit', '-m', 'second');
    push();
    expect(checks()).toEqual(['1 ' + timings(10), '1 ' + timings(20)]);
    expect(readFileSync(timingPath, 'utf8')).toBe(timings(10));
}, 15000);

test('isolated checks ignore malformed timings and the worktree dependency bins', () => {
    const { git, staged, setCheck, cache } = fixture();
    mkdirSync(join(root, '.cache'));
    writeFileSync(join(root, '.cache/test-timings.json'), '{}');
    writeFileSync(join(root, 'probe.js'), `
        if (process.env.PATH.includes(process.env.WORKTREE_BIN)) process.exit(1);
        if (await Bun.file('.cache/test-timings.json').exists()) process.exit(2);
    `);
    setCheck('bun probe.js');
    git('add', 'package.json', 'probe.js');
    staged();
    const record = JSON.parse(readFileSync(cache, 'utf8'));
    record.timings = { version: 1, files: { 'test.ts': -1 } };
    writeFileSync(cache, JSON.stringify(record));
    staged();
    expect(JSON.parse(readFileSync(cache, 'utf8')).passed).toBe(true);
}, 15000);
