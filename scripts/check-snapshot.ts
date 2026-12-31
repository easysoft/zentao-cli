import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

// Bun prepends the caller's dependency bins when running a package script.
const env: NodeJS.ProcessEnv = { ...process.env, ZENTAO_SNAPSHOT: '1' };
env.PATH = env.PATH?.split(delimiter).filter(path => !/(^|[/\\])node_modules[/\\]\.bin[/\\]?$/i.test(path)).join(delimiter);
const git = (...args: string[]) => execFileSync('git', args, { env, encoding: 'utf8' }).trim();
const revision = process.argv[2];
const staged = revision === '--staged';
const tree = staged ? git('write-tree') : git('rev-parse', '--verify', revision + '^{tree}');
const cachePath = git('rev-parse', '--git-path', 'zentao-check.json');
const identity = {
    tree, bun: Bun.version, node: execFileSync('node', ['--version'], { env, encoding: 'utf8' }).trim(),
    platform: process.platform, arch: process.arch,
};
const maxAge = 60 * 60 * 1000;

function readJson(path: string): Record<string, unknown> | undefined {
    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
        return undefined;
    }
}

function validTimings(value: unknown) {
    const data = value as { version?: number; files?: Record<string, number> } | undefined;
    return data?.version === 1 && data.files && typeof data.files === 'object' && !Array.isArray(data.files) &&
        Object.values(data.files).every(ms => Number.isSafeInteger(ms) && ms >= 0);
}

const cached = readJson(cachePath);
const age = typeof cached?.checkedAt === 'number' ? Date.now() - cached.checkedAt : NaN;
if (!staged && cached?.passed === true && age >= 0 && age < maxAge &&
    Object.entries(identity).every(([key, value]) => cached[key] === value)) {
    console.log(`推送到 main 的提交 ${revision} 复用已通过的完整检查（${Math.floor(age / 1000)} 秒前）。`);
    process.exit(0);
}

// A fresh staged check supersedes any earlier success, even if this run fails.
if (cached?.tree === tree) rmSync(cachePath, { force: true });
console.log(staged ? `正在检查暂存区文件树 ${tree}` : `正在检查推送到 main 的提交 ${revision}`);
const snapshot = mkdtempSync(join(tmpdir(), 'zentao-check-'));
const timingsPath = join('.cache', 'test-timings.json');
const timings = [cached?.timings, readJson(timingsPath)].find(validTimings);
try {
    const archive = join(snapshot, 'source.tar');
    git('archive', '--format=tar', '--output=' + archive, tree);
    for (const key of git('rev-parse', '--local-env-vars').split('\n')) delete env[key];
    execFileSync('tar', ['-xf', 'source.tar'], { cwd: snapshot, env });
    rmSync(archive);
    if (timings) {
        mkdirSync(join(snapshot, '.cache'), { recursive: true });
        writeFileSync(join(snapshot, timingsPath), JSON.stringify(timings));
    }
    for (const cwd of [snapshot, join(snapshot, 'site')]) {
        execFileSync(process.execPath, ['install', '--frozen-lockfile', '--ignore-scripts'], { cwd, env, stdio: 'inherit' });
    }
    execFileSync(process.execPath, ['run', 'check'], { cwd: snapshot, env, stdio: 'inherit' });

    // Keep the result local to this worktree and publish it only after every step passes.
    const result = { ...identity, passed: true, checkedAt: Date.now(), timings: readJson(join(snapshot, timingsPath)) };
    const pending = cachePath + '.' + process.pid;
    writeFileSync(pending, JSON.stringify(result));
    renameSync(pending, cachePath);
} finally {
    rmSync(snapshot, { recursive: true, force: true });
}
