import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installBundle } from '../src/skills/installed.js';

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporaryDir = mkdtempSync(join(tmpdir(), 'zentao-cli-artifacts-'));
const runtimeDir = join(temporaryDir, 'runtime');
const nodeExecutable = process.argv[2] ?? 'node';
const env = {
    ...process.env,
    HOME: temporaryDir,
    USERPROFILE: temporaryDir,
    XDG_CACHE_HOME: join(temporaryDir, 'cache'),
    XDG_CONFIG_HOME: join(temporaryDir, 'config'),
    ZENTAO_URL: '',
    ZENTAO_ACCOUNT: '',
    ZENTAO_PASSWORD: '',
    ZENTAO_TOKEN: '',
};

function run(command: string[], cwd: string, expectedExitCode = 0): string {
    const result = Bun.spawnSync(command, { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    const output = result.stdout.toString() + result.stderr.toString();
    assert.equal(result.exitCode, expectedExitCode, output);
    return output;
}

function listFiles(directory: string): string[] {
    return [...new Bun.Glob('**/*').scanSync({ cwd: directory, onlyFiles: true, dot: true })].sort();
}

try {
    mkdirSync(runtimeDir);
    const configPath = join(temporaryDir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ profiles: [] }));
    const extension = process.platform === 'win32' ? '.exe' : '';
    const native = join(temporaryDir, 'zentao-aot' + extension);
    const bytecode = join(temporaryDir, 'zentao-bytecode' + extension);
    const build = [process.execPath, 'run', 'build:sf', '--'];
    run([...build, '--outfile', native], projectDir);
    run([...build, '--bytecode', '--outfile', bytecode], projectDir);

    const sourceDir = join(projectDir, 'skills');
    // Only files inside skill directories are exported, including their dotfiles.
    const expectedFiles = listFiles(sourceDir).filter(file => dirname(file) !== '.');
    assert.ok(expectedFiles.length > 0);

    for (const [name, command] of [
        ['node', [nodeExecutable, join(projectDir, 'bin', 'zentao.js')]],
        ['aot', [native]],
        ['bytecode', [bytecode]],
    ] as const) {
        env.HOME = env.USERPROFILE = join(temporaryDir, name + '-home');
        mkdirSync(env.HOME);
        const help = run([...command, '--config', configPath, 'help', 'product', 'list', '--format=json'], runtimeDir);
        assert.equal(JSON.parse(help).data.command, 'product list');
        const outputDir = join(temporaryDir, `${name}-skills`);
        run([...command, '--config', configPath, 'skill', 'export', outputDir], runtimeDir);
        assert.deepEqual(listFiles(outputDir), expectedFiles);
        for (const file of expectedFiles) {
            assert.deepEqual(readFileSync(join(outputDir, file)), readFileSync(join(sourceDir, file)), file);
        }

        // Repeated exports replace bundled files without deleting unrelated user files.
        writeFileSync(join(outputDir, expectedFiles[0]), 'outdated');
        writeFileSync(join(outputDir, 'user-note.txt'), 'keep');
        run([...command, '--config', configPath, 'skill', 'export', outputDir], runtimeDir);
        assert.deepEqual(readFileSync(join(outputDir, expectedFiles[0])), readFileSync(join(sourceDir, expectedFiles[0])));
        assert.equal(readFileSync(join(outputDir, 'user-note.txt'), 'utf-8'), 'keep');

        const conflictDir = join(temporaryDir, `${name}-conflict`);
        mkdirSync(conflictDir);
        writeFileSync(join(conflictDir, 'zentao-tour'), 'existing file');
        const error = run([...command, '--config', configPath, 'skill', 'export', conflictDir], runtimeDir, 1);
        assert.match(error, /技能目标路径必须是目录/);
        assert.equal(existsSync(join(conflictDir, 'zentao-cli')), false);
        assert.equal(readFileSync(join(conflictDir, 'zentao-tour'), 'utf-8'), 'existing file');
        const skills = (...args: string[]) => JSON.parse(run([...command, '--config', configPath, 'skill', ...args, '--format=json'], runtimeDir)).data;
        assert.deepEqual(skills('update', '--check'), []);
        const installed = skills('install', 'codex');
        const cli = join(env.HOME, '.agents', 'skills', 'zentao-cli');
        assert.equal(installed[0].path, cli);
        const old = Buffer.from('---\nname: zentao-cli\nmetadata:\n  version: 0.0.1\n---\n');
        const custom = join(cli, 'user-note.txt');
        // Start with only the old tracked file, so the update must supply the binary assets, too.
        rmSync(cli, { recursive: true });
        installBundle(cli, { name: 'zentao-cli', version: '0.0.1', files: { 'SKILL.md': old } });
        writeFileSync(custom, 'keep');
        assert.equal(skills('update', '--check')[0].status, 'outdated');
        assert.deepEqual(readFileSync(join(cli, 'SKILL.md')), old);
        assert.equal(skills('update', 'codex', '--yes')[0].status, 'updated');
        assert.equal(readFileSync(custom, 'utf8'), 'keep');
        for (const file of expectedFiles.filter(file => !file.endsWith('.DS_Store'))) {
            assert.deepEqual(readFileSync(join(cli, '..', file)), readFileSync(join(sourceDir, file)), file);
        }
        assert.deepEqual(skills('update', '--check').map((item: { status: string }) => item.status), ['current', 'current']);
        writeFileSync(join(cli, 'SKILL.md'), 'local edit');
        assert.equal(skills('update', '--yes')[0].status, 'modified');
        assert.equal(readFileSync(join(cli, 'SKILL.md'), 'utf8'), 'local edit');
        console.log(`Verified ${name} skill export, install and update: ${expectedFiles.length} files`);
    }
} finally {
    rmSync(temporaryDir, { recursive: true, force: true });
}
