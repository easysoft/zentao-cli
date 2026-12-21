import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandText } from '../brand.js';
import { ZentaoError } from '../errors.js';
import { parseSemver } from '../utils/update-notifier.js';

declare const BUILD_SKILL_FILES: Record<string, string> | undefined;

export const SKILL_NAMES = [brandText('zentao-cli'), brandText('zentao-tour')];

export const AGENT_TARGETS: Record<string, { label: string; dir: string }> = {
    'claude-code': { label: 'Claude Code', dir: join(homedir(), '.claude', 'skills') },
    'cursor':      { label: 'Cursor',      dir: join(homedir(), '.cursor', 'skills') },
    'cherry-studio': { label: 'Cherry Studio', dir: join(homedir(), '.cherrystudio', 'skills') },
    'codex':       { label: 'Codex',       dir: join(homedir(), '.agents', 'skills') },
    'opencode':    { label: 'OpenCode',    dir: join(homedir(), '.config', 'opencode', 'skills') },
    'vscode':      { label: 'VS Code',     dir: join(homedir(), '.copilot', 'skills') },
    'antigravity': { label: 'Antigravity', dir: join(homedir(), '.gemini', 'antigravity', 'skills') },
    'gemini':      { label: 'Gemini',      dir: join(homedir(), '.gemini', 'skills') },
};

export const AGENT_NAMES = Object.keys(AGENT_TARGETS);

export function resolveAgents(agent: string): string[] {
    const normalized = agent.toLowerCase();
    if (normalized === 'all') return [...AGENT_NAMES];
    if (AGENT_NAMES.includes(normalized)) return [normalized];
    throw new ZentaoError('E2009', { option: 'agent', reason:
        `不支持的 agent: ${agent}\n可用选项: ${AGENT_NAMES.join('、')}、all`,
    });
}

export interface SkillBundle {
    name: string;
    version: string;
    source?: string;
    files: Record<string, Buffer>;
}

// Both shipped skills use a block mapping for metadata. Ignore top-level and body versions.
export function skillVersion(content: string, skill: string): string | undefined {
    const header = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---(?:\n|$)/)?.[1];
    const name = header?.match(/^name:[ \t]*['"]?([\w-]+)['"]?[ \t]*$/m)?.[1];
    const metadata = header?.match(/^metadata:[ \t]*\n((?:[ \t]+[^\n]*\n?)+)/m)?.[1];
    const version = metadata?.match(/^[ \t]+version:[ \t]*['"]?([\w.-]+)['"]?[ \t]*$/m)?.[1];
    return name === skill && version && parseSemver(version) ? version : undefined;
}

function readFiles(root: string, files: Record<string, Buffer>, prefix = ''): void {
    for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
        const path = prefix + entry.name;
        if (entry.isDirectory()) readFiles(root, files, path + '/');
        else if (entry.isFile()) files[path] = readFileSync(join(root, path));
    }
}

export function readBundle(name: string, exporting = false): SkillBundle {
    const files: Record<string, Buffer> = {};
    let source: string | undefined;
    if (typeof BUILD_SKILL_FILES !== 'undefined') {
        for (const [path, data] of Object.entries(BUILD_SKILL_FILES)) {
            if (path.startsWith(name + '/')) files[path.slice(name.length + 1)] = Buffer.from(data, 'base64');
        }
    } else {
        const dir = dirname(fileURLToPath(import.meta.url));
        source = ['..', '../..', '../../..'].map(root => join(dir, root, 'skills', name))
            .find(path => existsSync(join(path, 'SKILL.md')));
        if (source) readFiles(source, files);
    }
    if (!exporting) {
        for (const path of Object.keys(files)) {
            if (path.split('/').at(-1) === '.DS_Store') delete files[path];
        }
    }
    const version = skillVersion(files['SKILL.md']?.toString() ?? '', name);
    if (!version) throw new ZentaoError('E1014', { reason: brandText`内置技能 ${name} 缺失或版本无效，请重新安装 zentao-cli` });
    return { name, version, source, files };
}

export function assertDestination(bundle: SkillBundle, dest: string): void {
    if (bundle.source) {
        const path = relative(bundle.source, dest);
        if (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)) {
            throw new ZentaoError('E1014', { reason: '技能目标路径不能是技能源目录或其子目录: ' + dest });
        }
    }
    const stat = lstatSync(dest, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new ZentaoError('E1014', { reason: '技能目标路径必须是目录: ' + dest });
}

// Manifest paths come from disk. Never follow a link or walk outside the skill.
export function fileState(root: string, path: string): 'missing' | 'file' | 'conflict' {
    const parts = path.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || /[\\:\0]/.test(part))) return 'conflict';
    let current = root;
    for (const [index, part] of parts.entries()) {
        current = join(current, part);
        const entry = lstatSync(current, { throwIfNoEntry: false });
        if (!entry) return 'missing';
        if (index === parts.length - 1) return entry.isFile() ? 'file' : 'conflict';
        if (!entry.isDirectory()) return 'conflict';
    }
    return 'conflict';
}

export function writeFiles(dest: string, files: Record<string, Buffer>): void {
    for (const [path, data] of Object.entries(files)) {
        const target = join(dest, path);
        if (fileState(dest, path) === 'conflict') throw new ZentaoError('E1014', { reason: '目标文件冲突: ' + target });
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, data);
    }
}
