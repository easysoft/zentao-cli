import type { ModuleAction } from '../types/index.js';
import { ZentaoError } from '../errors.js';

export function targetId(action: ModuleAction): string | undefined {
    return Object.keys(action.pathParams ?? {}).find(name => name.endsWith('ID') && name !== 'scopeID');
}

export function supportsBatch(action: ModuleAction): boolean {
    // Each space needs its own complete membership and permission lists.
    if (action.path === '/spaces/{spaceID}/members') return false;
    return ['get', 'update', 'delete', 'action'].includes(action.type) && Boolean(targetId(action));
}

/** Validate the entire target set before sending any request. */
export function batchTargets(action: ModuleAction, params: Record<string, unknown>, ids?: string | readonly number[]): number[] | undefined {
    const invalid = (reason: string): never => { throw new ZentaoError('E2009', { option: 'ids', reason }); };
    const key = targetId(action);
    for (const name of ['id', ...Object.keys(action.pathParams ?? {}).filter(name => name.endsWith('ID'))]) {
        if (params[name] !== undefined && (Array.isArray(params[name]) || String(params[name]).includes(','))) {
            invalid(supportsBatch(action) ? '单个目标不接受多个 ID，请使用 --ids' : '此操作只接受单个目标 ID');
        }
    }
    if (params.id !== undefined && !key) invalid('此操作没有对象 ID');
    if (ids === undefined) return;
    if (!supportsBatch(action)) invalid('此操作不支持批量对象操作');
    if (params.id !== undefined || (key && params[key] !== undefined)) invalid('--ids 不能与单个目标同时使用');
    const values = typeof ids === 'string' ? ids.split(',').map(value => /^\d+$/.test(value.trim()) ? Number(value) : NaN) : ids;
    if (!values.length || values.some(value => !Number.isSafeInteger(value) || value < 1)) {
        invalid('每个 ID 必须为正安全整数');
    }
    const targets = [...new Set(values)];
    if (targets.length > 1 && (params.uid !== undefined || (params.data && typeof params.data === 'object' && Object.hasOwn(params.data, 'uid')))) {
        invalid('同一预上传 uid 只能绑定一个对象，请为每个对象分别上传和保存');
    }
    return targets;
}
