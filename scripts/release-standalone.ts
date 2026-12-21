import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, createReadStream, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_MAINSTREAM_TARGETS, archiveName, CHECKSUMS, REPOSITORY, type StandaloneTarget } from './standalone-assets.js';
import { buildCompileOptions, getCurrentPlatformTarget } from './build-options.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const repositoryUrl = `https://github.com/${REPOSITORY}`;

export function parseReleaseArgs(args: string[]) {
    const [tag, publish] = args;
    assert(args.length <= 2 && (publish === undefined || publish === '--publish') &&
        /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag ?? ''),
        'Usage: bun run release:standalone -- vX.Y.Z [--publish]');
    return { tag, publish: !!publish };
}

export function releaseNotes(changes: string, tag: string): string {
    const heading = tag.slice(1) + '\n';
    const notes = changes.replaceAll('\r\n', '\n').split(/^## /m)
        .find(entry => entry.startsWith(heading))?.slice(heading.length).trim();
    assert(notes, `Missing CHANGES.md entry for ${tag}`);
    return notes + '\n';
}

function verifyTag(tag: string, commit: string) {
    const ref = 'refs/tags/' + tag;
    const refs = execFileSync('git', ['ls-remote', '--tags', repositoryUrl, ref, ref + '^{}'], { encoding: 'utf8' });
    const ids = new Map(refs.trim().split('\n').map(line => {
        const [id, name] = line.split('\t');
        return [name, id];
    }));
    assert.equal(ids.get(ref + '^{}') ?? ids.get(ref), commit, `Missing or mismatched ${REPOSITORY} tag ${tag}`);
}

async function sha256(path: string) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex');
}

export function verifyArchitecture(target: StandaloneTarget, description: string) {
    const format = target.startsWith('windows-') ? /PE32\+/ : target.startsWith('darwin-') ? /Mach-O 64-bit/ : /ELF 64-bit/;
    assert.match(description, format, `Wrong executable format for ${target}: ${description}`);
    assert.match(description, target.endsWith('x64') ? /x86[-_]64/ : /arm64|aarch64/i, `Wrong CPU for ${target}: ${description}`);
    if (target.startsWith('linux-')) assert.match(description, /ld-linux-/, 'Expected a glibc executable');
}

function instructions(tag: string, windows: boolean) {
    const binary = windows ? 'zentao.exe' : 'zentao';
    const run = windows ? '.\\zentao.exe' : './zentao';
    return `ZenTao CLI ${tag}

解压后在当前目录打开终端，无需安装 Node.js、Bun 或 npm。
把 ${binary} 所在目录加入 PATH 后，可在任意目录用 zentao 调用，也方便本地 Agent 找到它。

查看版本和帮助、导出内置技能可断网执行。
  ${run} --version
  ${run} --help
  ${run} skill export ./skills

登录和查询需要能访问你的禅道站点。无图形界面时使用 login --no-browser。
  ${run} login
  ${run} product list

升级时下载对应平台的新包，替换 ${binary}。self update 适用于包管理器安装的版本。
历史版本与 SHA256SUMS 校验文件见 ${repositoryUrl}/releases
`;
}

function smokeTest(executable: string, source: string, home: string, tag: string) {
    const run = (...args: string[]) => execFileSync(executable, args, {
        cwd: home, encoding: 'utf8', timeout: 15000,
        env: { HOME: home, PATH: '', ZENTAO_CONFIG_FILE: join(home, 'config.json') },
    });
    assert.equal(run('--version').trim(), tag.slice(1));
    assert.match(run('--help'), /product/);
    run('skill', 'export', 'skills');
    const skills = join(source, 'skills');
    const files = (cwd: string) => [...new Bun.Glob('**/*').scanSync({ cwd, onlyFiles: true, dot: true })].sort();
    const expected = files(skills);
    assert(expected.length > 0, 'Missing bundled skills');
    assert.deepEqual(files(join(home, 'skills')), expected);
    for (const path of expected) {
        assert.deepEqual(readFileSync(join(home, 'skills', path)), readFileSync(join(skills, path)), path);
    }
}

async function buildArchives(source: string, staging: string, tag: string, timestamp: number) {
    const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'zentao-cli');
    assert.equal('v' + pkg.version, tag, 'The tag must match the version in its package.json');
    const notes = releaseNotes(readFileSync(join(source, 'CHANGES.md'), 'utf8'), tag);
    const host = getCurrentPlatformTarget(process);
    assert(ALL_MAINSTREAM_TARGETS.some(target => target === host), 'A native smoke test is required');
    execFileSync(process.execPath, ['install', '--frozen-lockfile', '--ignore-scripts'], { cwd: source, stdio: 'inherit' });
    execFileSync(process.execPath, ['run', 'build:sf:all'], { cwd: source, stdio: 'inherit' });

    const checksums = new Map<string, string>();
    for (const target of ALL_MAINSTREAM_TARGETS) {
        const windows = target.startsWith('windows-');
        const binary = windows ? 'zentao.exe' : 'zentao';
        const archive = archiveName(target);
        const path = join(staging, archive);
        const dir = join(staging, target);
        const extracted = join(dir, 'extracted');
        mkdirSync(extracted, { recursive: true });
        const [build] = buildCompileOptions({ packageName: pkg.name, outdir: join(source, 'release'), targets: [target] });
        const program = join(dir, binary);
        copyFileSync(build.outfile, program);
        // Bun can leave its original, now invalid, vendor signature on Intel cross-builds.
        if (process.platform === 'darwin' && target === 'darwin-x64' &&
            spawnSync('codesign', ['-d', program]).status === 0 &&
            spawnSync('codesign', ['--verify', program]).status !== 0) {
            execFileSync('codesign', ['--remove-signature', program]);
        }
        chmodSync(program, 0o755);
        copyFileSync(join(source, 'LICENSE'), join(dir, 'LICENSE'));
        writeFileSync(join(dir, 'README.txt'), instructions(tag, windows));
        const files = [binary, 'README.txt', 'LICENSE'];
        // Stable modification times allow a partial draft to be retried.
        for (const file of files) utimesSync(join(dir, file), timestamp, timestamp);
        const options = { cwd: dir, env: { ...process.env, COPYFILE_DISABLE: '1', TZ: 'UTC' } };
        if (windows) {
            execFileSync('zip', ['-q', '-X', path, ...files], options);
        } else {
            // Avoid storing the build user's identity, macOS xattrs or the current gzip timestamp.
            const owner = process.platform === 'darwin'
                ? ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root']
                : ['--owner=0', '--group=0'];
            const tar = path.slice(0, -3);
            execFileSync('tar', ['--format=ustar', ...owner, '-cf', tar, ...files], options);
            execFileSync('gzip', ['-n', tar], options);
        }
        if (windows) execFileSync('unzip', ['-q', path, '-d', extracted]);
        else execFileSync('tar', ['-xzf', path, '-C', extracted]);
        assert.deepEqual(readdirSync(extracted).sort(), files.sort());
        for (const file of files) assert.equal(await sha256(join(extracted, file)), await sha256(join(dir, file)), file);
        const executable = join(extracted, binary);
        if (!windows) assert(statSync(executable).mode & 0o111, `Missing executable bit for ${target}`);
        verifyArchitecture(target, execFileSync('file', ['-b', executable], { encoding: 'utf8' }));
        if (target === host) smokeTest(executable, source, extracted, tag);
        checksums.set(archive, await sha256(path));
        console.log(`Verified ${archive}${target === host ? ' (native smoke test passed)' : ''}`);
    }
    writeFileSync(join(staging, CHECKSUMS), [...checksums].map(([file, hash]) => `${hash}  ${file}\n`).join(''));
    checksums.set(CHECKSUMS, await sha256(join(staging, CHECKSUMS)));
    return { notes, checksums };
}

interface Release {
    id: number;
    body: string;
    draft: boolean;
    prerelease: boolean;
    tag_name: string;
    assets: { name: string; state: string; digest: string }[];
}

export function missingAssets(release: Release, tag: string, checksums: Map<string, string>) {
    assert(release.draft && !release.prerelease && release.tag_name === tag, `Expected a draft for ${tag}`);
    const remaining = new Set(checksums.keys());
    for (const asset of release.assets) {
        assert(remaining.delete(asset.name), `Unexpected draft asset: ${asset.name}`);
        assert.equal(asset.state, 'uploaded', `Incomplete draft asset: ${asset.name}`);
        assert.equal(asset.digest, 'sha256:' + checksums.get(asset.name), `Draft checksum mismatch: ${asset.name}`);
    }
    return [...remaining];
}

function publishRelease(tag: string, commit: string, staging: string, notes: string, checksums: Map<string, string>) {
    const gh = (...args: string[]) => execFileSync('gh', args, { encoding: 'utf8', cwd: staging, stdio: ['ignore', 'pipe', 'inherit'] }).trim();
    const releases = `repos/${REPOSITORY}/releases`;
    const body = '离线版自带运行环境，支持 Windows x64、macOS（Apple Silicon 和 Intel）及 Linux glibc（x64 和 ARM64）。'
        + '解压后将可执行文件所在目录加入 `PATH`，运行 `zentao login` 登录禅道。\n\n' + notes;
    const findRelease = (): Release | undefined => {
        // The authenticated collection includes unpublished drafts.
        const match = gh('api', '--paginate', releases + '?per_page=100', '--jq', `.[] | select(.tag_name == "${tag}")`);
        return match ? JSON.parse(match) : undefined;
    };
    verifyTag(tag, commit);
    let release = findRelease();
    if (!release) {
        writeFileSync(join(staging, 'notes.md'), body);
        gh('release', 'create', tag, '--repo', REPOSITORY, '--verify-tag', '--draft', '--title', `ZenTao CLI ${tag}`, '--notes-file', 'notes.md');
        release = findRelease();
    }
    assert(release, `Cannot locate the draft for ${tag}`);
    const missing = missingAssets(release, tag, checksums);
    assert.equal(release.body?.replaceAll('\r\n', '\n').trim(), body.trim(), 'Different release notes, leaving the draft untouched');
    for (const name of missing) {
        console.log(`Uploading ${name}`);
        gh('release', 'upload', tag, name, '--repo', REPOSITORY);
    }
    const draft = JSON.parse(gh('api', `${releases}/${release.id}`));
    assert.deepEqual(missingAssets(draft, tag, checksums), [], 'Incomplete release, leaving as draft');
    verifyTag(tag, commit);
    gh('api', '--method', 'PATCH', `${releases}/${release.id}`, '--field', 'draft=false', '--silent');
    console.log(`Published ${repositoryUrl}/releases/tag/${tag}`);
}

async function main() {
    const { tag, publish } = parseReleaseArgs(process.argv.slice(2));
    const commit = execFileSync('git', ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], { cwd: project, encoding: 'utf8' }).trim();
    verifyTag(tag, commit);
    console.log(`Building ${REPOSITORY} ${tag} at ${commit} with Bun ${Bun.version}`);
    const staging = mkdtempSync(join(tmpdir(), 'zentao-standalone-'));
    try {
        const source = join(staging, 'source');
        mkdirSync(source);
        execFileSync('git', ['archive', '--format=tar', '--output', join(staging, 'source.tar'), commit], { cwd: project });
        execFileSync('tar', ['-xf', join(staging, 'source.tar'), '-C', source]);
        const timestamp = Number(execFileSync('git', ['show', '-s', '--format=%ct', commit], { cwd: project, encoding: 'utf8' }));
        const { notes, checksums } = await buildArchives(source, staging, tag, timestamp);
        const output = join(project, 'release', 'standalone', tag);
        mkdirSync(output, { recursive: true });
        for (const name of checksums.keys()) copyFileSync(join(staging, name), join(output, name));
        console.log(`Verified files: ${output}`);
        if (publish) publishRelease(tag, commit, staging, notes, checksums);
    } finally {
        rmSync(staging, { recursive: true, force: true });
    }
}

if (import.meta.main) await main();
