import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { brandText } from '../brand.js';
import type { GlobalOptions } from '../types/index.js';
import { getCliVersion } from '../utils/version.js';
import { AGENT_NAMES } from './bundle.js';
import { scanSkills } from './installed.js';

export function isInteractive(options: GlobalOptions): boolean {
    return Boolean(options.input !== false && !options.quiet && options.format !== 'json' && options.format !== 'raw'
        && process.stdout.isTTY && process.stderr.isTTY && process.stdin.isTTY);
}

export function recordSkillCheck(): boolean {
    try {
        const xdg = process.env.XDG_CACHE_HOME;
        const root = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.cache');
        const marker = join(root, brandText('zentao'), 'skill-checks', encodeURIComponent(getCliVersion()));
        if (existsSync(marker)) return false;
        mkdirSync(dirname(marker), { recursive: true });
        // Only one concurrent invocation checks this release, even if nothing is installed.
        writeFileSync(marker, '', { flag: 'wx', mode: 0o600 });
        return true;
    } catch { return false; }
}

export function notifySkillUpdates(command: string | undefined, options: GlobalOptions): void {
    if (!isInteractive(options) || !command || ['completion', 'mcp', 'mcp-server', 'add-mcp', 'token', 'skill', 'self'].includes(command)) return;
    if (!recordSkillCheck()) return;
    try {
        const { results } = scanSkills(AGENT_NAMES);
        const count = results.filter(item => item.status === 'outdated' || item.status === 'unverified').length;
        if (count) process.stderr.write(brandText`\n发现 ${count} 个已安装的技能可更新，运行 zentao skill update 即可更新。\n`);
    } catch { /* Cache and skill errors must not affect the original command. */ }
}
