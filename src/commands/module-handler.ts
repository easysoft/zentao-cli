import type { FileWarning } from 'zentao-api';
import type { ZentaoClient } from '../api/index.js';
import type { ModuleDefinition, Profile, ModuleActionName, UserConfig } from '../types/index.js';
import { getAction, getObjectProps } from '../modules/helper.js';
import { defaultView } from '../modules/cli-input.js';
import { executeModuleCommand } from '../modules/executor.js';
import type { ModuleExecutionResult } from '../modules/executor.js';
import { executeBatch, resultMeta, type BatchResult } from '../modules/batch.js';
import { getProfileConfig } from '../config/store.js';
import { formatJson, formatOutput } from '../utils/format.js';
import type { ModuleActionOptions } from '../types/index.js';
import { createInterface } from 'node:readline/promises';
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

    let output = formatOutput(execution.data, {
        format,
        isList: execution.isList,
        fields: execution.fields,
        pager: execution.pager,
        meta: format === 'json' ? resultMeta(execution) : execution.meta,
        jsonPretty: config.jsonPretty,
        rawResponse: execution.rawResponse,
    });
    if (format === 'markdown' && execution.action.type === 'get') {
        const { outputColor = 'auto' } = options;
        const ansi = outputColor === 'always' || (outputColor === 'auto' && process.stdout.isTTY && process.env.NO_COLOR === undefined);
        if (ansi && typeof Bun !== 'undefined' && typeof Bun.markdown?.ansi === 'function') output = Bun.markdown.ansi(output);
    }
    if (output) console.log(output);
}

function renderBatchResult({ data, meta }: BatchResult<Error>, format: string, pretty: boolean, includeData: boolean): string {
    if (format === 'json' || format === 'raw') {
        return formatJson({
            ok: meta.failed === 0,
            data: data.map(item => {
                if (!('error' in item)) return item;
                const { error } = item;
                return { ...item, error: {
                    ...(error instanceof ZentaoError ? { code: error.code, details: error.details } : {}),
                    message: error.message,
                } };
            }),
            meta,
        }, pretty);
    }

    const lines: string[] = [];
    const successes = data.filter(item => item.ok);
    const failures = data.filter(item => 'error' in item);
    if (includeData && successes.length) {
        const rows = successes.map(({ objectID, data: value }) => (
            value && typeof value === 'object' && !Array.isArray(value)
                ? { ...(value as Record<string, unknown>), objectID }
                : { objectID, value }
        ));
        const dataOutput = formatOutput(rows, { format: 'markdown', isList: true });
        if (dataOutput) lines.push(dataOutput);
    }
    lines.push(
        `操作成功：${successes.map(item => item.objectID).join(', ') || '无'}`,
        `操作失败：${failures.map(item => item.objectID).join(', ') || '无'}`,
    );
    if (meta.skipped) {
        lines.push(`已跳过：${data.filter(item => 'skipped' in item).map(item => item.objectID).join(', ')}`);
    }
    for (const { objectID, error } of failures) {
        const code = error instanceof ZentaoError ? `E${error.code}: ` : '';
        const message = error instanceof ZentaoError && fileRecoveryDetails(error.details) ? formatError(error, 'table') : code + error.message;
        lines.push(`${objectID}: ${message}`);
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

    // Resolve profile preferences only at the CLI boundary, including batch reads.
    options = { ...options, view: options.view ?? defaultView(action, config) };
    const batchIds = batchTargets(action, params, options.ids);
    if (batchIds) {
        if (format === 'raw') throw new ZentaoError('E2009', { option: 'raw/ids', reason: '原始响应不支持批量组合，请使用 json' });
        if (action.type === 'delete' && !options.yes) {
            if (!await confirmDelete(format, batchIds.length, options.machineReadable || options.input === false)) {
                return;
            }
        }

        const result = await executeBatch(batchIds, {
            signal: commandSignal(),
            failFast: batchFailFast,
            execute: async id => {
                const execution = await executeModuleCommand(client, module, actionName, { ...params, id }, options, config);
                if (format !== 'json' && execution.fileWarnings?.length) reportFileWarnings(execution.fileWarnings, id);
                return execution;
            },
            toError: error => error instanceof Error ? error : new Error(String(error)),
        });

        console.log(renderBatchResult(result, format, config.jsonPretty ?? false, action.type !== 'delete'));
        if (result.meta.failed > 0) {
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
