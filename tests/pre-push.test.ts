import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('pre-push checks the outgoing main commit once and blocks a failed check', () => {
    const root = mkdtempSync(join(tmpdir(), 'zentao-pre-push-test-'));
    const remote = join(root, 'remote.git');
    const log = join(root, 'checks.log');
    const env = {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
        GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), CHECK_LOG: log,
    };
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }).trim();
    const setCheck = (check: string) => writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture', scripts: { check } }));
    try {
        git('init', '-b', 'topic');
        git('init', '--bare', '-b', 'unused', remote);
        git('config', 'user.name', 'Test');
        git('config', 'user.email', 'test@example.com');
        git('config', 'core.hooksPath', resolve('.githooks'));
        mkdirSync(join(root, 'site'));
        writeFileSync(join(root, 'site/package.json'), '{}');
        setCheck('echo pass >> "$CHECK_LOG"');
        git('add', 'package.json', 'site/package.json');
        git('commit', '-m', 'passing');
        const passing = git('rev-parse', 'HEAD');
        setCheck('echo fail >> "$CHECK_LOG" && exit 1');
        git('commit', '-am', 'failing');

        git('push', remote, 'HEAD:refs/heads/topic', 'HEAD:refs/tags/main');
        git('push', remote, 'HEAD:refs/heads/another', 'HEAD~:refs/heads/main');
        expect(readFileSync(log, 'utf8').trim()).toBe('pass');

        // An uncommitted fix must not let a broken commit through.
        setCheck('echo dirty >> "$CHECK_LOG"');
        expect(() => git('push', remote, 'HEAD:refs/heads/main')).toThrow();
        expect(git('--git-dir', remote, 'rev-parse', 'refs/heads/main')).toBe(passing);
        git('push', remote, ':refs/heads/main');
        expect(readFileSync(log, 'utf8').trim().split(/\r?\n/)).toEqual(['pass', 'fail']);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}, 15000);
