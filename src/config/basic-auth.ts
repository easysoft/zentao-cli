import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { brandText } from '../brand.js';
import { ZentaoError } from '../errors.js';
import type { Profile } from '../types/index.js';

export type BasicProfile = Pick<Profile, 'server' | 'account' | 'basicAuth'>;
export interface BasicAuth { user: string; password: string }

export function matchesBasicSite(site: string): boolean {
    const url = process.env[brandText('ZENTAO_BASIC_URL')];
    if (!url || !site.startsWith('https://')) return false;
    try { return new URL(url).href.replace(/\/+$/, '') === site; }
    catch { return false; }
}

// Do not pass secrets in helper arguments or expose subprocess diagnostics.
function run(file: string, args: string[], input = ''): string {
    try {
        return execFileSync(file, args, {
            input, encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['pipe', 'pipe', 'ignore'],
        }).trim();
    } catch {
        throw new ZentaoError('E1015');
    }
}

function dpapi(operation: 'Protect' | 'Unprotect', input: string) {
    const shell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; " +
        '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); ' +
        '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::' + operation + "($data,$null,'CurrentUser'))";
    return run(shell, ['-NoProfile', '-NonInteractive', '-Command', script], input);
}

const service = 'zentao-cli.http-basic';

function keyring(action: 'store' | 'lookup' | 'clear', id: string, value?: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new ZentaoError('E1015');
    if (process.platform === 'darwin') {
        const security = '/usr/bin/security';
        if (action === 'store') {
            // Only a generated UUID and base64 payload enter the interactive command.
            return run(security, ['-i'], 'add-generic-password -s ' + service + ' -a ' + id + ' -w ' + value + '\n');
        }
        const args = ['-s', service, '-a', id];
        return run(security, action === 'lookup' ? ['find-generic-password', ...args, '-w'] : ['delete-generic-password', ...args]);
    }
    if (process.platform !== 'linux') throw new ZentaoError('E1015');
    const args = ['service', service, 'id', id];
    return run('/usr/bin/secret-tool', action === 'store' ? ['store', '--label=ZenTao HTTP Basic', ...args] : [action, ...args], value);
}

export function protectBasic(profile: BasicProfile, auth: BasicAuth): string {
    const value = Buffer.from(JSON.stringify([profile.server, profile.account, auth.user, auth.password])).toString('base64');
    if (process.platform === 'win32') return 'dpapi:' + dpapi('Protect', value);
    const id = randomUUID();
    const reference = 'keyring:' + id;
    keyring('store', id, value);
    // Interactive security(1) may exit successfully after a failed command.
    try {
        if (process.platform === 'darwin' && keyring('lookup', id) !== value) throw new ZentaoError('E1015');
        return reference;
    } catch (error) {
        forgetBasic(reference, error);
        throw error;
    }
}

export function readBasic(profile: BasicProfile | undefined): BasicAuth {
    const saved = profile?.basicAuth;
    if (!profile || !saved) throw new ZentaoError('E1015');
    try {
        const value = saved.startsWith('dpapi:') && process.platform === 'win32'
            ? dpapi('Unprotect', saved.slice(6))
            : saved.startsWith('keyring:') ? keyring('lookup', saved.slice(8)) : '';
        const [site, account, user, password] = JSON.parse(Buffer.from(value, 'base64').toString());
        if (site === profile.server && account === profile.account && typeof user === 'string' && typeof password === 'string') {
            return { user, password };
        }
    } catch {
        // Never include credentials or the helper's output in an error.
    }
    throw new ZentaoError('E1015');
}

// Cleanup runs after the config transaction. Never report a committed save or removal as failed.
export function forgetBasic(saved?: string, originalError?: unknown) {
    if (!saved?.startsWith('keyring:')) return;
    try { keyring('clear', saved.slice(8)); }
    catch {
        const warning = '未能清理反向代理凭据，请在系统凭据服务中检查 ' + service + ' 记录。';
        if (originalError instanceof ZentaoError) originalError.message += '。' + warning;
        else process.stderr.write(warning + '\n');
    }
}
