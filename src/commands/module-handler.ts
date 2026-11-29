import type { FileWarning } from 'zentao-api';
import type { ZentaoClient } from '../api/index.js';
import type { ModuleDefinition, Profile, ModuleActionName, UserConfig } from '../types/index.js';
import { getAction, getObjectProps } from '../modules/helper.js';
import { executeModuleCommand } from '../modules/executor.js';
import type { ModuleExecutionResult } from '../modules/executor.js';
import { getProfileConfig } from '../config/store.js';
import { formatJson, formatOutput } from '../utils/format.js';
import type { ModuleActionOptions } from '../types/index.js';
import { createInterface } from 'node:readline/promises';
import { renderObject } from '../utils/render.js';
import { fileRecoveryDetails, formatError, ZentaoError } from '../errors.js';
import { commandSignal } from '../utils/lifecycle.js';
import { batchTargets } from '../modules/targets.js';


async function confirmDelete(format: string, count: number, machineReadable = false): Promise<boolean> {
    if (machineReadable || format === 'json' || format === 'raw' || !process.stdin.isTTY || !process.stderr.isTTY) {
        throw new ZentaoError('E2009', {
            option: 'yes',
            reason: '非交互或机器可读模式下删除必须显式传入 --yes',
        });
    }

    const rl = createInterface({ input: process.stdin, output: process.stderr });
    try {
        const answer = await rl.question(`确认删除 ${count} 个对象？(y/n): `, { signal: commandSignal() });
        return answer.toLowerCase() === 'y';
    } finally {
        rl.close();
    }
}

function reportFileWarnings(warnings: FileWarning[], objectID?: number): void {
    for (const warning of warnings) {
        const label = objectID === undefined ? '附件警告' : `对象 ${objectID} 附件警告`;
        console.error(`${label}：${JSON.stringify(warning)}`);
    }
}

function resultMeta(execution: ModuleExecutionResult): Record<string, unknown> | undefined {
    const { meta, fileWarnings, resultObjectType } = execution;
    if (!resultObjectType && !fileWarnings?.length) return meta;
    return { ...meta, ...(resultObjectType && { resultObjectType }), ...(fileWarnings?.length && { fileWarnings }) };
}

function renderModuleExecution(
    execution: ModuleExecutionResult,
    options: ModuleActionOptions,
    config: UserConfig,
): void {
    const format = options.format ?? config.defaultOutputFormat ?? 'markdown';
    if (format !== 'json' && execution.fileWarnings?.length) reportFileWarnings(execution.fileWarnings);

    if (execution.action.path === '/files/{fileID}/read' && format !== 'json') {
        if (format === 'raw') {
            const content = execution.rawResponse;
            process.stdout.write(content instanceof ArrayBuffer ? Buffer.from(content) : String(content));
        } else {
            console.log(execution.data);
        }
        return;
    }

    if (format === 'raw' || format === 'json') {
        const output = formatOutput(execution.data, {
            format,
            isList: execution.isList,
            fields: execution.fields,
            pager: execution.pager,
            meta: resultMeta(execution),
            jsonPretty: config.jsonPretty,
            rawResponse: execution.rawResponse,
        });
        if (output) console.log(output);
        return;
    }

    if (execution.action.type === 'list') {
        const output = formatOutput(execution.data, {
            format,
            isList: true,
            fields: execution.fields,
            pager: execution.pager,
            meta: execution.meta,
            jsonPretty: config.jsonPretty,
        });
        if (output) console.log(output);
        return;
    }

    if (execution.action.type === 'get') {
        const output = renderObject(execution.data as Record<string, unknown>, format, { fields: execution.fields });
        if (output) console.log(output);
        return;
    }

    const output = formatOutput(execution.data, {
        format,
        isList: false,
        fields: execution.fields,
        jsonPretty: config.jsonPretty,
    });
    if (output) console.log(output);
}

interface BatchError {
    recoveryMessage?: string;
    error: {
        code?: string;
        message: string;
        details?: unknown;
    };
}

interface BatchResult {
    ids: number[];
    skipped: number[];
    data: Map<number, { value: unknown; meta?: Record<string, unknown> }>;
    errors: Map<number, BatchError>;
}

function toBatchError(error: unknown): BatchError {
    const normalized = error instanceof Error ? error : new Error(String(error));
    return {
        ...(normalized instanceof ZentaoError && fileRecoveryDetails(normalized.details)
            ? { recoveryMessage: formatError(normalized, 'table') } : {}),
        error: {
            ...(normalized instanceof ZentaoError ? { code: normalized.code, details: normalized.details } : {}),
            message: normalized.message,
        },
    };
}

function renderBatchResult(result: BatchResult, format: string, pretty: boolean, includeData: boolean): string {
    if (format === 'json' || format === 'raw') {
        return formatJson({
            ok: result.errors.size === 0,
            data: result.ids.map(objectID => {
                const item = result.data.get(objectID);
                if (item) {
                    return { objectID, ok: true, data: item.value ?? null, ...(item.meta && { meta: item.meta }) };
                }
                const failure = result.errors.get(objectID);
                return failure ? { objectID, ok: false, error: failure.error } : { objectID, ok: false, skipped: true };
            }),
            meta: { success: result.data.size, failed: result.errors.size, skipped: result.skipped.length },
        }, pretty);
    }

    const lines: string[] = [];
    if (includeData && result.data.size) {
        const rows = Array.from(result.data, ([objectID, { value }]) => (
            value && typeof value === 'object' && !Array.isArray(value)
                ? { ...(value as Record<string, unknown>), objectID }
                : { objectID, value }
        ));
        const dataOutput = formatOutput(rows, { format: 'markdown', isList: true });
        if (dataOutput) lines.push(dataOutput);
    }
    lines.push(
        `操作成功：${result.data.size ? [...result.data.keys()].join(', ') : '无'}`,
        `操作失败：${result.errors.size ? [...result.errors.keys()].join(', ') : '无'}`,
    );
    if (result.skipped.length > 0) {
        lines.push(`已跳过：${result.skipped.join(', ')}`);
    }
    for (const [objectID, item] of result.errors) {
        const code = item.error.code ? `E${item.error.code}: ` : '';
        lines.push(`${objectID}: ${item.recoveryMessage ?? code + item.error.message}`);
    }
    return lines.join('\n');
}

/** 输出模块对应对象的属性定义（与 `zentao <module> props` 对应） */
export function showModuleProps(mod: ModuleDefinition, options: ModuleActionOptions): void {

    const props = getObjectProps(mod.name);
    const format = options.format ?? 'markdown';
    const output = formatOutput(props, { format, isList: false });
    if (output) console.log(output);
}


/**
 * 执行模块级 CRUD 或扩展操作：负责拼路径、分页拉取、客户端过滤/排序、HTML 转 Markdown 及格式化输出。
 */
export async function handleModuleCommand(
    client: ZentaoClient,
    module: ModuleDefinition,
    actionName: ModuleActionName,
    params: Record<string, unknown>,
    profile: Profile,
    options: ModuleActionOptions,
): Promise<void> {
    const config = getProfileConfig(profile);
    const batchFailFast = options.batchFailFast ?? config.batchFailFast ?? false;
    const format = options.format ?? config.defaultOutputFormat ?? 'markdown';

    const action = getAction(module, actionName);
    if (!action) {
        throw new ZentaoError('E2005', { module: module.name });
    }

    const batchIds = batchTargets(action, params, options.ids);
    if (batchIds) {
        if (format === 'raw') throw new ZentaoError('E2009', { option: 'raw/ids', reason: '原始响应不支持批量组合，请使用 json' });
        if (action.type === 'delete' && !options.yes) {
            if (!await confirmDelete(format, batchIds.length, options.machineReadable || options.input === false)) {
                return;
            }
        }

        const result: BatchResult = {
            ids: batchIds,
            skipped: [],
            data: new Map(),
            errors: new Map(),
        };
        for (let index = 0; index < batchIds.length; index++) {
            commandSignal()?.throwIfAborted();
            const id = batchIds[index];
            try {
                const execution = await executeModuleCommand(
                    client,
                    module,
                    actionName,
                    { ...params, id },
                    options,
                    config,
                );
                result.data.set(id, { value: action.type === 'delete' ? null : execution.data, meta: resultMeta(execution) });
                if (format !== 'json' && execution.fileWarnings?.length) reportFileWarnings(execution.fileWarnings, id);
            } catch (error) {
                if (commandSignal()?.aborted && error instanceof ZentaoError && fileRecoveryDetails(error.details)) throw error;
                commandSignal()?.throwIfAborted();
                result.errors.set(id, toBatchError(error));
                if (batchFailFast) {
                    result.skipped = batchIds.slice(index + 1);
                    break;
                }
            }
        }

        console.log(renderBatchResult(result, format, config.jsonPretty ?? false, action.type !== 'delete'));
        if (result.errors.size > 0) {
            process.exitCode = 1;
        }
        return;
    }

    if (action.type === 'delete' && !options.yes) {
        if (!await confirmDelete(format, 1, options.machineReadable || options.input === false)) {
            return;
        }
    }

    const execution = await executeModuleCommand(client, module, actionName, params, options, config);
    renderModuleExecution(execution, options, config);
}
