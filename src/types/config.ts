import type { ServerConfig } from 'zentao-api';
import type { UserConfig } from '../config/defaults.js';

export type { FieldView, OutputFormat, UserConfig } from '../config/defaults.js';

export type { ServerConfig };

/**
 * 用户配置（Profile），对应一个禅道服务上的一个账号。
 * Stored in the profiles array of the selected config file.
 */
export interface Profile {
    /** OS-protected HTTP Basic credentials, bound to this site and account. */
    basicAuth?: string;
    /** 禅道服务地址，例如 https://zentao.example.com */
    server: string;
    /** 登录账号 */
    account: string;
    /** API Token，通过登录接口获取 */
    token: string;
    /** 登录后获取的用户详情 */
    user?: Record<string, unknown>;
    /** 登录时间 (ISO 8601) */
    loginTime?: string;
    /** 最后一次使用时间 (ISO 8601) */
    lastUsedTime?: string;
    /** 该 Profile 的用户配置 */
    config?: UserConfig;
    /** 禅道服务端配置 */
    serverConfig?: ServerConfig;
}

/** Top-level data in the selected config file. */
export interface ConfigData {
    /** 当前使用的 Profile 标识，格式为 account@server */
    currentProfile?: string;
    /** 所有已登录的用户配置列表 */
    profiles?: Profile[];
}
