import { getGlobalOptions, ZentaoClient, type ActionAssistant } from 'zentao-api';
import { brandText } from '../brand.js';
import { resolveAssistant } from './assistant.js';
import { mapSdkError, ZentaoError } from '../errors.js';
import { readBasic, type BasicAuth } from '../config/basic-auth.js';
import type { Profile, ServerConfig } from '../types/index.js';

export { ZentaoClient };

/** 创建 {@link ZentaoClient} 时的可选行为（TLS、超时等） */
export interface ClientOptions {
    basicAuth?: BasicAuth;
    basicProfile?: Pick<Profile, 'server' | 'account' | 'basicAuth'>;
    /** Runtime-only operation attribution; an empty string disables the header. */
    actionAssistant?: ActionAssistant;
    /** 为 true 时跳过 TLS 证书校验（仅 Node.js 运行时支持） */
    insecure?: boolean;
    /** 默认请求超时（毫秒） */
    timeout?: number;
}

/**
 * 以旧版 `(serverUrl, token, options)` 的位置参数语义创建 SDK 客户端。
 * 内部映射到 `zentao-api` 的对象参数构造器，便于沿用 CLI 既有调用点。
 */
export function createClient(serverUrl: string, token?: string, options?: ClientOptions): ZentaoClient {
    const client = new ZentaoClient({
        baseUrl: serverUrl,
        token,
        insecure: options?.insecure,
        timeout: options?.timeout,
        actionAssistant: options?.actionAssistant ?? resolveAssistant(),
    });

    // Pin credentials independently of the active profile or MCP caller.
    const site = client.siteUrl;
    const saved = options?.basicProfile;
    const explicit = options?.basicAuth ?? (saved?.server === serverUrl ? readBasic(saved) : undefined);
    if (explicit && (!site.startsWith('https://') || options?.insecure || getGlobalOptions().insecure)) {
        throw new ZentaoError('E2009', { option: '--basic-user', reason: '网页认证需要启用证书校验的 HTTPS 站点' });
    }
    if (!explicit && (!site.startsWith('https://') || site !== process.env[brandText('ZENTAO_BASIC_URL')]?.replace(/\/+$/, ''))) return client;
    const user = explicit?.user ?? process.env[brandText('ZENTAO_BASIC_USER')];
    const password = explicit?.password ?? process.env[brandText('ZENTAO_BASIC_PASSWORD')];
    if (!user || user.includes(':') || !password) {
        throw new ZentaoError('E2009', {
            option: explicit ? '--basic-user / --basic-password' : brandText('ZENTAO_BASIC_USER / ZENTAO_BASIC_PASSWORD'),
            reason: '请同时提供网页认证用户名和密码，用户名不能包含冒号',
        });
    }

    // Both API calls and token-free configuration requests use SDK fetch.
    const send = client.fetch.bind(client);
    client.fetch = (url, request, token, init) => {
        const insecure = request.insecure ?? getGlobalOptions().insecure ?? options?.insecure;
        const headers = new Headers(request.headers);
        if (!insecure && new URL(url).href.startsWith(site + '/') && !headers.has('Authorization')) {
            headers.set('Authorization', 'Basic ' + Buffer.from(user + ':' + password).toString('base64'));
            return send(url, { ...request, headers }, token, init);
        }
        return send(url, request, token, init);
    };
    return client;
}

/** Bind cancellation to one SDK call without changing a shared client's state. */
export function withRequestSignal(client: ZentaoClient, signal?: AbortSignal): ZentaoClient {
    if (!signal) return client;
    const optionsWithSignal = <T extends object>(options: T): T & { signal: AbortSignal } => {
        const selected = ('signal' in options ? options.signal as AbortSignal | undefined : undefined) ?? signal;
        if (selected.aborted) throw new ZentaoError('E5003');
        return { ...options, signal: selected };
    };
    const transport = {
        request: ((path: string, options = {}) => client.request(path, optionsWithSignal(options))) as ZentaoClient['request'],
        fetch: (url, options, token, fetchOptions) => client.fetch(url, optionsWithSignal(options), token, fetchOptions),
        getZentaoConfig: (options = {}) => client.getZentaoConfig(optionsWithSignal(options)),
    } satisfies Pick<ZentaoClient, 'request' | 'fetch' | 'getZentaoConfig'>;
    // SDK file batches and login must read and update the same session used by the transport.
    return new Proxy(client, {
        get(target, key, receiver) {
            return Object.hasOwn(transport, key) ? Reflect.get(transport, key) : Reflect.get(target, key, receiver);
        },
    });
}

/**
 * 获取禅道服务端配置。
 *
 * Reuse the SDK's token-free config request and 24-hour in-memory cache.
 */
export async function getServerConfig(client: ZentaoClient): Promise<ServerConfig> {
    try {
        return await client.getZentaoConfig();
    } catch (error) {
        throw mapSdkError(error);
    }
}
