import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import Configstore from 'configstore';
import { getModuleNames } from 'zentao-api';
import { createClient } from '../api/index.js';
import { brandText } from '../brand.js';
import { findLocalSite } from '../config/link-site.js';
import { getConfigPath } from '../config/store.js';
import { mapSdkError, ZentaoError } from '../errors.js';
import type { GlobalOptions } from '../types/index.js';
import { commandSignal } from '../utils/lifecycle.js';

// Match the SDK's freshness window across short-lived CLI processes.
function isRecent(timestamp: unknown, maxAge = 24 * 60 * 60 * 1000) {
    if (typeof timestamp !== 'number') return false;
    const age = Date.now() - timestamp;
    return age >= 0 && age <= maxAge;
}

function versionCache(siteUrl: string, insecure: boolean) {
    const xdg = process.env.XDG_CACHE_HOME;
    const root = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.cache');
    // One atomic file per installation. Keep site URLs and credentials out of the cache.
    const key = createHash('sha256').update(JSON.stringify([getConfigPath(), siteUrl, insecure])).digest('hex');
    const configPath = join(root, brandText('zentao'), 'versions', key + '.json');
    return new Configstore(brandText('zentao-cli'), undefined, { configPath, clearInvalidConfig: false });
}

function readVersion(cache: Configstore) {
    try {
        const { version, fetchedAt, failedAt } = cache.all;
        if (typeof version !== 'string' || typeof fetchedAt !== 'number' || fetchedAt > Date.now()) return { failedAt };
        // Let the SDK validate on-disk versions before using them to register commands.
        getModuleNames({ version });
        return { version, fetchedAt, failedAt };
    } catch { return {}; }
}

function recordLookup(cache: Configstore, version?: string) {
    try {
        // Failed attempts must not extend the lifetime of the last good version.
        if (version) cache.all = { version, fetchedAt: Date.now() };
        else cache.set('failedAt', Date.now());
    } catch { /* Discovery also works with a read-only cache. */ }
}

/** Version hints for CLI help and completion only. Business calls verify the live site. */
export async function discoveryVersion(options: GlobalOptions, completing: boolean) {
    let site: ReturnType<typeof findLocalSite>;
    try { site = findLocalSite(options.profile); }
    catch (error) {
        // Keep help usable for repairing a malformed default configuration.
        if (!options.profile && error instanceof ZentaoError && error.code === '1005') return undefined;
        throw error;
    }
    if (!site) return undefined;
    const saved = site.serverConfig?.version;
    const loginTime = Date.parse(site.loginTime ?? '');
    if (saved && isRecent(loginTime)) return saved;

    const insecure = options.insecure ?? site.insecure ?? false;
    const client = createClient(site.server, undefined, {
        basicProfile: site.basicProfile,
        timeout: options.timeout ?? site.timeout ?? 500, insecure, actionAssistant: '',
    });
    const cache = versionCache(client.siteUrl, insecure);
    const cached = readVersion(cache);
    if (cached.version && isRecent(cached.fetchedAt)) return cached.version;
    const fallback = saved && loginTime > (cached.fetchedAt ?? 0) ? saved : cached.version ?? saved;
    // Repeated Tab presses should not each wait for a dead site. Help can always retry.
    const throttleRetries = completing && options.timeout === undefined;
    if (throttleRetries && isRecent(cached.failedAt, 5000)) return fallback;

    try {
        const { version } = await client.getZentaoConfig({ signal: commandSignal() });
        recordLookup(cache, version);
        return version;
    } catch (error) {
        const mapped = mapSdkError(error);
        if (!commandSignal()?.aborted && mapped instanceof ZentaoError && ['1002', '5001', '5002'].includes(mapped.code)) {
            if (throttleRetries) recordLookup(cache);
            return fallback;
        }
        throw mapped;
    }
}
