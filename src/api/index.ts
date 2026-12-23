import { getGlobalOptions, ZentaoClient, ZentaoError as SdkZentaoError, type ActionAssistant, type ClientRequestOptions } from 'zentao-api';
import { brandText } from '../brand.js';
import { matchesBasicSite, readBasic, type BasicAuth, type BasicProfile } from '../config/basic-auth.js';
import { resolveAssistant } from './assistant.js';
import { mapSdkError, ZentaoError } from '../errors.js';
import type { ServerConfig } from '../types/index.js';

export { ZentaoClient };

function basicHeader({ user, password }: Partial<BasicAuth>, option: string): string {
    if (!user || user.includes(':') || !password) {
        throw new ZentaoError('E2009', { option, reason: '请同时提供代理用户名和密码，用户名不能包含冒号' });
    }
    return 'Basic ' + Buffer.from(user + ':' + password).toString('base64');
}

function verifiedHttps(site: string, insecure?: boolean) {
    return site.startsWith('https://') && !insecure && !getGlobalOptions().insecure && process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0';
}

class CliClient extends ZentaoClient {
    #authorization?: string;
    #basicProfile?: BasicProfile;

    constructor(server: string, token?: string, options: ClientOptions = {}) {
        super({
            baseUrl: server, token, insecure: options.insecure, timeout: options.timeout,
            actionAssistant: options.actionAssistant ?? resolveAssistant(),
        });
        const { basicAuth, basicProfile } = options;
        const saved = basicProfile?.server === server && basicProfile.basicAuth ? basicProfile : undefined;
        if (!basicAuth && !saved && !matchesBasicSite(this.siteUrl)) return;
        if (!verifiedHttps(this.siteUrl, options.insecure)) {
            if (!basicAuth && !saved) return;
            throw new ZentaoError('E2009', { option: '--basic-user', reason: '代理认证要求使用 HTTPS 并开启证书校验' });
        }
        if (basicAuth) this.#authorization = basicHeader(basicAuth, '--basic-user / --basic-password');
        else if (saved) this.#basicProfile = { server, account: saved.account, basicAuth: saved.basicAuth };
        else this.#authorization = basicHeader({
            user: process.env[brandText('ZENTAO_BASIC_USER')],
            password: process.env[brandText('ZENTAO_BASIC_PASSWORD')],
        }, brandText('ZENTAO_BASIC_USER / ZENTAO_BASIC_PASSWORD'));
    }

    // SDK login, site discovery, file requests and authenticated API calls all use this transport.
    override async fetch(url: string, options: ClientRequestOptions, token?: string, init?: Pick<RequestInit, 'cache' | 'credentials'>) {
        if ((!this.#authorization && !this.#basicProfile) || !verifiedHttps(this.siteUrl, options.insecure)) {
            return super.fetch(url, options, token, init);
        }
        const target = new URL(url);
        const path = target.origin + target.pathname;
        const headers = new Headers(options.headers);
        if (headers.has('Authorization') || (path !== this.siteUrl && !path.startsWith(this.siteUrl + '/'))) {
            return super.fetch(url, options, token, init);
        }

        // A cache hit for help or completion should never unlock the system keyring.
        this.#authorization ??= basicHeader(readBasic(this.#basicProfile), '--basic-user / --basic-password');
        headers.set('Authorization', this.#authorization);
        try {
            return await super.fetch(url, { ...options, headers }, token, init);
        } catch (error) {
            // A token-free request cannot have failed because the ZenTao token expired.
            if (!token && error instanceof SdkZentaoError && error.code === 'E_HTTP_ERROR' && error.params.status === 401) {
                throw new ZentaoError('E1016');
            }
            throw error;
        }
    }

    override async request<T = unknown>(path: string, options: ClientRequestOptions = {}): Promise<T> {
        const data = await super.request<T>(path, options);
        // The SDK falls back to text for invalid JSON and treats scalar results as successful.
        if (typeof data !== 'string' || (options.responseType ?? 'auto') !== 'auto') return data;
        // Login checks the response separately and must not echo upstream error pages.
        if (path === '/users/login') return data;

        const line = data.slice(0, 512).replace(/<[^>]+>/g, '').trimStart().split(/[\r\n]/, 1)[0];
        if (/^(?:PHP\s+)?Fatal error\s*:/i.test(line)) {
            // A crash can follow a committed write. A transport error keeps the SDK outcome unknown.
            const status = '2xx';
            throw new SdkZentaoError('E_HTTP_ERROR', { status, statusText: 'PHP Fatal error' }, {
                url: path, status, body: line,
            });
        }
        return data;
    }
}

/** 创建 {@link ZentaoClient} 时的可选行为（TLS、超时等） */
export interface ClientOptions {
    basicAuth?: BasicAuth;
    basicProfile?: BasicProfile;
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
    return new CliClient(serverUrl, token, options);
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
