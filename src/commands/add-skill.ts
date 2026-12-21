import { Command } from 'commander';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { ZentaoError } from '../errors.js';
import { AGENT_NAMES, AGENT_TARGETS, assertDestination, readBundle, resolveAgents, SKILL_NAMES, writeFiles } from '../skills/bundle.js';
import { installBundle, scanSkills, type SkillResult, type SkillStatus } from '../skills/installed.js';
import { isInteractive, recordSkillCheck } from '../skills/notice.js';
import type { GlobalOptions } from '../types/index.js';
import { commandSignal } from '../utils/lifecycle.js';
import { emitResult } from '../utils/output.js';

export { AGENT_NAMES };

async function promptAgentSelection(): Promise<string[]> {
    if (!process.stdin.isTTY || !process.stderr.isTTY) {
        throw new ZentaoError('E2009', { option: 'agent', reason: `未指定 agent，请显式传入: ${AGENT_NAMES.join('|')}|all` });
    }

    const choices = [...AGENT_NAMES, 'all'];
    const labels = [
        ...AGENT_NAMES.map((name) => AGENT_TARGETS[name].label),
        '全部安装',
    ];

    const rl = createInterface({ input: process.stdin, output: process.stderr });

    process.stderr.write('请选择要安装的 AI Agent:\n');
    labels.forEach((label, index) => {
        process.stderr.write(`  ${index + 1}) ${label}\n`);
    });

    try {
        const answer = await rl.question(`请输入编号 (1-${choices.length}): `, { signal: commandSignal() });
        const idx = Number(answer.trim());
        if (!Number.isInteger(idx) || idx < 1 || idx > choices.length) {
            throw new ZentaoError('E2009', { option: 'agent', reason: `无效选择: ${answer || '(empty)'}` });
        }
        const selected = choices[idx - 1];
        return selected === 'all' ? [...AGENT_NAMES] : [selected];
    } finally {
        rl.close();
    }
}

function resolveOutputDir(output: string): string {
    const trimmed = output.trim();
    if (!trimmed) {
        throw new ZentaoError('E1014', { reason: '导出路径不能为空' });
    }

    const expanded = trimmed === '~'
        ? homedir()
        : trimmed.replace(/^~[\\/]/, `${homedir()}/`);
    const outputDir = resolve(expanded);

    if (existsSync(outputDir) && !statSync(outputDir).isDirectory()) {
        throw new ZentaoError('E1014', { reason: `导出路径必须是目录: ${outputDir}` });
    }

    return outputDir;
}

function exportSkills(output: string) {
    const outputDir = resolveOutputDir(output);
    const skills = SKILL_NAMES.map(name => ({ bundle: readBundle(name, true), path: join(outputDir, name) }));
    for (const { bundle, path } of skills) assertDestination(bundle, path);
    for (const { bundle, path } of skills) writeFiles(path, bundle.files);
    return skills.map(({ bundle, path }) => ({ skill: bundle.name, path }));
}

const labels: Record<SkillStatus, string> = {
    current: '已是最新', newer: '本地版本更高', outdated: '可更新', unverified: '无摘要，需手动确认',
    modified: '已手动修改，跳过', invalid: '无法校验，跳过', updated: '已更新', skipped: '已跳过',
};

export function emitSkills(results: SkillResult[], options: GlobalOptions): void {
    if (options.format === 'json') return emitResult(results, options);
    if (!results.length) return console.log('未发现已安装的技能。');
    emitResult(results.map(item => ({
        Agent: AGENT_TARGETS[item.agent].label, 技能: item.skill, 已安装: item.installedVersion ?? '未知',
        内置版本: item.bundledVersion, 状态: labels[item.status],
    })), options);
}

async function confirmSkills(items: SkillResult[], legacy: boolean): Promise<boolean> {
    for (const item of items) {
        process.stderr.write(`  ${AGENT_TARGETS[item.agent].label}  ${item.skill}  ${item.installedVersion} → ${item.bundledVersion}\n`);
    }
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    try {
        const question = legacy ? '这些技能没有安装摘要，更新可能覆盖本地修改。确认更新？[y/N] ' : '是否更新以上技能？[Y/n] ';
        const answer = (await rl.question(question, { signal: commandSignal() })).trim().toLowerCase();
        return answer === 'y' || answer === 'yes' || (!answer && !legacy);
    } finally { rl.close(); }
}

type UpdateOptions = GlobalOptions & { check?: boolean; yes?: boolean };

export async function updateSkills(agent: string, options: UpdateOptions): Promise<SkillResult[]> {
    const { bundles, results } = scanSkills(resolveAgents(agent));
    if (options.check) return results;
    const interactive = isInteractive(options);
    for (const status of ['outdated', 'unverified'] as const) {
        const items = results.filter(item => item.status === status);
        if (!items.length) continue;
        const legacy = status === 'unverified';
        if (legacy && (options.yes || !interactive)) continue;
        if (!options.yes && !interactive) {
            throw new ZentaoError('E2009', { option: 'yes', reason: '非交互模式下更新技能必须显式传入 --yes' });
        }
        const confirmed = options.yes || await confirmSkills(items, legacy);
        for (const item of items) {
            item.status = confirmed ? installBundle(item.path, bundles.get(item.skill)!, item) : 'skipped';
            if (item.status === 'updated') {
                item.previousVersion = item.installedVersion!;
                item.installedVersion = item.bundledVersion;
            }
        }
    }
    if (interactive && !options.yes && agent.toLowerCase() === 'all') recordSkillCheck();
    return results;
}

export function registerAddSkillCommand(program: Command): void {
    const targets = AGENT_NAMES.join('|') + '|all';
    program.command('install').description('安装技能到指定 Agent').argument('[agent]', targets)
        .action(async (agent: string | undefined, _opts, cmd: Command) => {
            const options = cmd.optsWithGlobals();
            if (!agent && options.input === false) throw new ZentaoError('E2009', { option: 'agent', reason: '--no-input 时必须指定安装目标' });
            const agents = agent ? resolveAgents(agent) : await promptAgentSelection();
            const bundles = SKILL_NAMES.map(name => readBundle(name));
            emitResult(agents.flatMap(agent => bundles.map(bundle => {
                const path = join(AGENT_TARGETS[agent].dir, bundle.name);
                installBundle(path, bundle);
                return { skill: bundle.name, agent, path };
            })), options);
        });
    program.command('update').description('用 CLI 内置版本更新已安装的技能').argument('[agent]', targets, 'all')
        .option('--check', '仅检查版本和本地修改')
        .option('-y, --yes', '跳过确认，仅更新有摘要且未修改的技能')
        .action(async (agent: string, _opts, cmd: Command) => {
            const options = cmd.optsWithGlobals();
            emitSkills(await updateSkills(agent, options), options);
        });
    program.command('export').description('导出技能到指定目录').argument('<directory>')
        .action((directory: string, _opts, cmd: Command) => emitResult(exportSkills(directory), cmd.optsWithGlobals()));
}
