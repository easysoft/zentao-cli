import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { brandText } from '../brand.js';
import { isInteractive } from '../skills/notice.js';
import type { SkillResult } from '../skills/installed.js';
import { emitSkills, updateSkills } from './add-skill.js';
import { commandSignal } from '../utils/lifecycle.js';
import { emitResult } from '../utils/output.js';
import { ZentaoError } from '../errors.js';
import { Command } from 'commander';
import { createInterface } from 'node:readline/promises';
import type { GlobalOptions } from '../types/index.js';
import { getCliVersion } from '../utils/version.js';
import {
    parseSemver,
    compareSemver,
    fetchLatestVersion,
    detectPackageManager,
    buildInstallCommand,
    runInstall,
} from '../utils/update-notifier.js';

async function confirmUpgrade(current: string, latest: string): Promise<boolean> {
    if (!process.stdin.isTTY || !process.stderr.isTTY) {
        throw new ZentaoError('E2009', { option: 'yes', reason: '非交互模式下必须显式确认升级' });
    }

    const rl = createInterface({ input: process.stdin, output: process.stderr });
    try {
        const answer = await rl.question(`发现新版本 ${current} → ${latest}，是否立即升级？[y/N] `, { signal: commandSignal() });
        return answer.trim().toLowerCase() === 'y';
    } finally {
        rl.close();
    }
}

type UpgradeOptions = GlobalOptions & { yes?: boolean; withSkills?: boolean };

// Reopen the installed entry point after npm/Bun replaces it. Never run the old bundle on a path mismatch.
async function updateWithNewCli(version: string, options: UpgradeOptions): Promise<SkillResult[] | undefined> {
    const entry = process.argv[1];
    const signal = commandSignal();
    const run = promisify(execFile);
    try {
        const check = await run(process.execPath, [entry, '-V'], { signal });
        if (check.stdout.trim() !== version) throw new ZentaoError('E1014', { reason: '未找到升级后的 CLI' });
        const args = [entry, 'skill', 'update'];
        if (options.yes) args.push('--yes');
        if (options.quiet) args.push('--quiet');
        if (options.input === false) args.push('--no-input');
        if (options.format === 'json') {
            const { stdout } = await run(process.execPath, [...args, '--format=json'], { signal });
            const result = JSON.parse(stdout);
            if (!result.ok || !Array.isArray(result.data)) throw new ZentaoError('E1014', { reason: '无法读取技能更新结果' });
            return result.data;
        }
        if (options.format) args.push('--format=' + options.format);
        const status = await new Promise<number | null>((resolve, reject) => {
            const child = spawn(process.execPath, args, { stdio: 'inherit', signal });
            child.once('error', reject);
            child.once('close', resolve);
        });
        if (status === 0) return;
    } catch (error) {
        if (signal?.aborted) throw error;
    }
    throw new ZentaoError('E1014', {
        reason: brandText`CLI 已升级到 ${version}，请用新版 CLI 运行 zentao skill update 重试`,
    }, { current: version, updated: true });
}

export function registerUpgradeCommand(program: Command): void {
    program
        .command('update')
        .description('检查并升级 CLI 到最新版本')
        .option('-y, --yes', '跳过确认，直接升级')
        .option('--with-skills', '同时更新已安装的技能')
        .action(async (_opts, command: Command) => {
            const options = command.optsWithGlobals() as UpgradeOptions;
            const currentVersion = getCliVersion();
            if (!options.quiet) process.stderr.write('正在检查最新版本...\n');
            const latestVersion = await fetchLatestVersion(commandSignal(), options.timeout);
            const current = parseSemver(currentVersion);
            const latest = parseSemver(latestVersion);
            if (!current || !latest) {
                throw new Error(`版本号格式无法解析: 当前=${currentVersion}, 最新=${latestVersion}`);
            }

            if (compareSemver(current, latest) >= 0) {
                const skills = options.withSkills ? await updateSkills('all', options) : undefined;
                emitResult({ current: currentVersion, latest: latestVersion, updated: false,
                    ...(skills && options.format === 'json' && { skills }) }, options);
                if (skills && options.format !== 'json') emitSkills(skills, options);
                return;
            }

            if (!options.yes && (options.input === false || (options.withSkills && !isInteractive(options)))) {
                throw new ZentaoError('E2009', { option: 'yes', reason: '非交互模式下必须显式传入 --yes 确认升级' });
            }
            if (!options.yes && !(await confirmUpgrade(currentVersion, latestVersion))) {
                emitResult({ updated: false, cancelled: true }, options);
                return;
            }

            const pm = detectPackageManager();
            const { cmd, args } = buildInstallCommand(pm, latestVersion);
            if (!options.quiet) process.stderr.write(`执行: ${cmd} ${args.join(' ')}\n`);
            const { status } = await runInstall(pm, latestVersion, commandSignal());
            if (status !== 0) throw new Error(`升级失败，请手动运行:\n  ${cmd} ${args.join(' ')}`);

            const result = { previous: currentVersion, current: latestVersion, updated: true };
            if (options.withSkills || (!options.yes && isInteractive(options))) {
                if (!options.quiet) process.stderr.write(`CLI 已升级到 ${latestVersion}。\n`);
                const skills = await updateWithNewCli(latestVersion, options);
                if (skills) return emitResult({ ...result, skills }, options);
            }
            emitResult(result, options);
        });
}
