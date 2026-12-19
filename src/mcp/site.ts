import type { LinkProfile } from 'zentao-api';
import { createClient, type ClientOptions, type ZentaoClient } from '../api/index.js';
import { runPageLink, type PageLinkInput } from '../api/page-links.js';
import { brandText } from '../brand.js';
import { ZentaoError } from '../errors.js';

export type PageLinkHandler = (input: PageLinkInput, signal?: AbortSignal) => ReturnType<typeof runPageLink>;
type Site = LinkProfile & ClientOptions;

/** Discovery and page links share the SDK's anonymous, site-bound config cache. */
export function bindMcpSite(selectSite: (purpose: 'discovery' | 'link') => Site | undefined, options?: ClientOptions) {
    let client: ZentaoClient | undefined;
    let cachedServer: string | undefined;
    let cachedBasic: string | undefined;
    let cachedInsecure: boolean | undefined;
    async function loadConfig(site: Site, signal?: AbortSignal) {
        if (signal?.aborted) throw new ZentaoError('E5003');
        const insecure = options?.insecure ?? site.insecure;
        if (!client || cachedServer !== site.server || cachedInsecure !== insecure || cachedBasic !== site.basicProfile?.basicAuth) {
            client = createClient(site.server, undefined, { insecure, basicProfile: site.basicProfile, actionAssistant: '' });
            cachedBasic = site.basicProfile?.basicAuth;
            cachedServer = site.server;
            cachedInsecure = insecure;
        }
        // A cancelled caller must not abort a shared refresh for other requests.
        const refresh = client.getZentaoConfig({ timeout: options?.timeout ?? site.timeout });
        if (!signal) return refresh;
        let abort!: () => void;
        const cancelled = new Promise<never>((_, reject) => {
            abort = () => reject(new ZentaoError('E5003'));
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
        });
        try { return await Promise.race([refresh, cancelled]); }
        finally { signal.removeEventListener('abort', abort); }
    }
    const pageLink: PageLinkHandler = (input, signal) => {
        if (signal?.aborted) throw new ZentaoError('E5003');
        const site = selectSite('link');
        if (!site) throw new ZentaoError('E2009', { option: 'server', reason: brandText('请用 ZENTAO_URL 指定站点，或选择已保存的配置') });
        return runPageLink(site, input, () => loadConfig(site, signal));
    };
    return {
        pageLink,
        async getVersion(signal?: AbortSignal) {
            const site = selectSite('discovery');
            return site ? (await loadConfig(site, signal)).version : undefined;
        },
    };
}
