import { spawn } from 'node:child_process';
import { brandText } from '../brand.js';
import { fileURLToPath } from 'node:url';

export const PACKAGE_NAME = brandText('zentao-cli');
const REGISTRY_URL = `https://registry.npmjs.org/${PACKAGE_NAME}/latest`;

export interface SemVer {
    major: number;
    minor: number;
    patch: number;
    prerelease: string;
}

export function parseSemver(version: string): SemVer | null {
    const match = version.trim().replace(/^v/, '').match(
        /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/,
    );
    if (!match) return null;
    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
        prerelease: match[4] ?? '',
    };
}

/**
 * 按 semver 2.0 规则比较 prerelease 标识。
 * 以 `.` 切分后，每段：全数字用数值比较，否则用字典序比较；段更短者（全匹配前提下）更小。
 */
function comparePrerelease(a: string, b: string): number {
    const aParts = a.split('.');
    const bParts = b.split('.');
    const len = Math.max(aParts.length, bParts.length);
    for (let i = 0; i < len; i++) {
        const ap = aParts[i];
        const bp = bParts[i];
        if (ap === undefined) return -1;
        if (bp === undefined) return 1;
        const aNum = /^\d+$/.test(ap);
        const bNum = /^\d+$/.test(bp);
        if (aNum && bNum) {
            const na = Number(ap);
            const nb = Number(bp);
            if (na !== nb) return na > nb ? 1 : -1;
        } else if (aNum !== bNum) {
            // 数字段优先级低于字母段
            return aNum ? -1 : 1;
        } else if (ap !== bp) {
            return ap > bp ? 1 : -1;
        }
    }
    return 0;
}

/**
 * 返回值：
 *  1  => a > b（本地版本更新）
 * -1  => a < b（有新版本）
 *  0  => 相同
 */
export function compareSemver(a: SemVer, b: SemVer): number {
    for (const key of ['major', 'minor', 'patch'] as const) {
        if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
    }
    // 无 prerelease > 有 prerelease（正式版 > beta 版）
    if (!a.prerelease && b.prerelease) return 1;
    if (a.prerelease && !b.prerelease) return -1;
    if (a.prerelease === b.prerelease) return 0;
    return comparePrerelease(a.prerelease, b.prerelease);
}

export function isStableVersion(version: string): boolean {
    const semver = parseSemver(version);
    return !!semver && semver.prerelease === '';
}

export async function fetchLatestVersion(signal?: AbortSignal, timeout = 10000): Promise<string> {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const timer = setTimeout(cancel, timeout);
    let response: Response;
    try {
        response = await fetch(REGISTRY_URL, {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
        });
    } catch (err) {
        throw new Error(`无法连接到 npm registry: ${(err as Error).message}`, { cause: err });
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }

    if (!response.ok) {
        throw new Error(`npm registry 返回错误: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as { version?: unknown };
    if (typeof data.version === 'string' && isStableVersion(data.version)) {
        return data.version;
    }
    if (typeof data.version !== 'string') {
        throw new Error('npm registry 返回数据格式异常');
    }

    throw new Error('npm registry 未找到正式版本');
}

export type PackageManager = 'bun' | 'npm';

/**
 * 根据「当前 CLI 实际被加载的路径」判断包管理器，避免"本机装了 bun 就用 bun"的误判。
 * 路径中包含 `.bun` 段视为 bun 安装；否则一律按 npm 处理。
 */
export function detectPackageManager(): PackageManager {
    let installPath: string;
    try {
        installPath = fileURLToPath(import.meta.url);
    } catch {
        installPath = process.argv[1] ?? '';
    }
    const normalized = installPath.replace(/\\/g, '/');
    if (/\/\.bun\/|\/bun\/install\//.test(normalized)) return 'bun';
    return 'npm';
}

export function buildInstallCommand(pm: PackageManager, version = 'latest'): { cmd: string; args: string[] } {
    const packageSpec = `${PACKAGE_NAME}@${version}`;
    if (pm === 'bun') {
        return { cmd: 'bun', args: ['add', '-g', packageSpec] };
    }
    return { cmd: 'npm', args: ['install', '-g', packageSpec] };
}

/**
 * 以 `spawnSync` 在 Windows 兼容地运行 install 命令。
 * Windows 上 `bun`/`npm` 是 `.cmd`，必须通过 shell 才能 spawn。
 */
export async function runInstall(pm: PackageManager, version = 'latest', signal?: AbortSignal): Promise<{ status: number | null; cmd: string; args: string[] }> {
    const { cmd, args } = buildInstallCommand(pm, version);
    const status = await new Promise<number | null>((resolve, reject) => {
        const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', signal });
        child.stdout?.on('data', chunk => process.stderr.write(chunk));
        child.stderr?.on('data', chunk => process.stderr.write(chunk));
        child.once('error', reject); child.once('close', resolve);
    });
    return { status, cmd, args };
}
