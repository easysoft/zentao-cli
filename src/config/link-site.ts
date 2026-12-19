import type { LinkProfile } from 'zentao-api';
import { brandText } from '../brand.js';
import { getEnvCredentials } from '../auth/login.js';
import { ZentaoError } from '../errors.js';
import { findProfileByKey, getCurrentProfile, profileKey } from './store.js';
import type { ClientOptions } from '../api/index.js';

type LocalSite = LinkProfile & Pick<ClientOptions, 'basicProfile'> & { timeout?: number; insecure?: boolean; loginTime?: string; profileKey?: string };

/** Select site metadata without logging in or loading credentials into a client. */
export function findLocalSite(key?: string, purpose: 'discovery' | 'link' = 'discovery'): LocalSite | undefined {
    if (key === undefined) {
        const env = getEnvCredentials();
        if (env.url) return { server: env.url };
        if (purpose === 'discovery' && (env.account || env.token || env.password)) return undefined;
    }

    const profile = key === undefined ? getCurrentProfile() : findProfileByKey(key);
    if (!profile) {
        if (key !== undefined) throw new ZentaoError('E1007');
        return undefined;
    }
    const { server, account, basicAuth } = profile;
    return { server, basicProfile: basicAuth ? { server, account, basicAuth } : undefined,
        profileKey: profileKey(profile.account, profile.server), serverConfig: profile.serverConfig, loginTime: profile.loginTime,
        timeout: profile.config?.timeout, insecure: profile.config?.insecure };
}

export function selectLinkSite(options: { server?: string; profile?: string } = {}): LocalSite {
    if (options.server !== undefined && options.profile !== undefined) {
        throw new ZentaoError('E2009', { option: 'server/profile', reason: '--server 和 --profile 只能指定一个' });
    }
    if (options.server !== undefined) return { server: options.server };
    const site = findLocalSite(options.profile, 'link');
    if (site) return site;
    throw new ZentaoError('E2009', { option: 'server', reason: brandText('请用 --server 或 ZENTAO_URL 指定站点，或选择已保存的配置') });
}
