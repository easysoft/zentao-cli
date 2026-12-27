import { isDeepStrictEqual } from 'node:util';
import { DEFAULT_CONFIG } from '../config/defaults.js';
import type { ModuleAction, ModuleActionOptions, ModuleActionParam, ModuleDefinition } from '../types/index.js';
import { ZentaoError } from '../errors.js';
import { resolveData } from '../utils/stdin.js';
import { getMarkdownRenderer } from '../utils/markdown.js';
import { normalizeActionParams } from './params.js';
import { actionContract, paginationFields } from './contract.js';
import { getViewFields } from './helper.js';
import { batchTargets } from './targets.js';
import { isFileGid, validateAllPages, type ValueSchema } from './validation.js';
import { supportsFileUrl } from './file-url.js';

function invalid(option: string, reason: string): never { throw new ZentaoError('E2009', { option, reason }); }

export type CliValueSchema = ValueSchema & { name?: string };
export const scopeNames = ['product', 'project', 'execution'] as const;

const defaultFileExtra = '';
// Some SDK fields reference objects without an ID suffix. Only numeric values use this list.
const referenceFields = new Set([
    ...scopeNames, 'auditplan', 'branch', 'build', 'case', 'caseIdList', 'deliverable', 'dept', 'duplicateStory',
    'groups', 'line', 'module', 'parent', 'plan', 'process', 'program', 'room', 'scene', 'space', 'story', 'system', 'workflowGroup',
]);

export function defaultView(action: ModuleAction, config = DEFAULT_CONFIG) {
    if (action.type === 'list') return config.defaultListView;
    if (action.type === 'get') return config.defaultDetailView;
}

/** Keep CLI defaults out of the shared MCP contract. */
export function cliActionContract(mod: ModuleDefinition, action: ModuleAction, definitions?: ModuleActionParam[]) {
    if (mod.name === 'file' && action.name === 'create') {
        const requestBody = structuredClone(action.requestBody!);
        const { extra } = requestBody.schema.properties as { extra: ModuleActionParam };
        extra.defaultValue = defaultFileExtra;
        extra.description = '附件标记，默认为空字符串（普通附件）。指定所属对象并省略 --uid 时，SDK 自动隔离每个附件。编辑器图片用 editor。';
        action = { ...action, requestBody };
    }
    const contract = actionContract(mod, action, definitions);
    if (typeof action.resultObjectType === 'string') {
        contract.defaultFields = getViewFields(action.resultObjectType, defaultView(action)) ?? contract.defaultFields;
    }
    return contract;
}

/** Only schema-declared numbers and booleans are coerced; JSON stays typed. */
export function parseCliValue(value: string | string[] | boolean, schema: CliValueSchema): unknown {
    if (schema.type === 'array') {
        if (typeof value === 'string' && value.startsWith('[')) {
            try { return JSON.parse(value); } catch { invalid('data', '数组不是有效 JSON'); }
        }
        const itemSchema = { ...schema.items, name: schema.name };
        return (Array.isArray(value) ? value : [String(value)]).flatMap(item => {
            if (item.startsWith('[')) {
                try { const parsed = JSON.parse(item); if (Array.isArray(parsed)) return parsed; } catch { /* Checked below. */ }
                invalid('data', '数组不是有效 JSON');
            }
            return [parseCliValue(item, itemSchema)];
        });
    }
    if (typeof value === 'boolean') return value;
    if (Array.isArray(value)) invalid('data', '此字段不能重复');
    if (Array.isArray(schema.type)) return /^\d+$/.test(value) ? Number(value) : value;
    if (schema.type === 'number' || schema.type === 'integer') {
        // Validate the spelling before Number() can turn e.g. "1e2" into object 100.
        const { name } = schema;
        if (name && name !== 'pageID' && (/IDs?$/.test(name) || referenceFields.has(name))) {
            if (!/^\d+$/.test(value)) invalid(name, 'ID 只能包含数字 0-9');
            const id = Number(value);
            if (!Number.isSafeInteger(id)) invalid(name, 'ID 超出安全整数范围');
            return id;
        }
        if (!value.trim() || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) invalid('data', '需要有效数字');
        return Number(value);
    }
    if (schema.type === 'boolean') {
        if (value === 'true') return true;
        if (value === 'false') return false;
        invalid('data', '布尔值只接受 true 或 false');
    }
    if (schema.type === 'object') {
        try { return JSON.parse(value); } catch { invalid('data', '需要 JSON 对象'); }
    }
    return value;
}

/** Only transform user inputs, before the SDK can fill missing fields from the server. */
async function convertMarkdownInput(moduleName: string, candidates: string[], selection: true | string, params: Record<string, unknown>) {
    const body = (params.data ?? {}) as Record<string, unknown>;
    const nativeDoc = moduleName === 'doc' && (body.contentType ?? params.contentType) !== 'html';
    const names = selection === true ? candidates : selection.split(',').map(name => name.trim());
    const inputs = new Map<string, string>();
    for (const name of names) {
        if (!candidates.includes(name)) invalid('markdown', `无效的字段名「${name}」，可选 HTML 字段为 ${candidates.join(', ')}`);
        if (nativeDoc && name === 'content') {
            if (selection === true) continue;
            invalid('markdown', '文档正文可直接传入 Markdown，转换为 HTML 需显式指定 --content-type html');
        }
        const value = body[name] ?? params[name];
        if (typeof value === 'string') inputs.set(name, value);
        else if (selection !== true) invalid('markdown', `本次请求未提供字段 ${name}`);
    }
    if (!inputs.size) return;
    const render = await getMarkdownRenderer();
    for (const [name, value] of inputs) {
        const html = render(value);
        if (Object.hasOwn(params, name)) params[name] = html;
        if (Object.hasOwn(body, name)) body[name] = html;
    }
}

/** Prepare and validate every input before authentication, including all batch targets. */
export async function prepareCliParams(mod: ModuleDefinition, action: ModuleAction, target: string | undefined,
    options: ModuleActionOptions, values: Record<string, unknown>, checkFileUrlSite?: (url: string) => void): Promise<Record<string, unknown>> {
    if (options.format === 'raw' && (options.ids || options.all || options.maxItems || options.pick || options.filter?.length || options.search?.length || options.sort || options.searchFields || options.htmlToMarkdown)) invalid('raw', '原始响应不能与本地处理或自动翻页组合');
    const params: Record<string, unknown> = {};
    const contract = cliActionContract(mod, action);
    const definitions = contract.parameters;
    const assign = (name: string, value: unknown) => {
        if (value === undefined) return;
        if (Object.hasOwn(params, name) && !isDeepStrictEqual(params[name], value)) invalid(name, '同一字段的输入值冲突');
        params[name] = value;
    };
    for (const [name, value] of Object.entries(values)) {
        if (value === undefined) continue;
        // Older CLI versions used --deadline for a command timeout in milliseconds.
        if (name === 'deadline' && typeof value === 'string' && /^\d+$/.test(value.trim())) {
            invalid('--deadline', '截止日期请用 YYYY-MM-DD，设置整条命令的超时时间请用 --command-timeout <毫秒>');
        }
        if (name === 'color' && typeof value === 'string' && /^(auto|always|never)$/i.test(value.trim())) {
            invalid('--color', '设置终端输出颜色请用 --output-color，--color 用于设置用例标题颜色');
        }
        const schema = definitions.find(param => param.name === name);
        // Do not let the array parser turn a nested step map into ordinary step
        // text. Only a value that parses as one complete JSON object (after
        // trimming) is a nested map; ordinary text starting with "{" such as
        // "{{username}} 为空时提交" must pass through untouched.
        if (mod.name === 'testcase' && (action.name === 'create' || action.name === 'update')
            && schema?.type === 'array' && ['steps', 'expects', 'stepType'].includes(name)) {
            const parts = Array.isArray(value) ? value : [value];
            const isNestedMap = (part: unknown): boolean => {
                if (typeof part !== 'string') return false;
                const text = part.trim();
                if (!text.startsWith('{')) return false;
                try {
                    const parsed: unknown = JSON.parse(text);
                    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
                } catch {
                    return false;
                }
            };
            if (parts.some(isNestedMap)) invalid(schema.flag, '不支持嵌套步骤 JSON 对象，请用 JSON 字符串数组');
        }
        assign(name, parseCliValue(value as string, schema ?? { name, type: 'integer' }));
    }
    if (mod.name === 'file' && action.name === 'read' && options.output !== undefined) {
        if (!options.output.trim()) invalid('output', '请输入目标文件路径');
        if (options.ids !== undefined || options.batchFailFast || options.format === 'raw' || params.stream === 1) {
            invalid('output', '写入单个附件的原始字节时不能同时指定 --ids、--batch-fail-fast、--format=raw 或 --stream=1');
        }
    }
    const primary = contract.target;
    let url: string | undefined;
    if (target !== undefined) {
        if (!primary) invalid('target', '此操作没有位置参数');
        if (supportsFileUrl(mod.name, action.name) && !Number.isFinite(Number(target))
            && !(action.name === 'get' && isFileGid(target))) {
            if (options.ids !== undefined) invalid('ids', '--ids 与单个附件链接只能指定一个');
            url = target;
        } else {
            assign(primary!, parseCliValue(target, definitions.find(param => param.name === primary)!));
        }
    }
    if (options.data !== undefined) params.data = await resolveData(options.data);
    if (mod.name === 'file' && action.name === 'create' && params.extra === undefined && !Object.hasOwn(params.data ?? {}, 'extra')) {
        params.extra = defaultFileExtra;
    }
    const pagination = paginationFields(mod, action, definitions);
    if (pagination) {
        if (options.page !== undefined) assign(pagination.page.name, parseCliValue(options.page, pagination.page));
        if (options.recPerPage !== undefined) assign(pagination.size.name, parseCliValue(options.recPerPage, pagination.size));
    }
    if (options.all) validateAllPages(pagination?.page.name, params);
    if (options.maxItems !== undefined && (!/^\d+$/.test(options.maxItems) || !Number.isSafeInteger(Number(options.maxItems)) || Number(options.maxItems) < 1)) invalid('max-items', '必须为正安全整数');
    const ids = batchTargets(action, params, options.ids);
    const aliases: Record<string, number> = {};
    for (const name of scopeNames) {
        if (params[name] !== undefined && !definitions.some(param => param.name === name)) {
            aliases[name] = params[name] as number;
            delete params[name];
        }
    }
    const normalized = normalizeActionParams(mod, action, { ...aliases, url, params, ids }, checkFileUrlSite);
    if (options.markdown !== undefined) await convertMarkdownInput(mod.name, contract.markdownFields, options.markdown, normalized);
    return normalized;
}
