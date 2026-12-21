import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { brandText } from '../brand.js';
import { ZentaoError } from '../errors.js';
import { compareSemver, parseSemver } from '../utils/update-notifier.js';
import { AGENT_TARGETS, assertDestination, fileState, readBundle, SKILL_NAMES, skillVersion, writeFiles, type SkillBundle } from './bundle.js';

const manifest = brandText('.zentao-cli-install.json');

export type SkillStatus = 'current' | 'newer' | 'outdated' | 'unverified' | 'modified' | 'invalid' | 'updated' | 'skipped';
export interface SkillResult {
    agent: string;
    skill: string;
    path: string;
    installedVersion: string | null;
    previousVersion?: string;
    bundledVersion: string;
    status: SkillStatus;
}

function digest(data: Buffer): string {
    return createHash('sha256').update(data).digest('hex');
}

function readBaseline(root: string, version: string): string[] | undefined {
    const record = JSON.parse(readFileSync(join(root, manifest), 'utf8'));
    if (record?.version !== version || typeof record.files?.['SKILL.md'] !== 'string') return;
    const paths = Object.keys(record.files);
    for (const path of paths) {
        if (path === manifest || fileState(root, path) !== 'file'
            || digest(readFileSync(join(root, path))) !== record.files[path]) return;
    }
    return paths;
}

interface Inspection {
    installedVersion: string | null;
    status: SkillStatus;
    tracked?: string[];
}

export function inspectSkill(root: string, bundle: SkillBundle): Inspection | undefined {
    let installedVersion: string | null = null;
    try {
        const dir = lstatSync(root, { throwIfNoEntry: false });
        if (!dir) return;
        if (!dir.isDirectory()) return { installedVersion, status: 'invalid' };
        const baseline = fileState(root, manifest);
        const entry = fileState(root, 'SKILL.md');
        if (entry === 'missing' && baseline === 'missing') return;
        if (entry === 'file') installedVersion = skillVersion(readFileSync(join(root, 'SKILL.md'), 'utf8'), bundle.name) ?? null;
        if (!installedVersion) return { installedVersion, status: baseline === 'missing' ? 'invalid' : 'modified' };

        const tracked = baseline === 'file' ? readBaseline(root, installedVersion) : undefined;
        if (baseline !== 'missing' && !tracked) return { installedVersion, status: 'modified' };
        const diff = compareSemver(parseSemver(installedVersion)!, parseSemver(bundle.version)!);
        if (diff >= 0) return { installedVersion, status: diff ? 'newer' : 'current' };
        for (const path of Object.keys(bundle.files)) {
            const state = fileState(root, path);
            if (state === 'conflict' || (state === 'file' && tracked && !tracked.includes(path))) {
                return { installedVersion, status: 'modified' };
            }
        }
        return { installedVersion, status: tracked ? 'outdated' : 'unverified', tracked };
    } catch {
        // A damaged manifest or unreadable local file must never enable an update.
        return { installedVersion, status: 'invalid' };
    }
}

export function scanSkills(agents: string[]) {
    const bundles = new Map<string, SkillBundle>();
    const results: SkillResult[] = [];
    for (const agent of agents) {
        for (const skill of SKILL_NAMES) {
            const path = join(AGENT_TARGETS[agent].dir, skill);
            if (!existsSync(path)) continue;
            const bundle = bundles.get(skill) ?? readBundle(skill);
            bundles.set(skill, bundle);
            const info = inspectSkill(path, bundle);
            if (info) results.push({ agent, skill, path, installedVersion: info.installedVersion, bundledVersion: bundle.version, status: info.status });
        }
    }
    return { bundles, results };
}

// Prepare the replacement beside the original so both renames stay on the same filesystem.
export function installBundle(root: string, bundle: SkillBundle, expected?: SkillResult): SkillStatus {
    let temp: string | undefined;
    let recovery: string | undefined;
    try {
        assertDestination(bundle, root);
        mkdirSync(dirname(root), { recursive: true });
        temp = mkdtempSync(join(dirname(root), '.' + bundle.name + '-'));
        const next = join(temp, 'next');
        const backup = join(temp, 'previous');
        const exists = existsSync(root);
        if (exists) cpSync(root, next, { recursive: true, verbatimSymlinks: true });
        if (expected) {
            // Recheck after confirmation, including changes made while the prompt was open.
            const info = inspectSkill(next, bundle);
            if (!info || info.installedVersion !== expected.installedVersion || info.status !== expected.status
                || !['outdated', 'unverified'].includes(info.status)) return 'modified';
            for (const path of info.tracked ?? []) {
                if (!Object.hasOwn(bundle.files, path)) unlinkSync(join(next, path));
            }
        }
        const files = Object.fromEntries(Object.entries(bundle.files).map(([path, data]) => [path, digest(data)]));
        const record = Buffer.from(JSON.stringify({ version: bundle.version, files }) + '\n');
        writeFiles(next, { ...bundle.files, [manifest]: record });
        if (exists) renameSync(root, backup);
        try {
            renameSync(next, root);
        } catch (error) {
            if (exists) {
                recovery = backup;
                renameSync(backup, root);
                recovery = undefined;
            }
            throw error;
        }
        return 'updated';
    } catch (error) {
        if (error instanceof ZentaoError) throw error;
        const reason = recovery ? `原技能已保存在 ${recovery}` : `无法写入 ${root}，请检查目录权限和磁盘空间`;
        throw new ZentaoError('E1014', { reason }, { path: root, recovery, systemCode: (error as NodeJS.ErrnoException).code });
    } finally {
        if (temp && !recovery) rmSync(temp, { recursive: true, force: true });
    }
}
