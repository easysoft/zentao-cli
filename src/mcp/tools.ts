import { brandText } from '../brand.js';
import { findCurrentUser } from '../auth/user.js';
import { actionContract, actionIsReadOnly, paginationFields } from '../modules/contract.js';
import { validateAllPages } from '../modules/validation.js';
import { z } from 'zod';
import type { WriteOutcome } from 'zentao-api';
import { LOCAL_FILE_UPLOAD_UNAVAILABLE, withoutLocalUploads } from '../modules/file-policy.js';
import type { McpServer, RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { getAction, getAllModules, getModule, getModuleActionParams } from '../modules/helper.js';
import type { ModuleDefinition, ModuleAction, ModuleActionOptions } from '../types/index.js';
import { executeModuleCommand } from '../modules/executor.js';
import { executeBatch } from '../modules/batch.js';
import { batchTargets, supportsBatch } from '../modules/targets.js';
import { ZentaoError } from '../errors.js';
import type { AuthProvider } from './server.js';
import { withRequestSignal } from '../api/index.js';
import { validateAssistant } from '../api/assistant.js';
import { getScopeAliasTarget, normalizeActionParams, type ActionParamsInput } from '../modules/params.js';
import { fileTargetAtSite, supportsFileUrl } from '../modules/file-url.js';
import { moduleOutputSchema, outputSchema, toolBatchResult, toolError, toolErrorData, toolResult } from './results.js';
import { registerLinkTool } from './link-tool.js';

export interface McpToolOptions {
    /** Startup default; individual tool calls may override or disable it. */
    assistant?: string;
    readOnly?: boolean;
    modules?: string[];
    splitTools?: boolean;
    /** Local transports may upload paths; remote callers must never read host files. */
    allowLocalFiles?: boolean;
}

function isReadAction(action: ModuleAction): boolean { return actionIsReadOnly(action); }

function isActionAvailable(action: ModuleAction, options: McpToolOptions): boolean {
    return (!options.readOnly || isReadAction(action))
        && (options.allowLocalFiles !== false || action.requestBody?.mediaType !== 'multipart/form-data');
}

function buildToolDescription(mod: ModuleDefinition): string {
    return brandText`${mod.display ?? mod.name}操作；参数、示例和最低版本见 zentao_action_help`;
}

function buildActionEnum(mod: ModuleDefinition): [string, ...string[]] {
    const names = mod.actions.map(a => a.name);
    return [names[0], ...names.slice(1)];
}

function buildToolSchemas(mod: ModuleDefinition) {
    const actionEnum = buildActionEnum(mod);
    const parameters = mod.actions.flatMap(action => getModuleActionParams(mod.name, action.name));
    const names = new Set(parameters.map(param => param.name));
    const hasList = mod.actions.some(action => action.type === 'list');
    const hasBatch = mod.actions.some(supportsBatch);
    const shape: Record<string, z.ZodType> = {
        assistant: z.string().optional().describe('本次操作来源标记；省略继承服务设置，空字符串关闭'),
        action: z.enum(actionEnum).describe(mod.actions.map(action => `${action.name}: ${action.display ?? action.name}`).join('; ')),
        params: z.record(z.string(), z.unknown()).optional().describe(brandText('路径、查询或请求体参数；必填项见 zentao_action_help')),
    };
    if (parameters.some(param => param.role === 'path' && param.name.endsWith('ID') && param.name !== 'scopeID')) {
        shape.id = z.number().int().nonnegative().optional().describe('单个目标的路径 ID 简写，其他路径参数用 params');
    }
    if (hasBatch) {
        shape.ids = z.array(z.number().int().positive()).min(1).optional().describe(brandText('批量目标 ID，仅用于 zentao_action_help 中 batch=true 的操作，按输入顺序去重，与单个目标互斥'));
        shape.batchFailFast = z.boolean().optional().describe('与 ids 一起使用，失败后跳过剩余目标，默认沿用当前配置');
    }
    if (mod.actions.some(action => supportsFileUrl(mod.name, action.name))) {
        shape.url = z.string().optional().describe('get 或 read 的附件 URL，可代替文件 ID');
    }
    for (const name of ['product', 'project', 'execution']) {
        if (getScopeAliasTarget(parameters, name)) {
            shape[name] = z.number().int().nonnegative().optional().describe(`${name}ID 或 scope/scopeID 简写，冲突时报错`);
        }
    }
    if (mod.actions.some(action => action.type === 'list' || action.type === 'get')) {
        shape.pick = z.string().optional().describe('返回字段，逗号分隔');
    }
    if (hasList) {
        shape.filter = z.array(z.string()).optional().describe('本地过滤，组内逗号为 AND、多组为 OR；远端筛选见 params.filters');
        shape.sort = z.string().optional().describe('本地排序，如 pri:asc');
        shape.search = z.array(z.string()).optional().describe('本地搜索，组内逗号为 AND、多组为 OR');
        shape.searchFields = z.string().optional().describe('搜索字段，逗号分隔');
    }
    if (mod.actions.some(action => paginationFields(mod, action))) {
        shape.all = z.boolean().optional().describe('仅用于分页列表，取回所有页后再做本地处理，不能同时指定页码');
    }
    if (names.has('pageID')) shape.page = z.number().int().positive().optional().describe('页码，从 1 开始');
    if (names.has('recPerPage')) shape.recPerPage = z.number().int().min(1).max(1000).optional().describe('每页 1–1000 条');
    return {
        inputSchema: z.object(shape).strict(),
        outputSchema: moduleOutputSchema(hasList, parameters.some(param => param.role === 'body' && param.textType === 'html'), hasBatch),
    };
}

/** Examples use typed placeholders, not real object IDs or ready-to-submit business data. */
function actionExample(mod: ModuleDefinition, action: ModuleAction, splitTools?: boolean) {
    let bodyExample = action.requestBody?.schema.example as Record<string, unknown> | undefined;
    // These SDK actions require non-empty rows but do not provide request examples.
    if (mod.name === 'caselib') bodyExample ??= { cases: [{ title: '<title>', type: 'feature' }] };
    if (mod.name === 'effort') bodyExample ??= { efforts: [{ date: '2026-01-01', work: '<work>', consumed: 1, left: 1 }] };
    const params = Object.fromEntries(getModuleActionParams(mod.name, action.name)
        .filter(param => (param.required && param.defaultValue === undefined)
            || (mod.name === 'repo' && bodyExample?.acl === 'private' && param.name === 'members'))
        .map(param => [param.name, (param.role === 'body' ? bodyExample?.[param.name] : undefined) ?? (param.type === 'array' ? [] : param.options?.[0]?.value
            ?? (param.type === 'number' || (param.role === 'path' && param.name.endsWith('ID')) ? 1
                : param.type === 'boolean' ? false : param.type === 'object' ? {} : `<${param.name}>`))]));
    return {
        name: brandText`zentao_${mod.name}${splitTools ? isReadAction(action) ? '_read' : '_write' : ''}`,
        arguments: supportsFileUrl(mod.name, action.name)
            ? { action: action.name, url: '/file-read-298.png' }
            : { action: action.name, ...(Object.keys(params).length ? { params } : {}) },
        note: 'ID、文本等均为格式示例，请替换为实际值后调用。',
    };
}

interface ToolInput extends ActionParamsInput {
    assistant?: string;
    action: string;
    all?: boolean;
    batchFailFast?: boolean;
    pick?: string;
    filter?: string[];
    sort?: string;
    search?: string[];
    searchFields?: string;
}

async function handleProfileTool(auth: AuthProvider, signal?: AbortSignal, assistant?: string): Promise<CallToolResult> {
    if (assistant !== undefined) validateAssistant(assistant);
    const { client, identity: profile } = await auth.getContext(signal);
    const scopedClient = withRequestSignal(client, signal);
    const { user } = await findCurrentUser(scopedClient, profile.account, assistant);
    const account = user?.account ?? profile.account ?? null;
    return toolResult({
        account,
        server: profile.server,
        userFound: Boolean(user),
        user: user ? Object.fromEntries(['id', 'account', 'realname', 'dept', 'role']
            .filter(key => user[key] !== undefined).map(key => [key, user[key]])) : null,
        ...(account === null ? { note: brandText('当前禅道版本不支持通过 Token 查询当前用户资料。') } : {}),
    });
}

interface SwitchProfileInput {
    profileKey: string;
}

async function handleSwitchProfileTool(input: SwitchProfileInput, auth: AuthProvider): Promise<CallToolResult> {
    const { identity: current } = await auth.switchProfile!(input.profileKey);
    const currentKey = `${current.account}@${current.server}`;
    return toolResult({ status: 'success', currentProfile: currentKey });
}

async function handleModuleTool(
    mod: ModuleDefinition,
    input: ToolInput,
    auth: AuthProvider,
    options: McpToolOptions,
    signal: AbortSignal,
    onWriteOutcome: (outcome: WriteOutcome) => void,
): Promise<CallToolResult> {
    const assistant = input.assistant ?? options.assistant;
    if (assistant !== undefined) validateAssistant(assistant);
    const action = getAction(mod, input.action);
    if (!action) throw new ZentaoError('E2005', { module: mod.name });
    if (!isActionAvailable(action, options)) {
        throw new ZentaoError('E2009', { option: `${mod.name}/${action.name}`, reason: LOCAL_FILE_UPLOAD_UNAVAILABLE });
    }
    const readingFileContent = mod.name === 'file' && action.name === 'read';
    for (const option of ['filter', 'sort', 'search', 'searchFields', 'pick'] as const) {
        if (input[option] !== undefined && action.type !== 'list' && !(option === 'pick' && action.type === 'get' && !readingFileContent)) {
            throw new ZentaoError('E2009', { option, reason: `不适用于 ${mod.name}/${action.name}` });
        }
    }
    const ids = input.ids === undefined ? undefined : batchTargets(action, input.params ?? {}, input.ids);
    if (!ids && input.batchFailFast !== undefined) {
        throw new ZentaoError('E2009', { option: 'batchFailFast', reason: '需要同时指定 ids' });
    }
    let absoluteUrl: string | undefined;
    let checkedSite: string | undefined;
    const params = normalizeActionParams(mod, action, input, url => {
        absoluteUrl = url;
        checkedSite = auth.getSiteUrl?.();
        if (checkedSite !== undefined) fileTargetAtSite(url, checkedSite);
    });
    if (input.all) validateAllPages(paginationFields(mod, action)?.page.name, params);
    const { client, config } = await auth.getContext(signal);
    // Bind to the actual client even when the provider switched sites or exposes no offline site.
    if (absoluteUrl !== undefined && checkedSite !== client.siteUrl) {
        fileTargetAtSite(absoluteUrl, client.siteUrl);
    }

    const opts: ModuleActionOptions = {
        assistant,
        all: input.all,
        pick: input.pick,
        filter: input.filter,
        sort: input.sort,
        search: input.search,
        searchFields: input.searchFields,
        recPerPage: input.recPerPage != null ? String(input.recPerPage) : undefined,
        format: 'json',
    };

    const scopedClient = withRequestSignal(client, signal);
    const execute = async (id?: number, report = onWriteOutcome) => {
        const run = () => executeModuleCommand(scopedClient, mod, action.name, id === undefined ? params : { ...params, id }, opts, config, report);
        const result = await (options.allowLocalFiles === false ? withoutLocalUploads(run) : run());
        if (readingFileContent) result.data = { encoding: 'base64', content: result.data };
        return result;
    };
    if (ids) {
        return toolBatchResult(await executeBatch(ids, {
            signal,
            failFast: input.batchFailFast ?? config.batchFailFast,
            execute,
            toError: (error, writeOutcome) => toolErrorData(error, { module: mod.name, action: action.name, writeOutcome }),
        }));
    }
    const execution = await execute();
    const metadata = {
        ...(execution.fileWarnings?.length ? { fileWarnings: execution.fileWarnings } : {}),
        ...(execution.resultObjectType ? { resultObjectType: execution.resultObjectType } : {}),
    };

    if (execution.action.type === 'list') {
        return toolResult(execution.data, {
            ...metadata,
            ...(execution.pager ? { pager: execution.pager } : {}),
            meta: {
                processingScope: input.all ? 'all' : 'page',
                returnedCount: Array.isArray(execution.data) ? execution.data.length : 0,
                ...(execution.pager ? { totalScope: 'serverBeforeLocalProcessing' } : {}),
            },
        });
    }

    if (execution.action.type === 'get') {
        return toolResult(execution.data, metadata);
    }

    // create / update / delete / action
    return toolResult(execution.data ?? execution.rawResponse, metadata);
}

function toolAnnotations(actions: readonly ModuleAction[]) {
    const readOnly = actions.every(isReadAction);
    const destructive = actions.some(action => ['update', 'delete', 'action'].includes(action.type));
    return {
        readOnlyHint: readOnly,
        destructiveHint: destructive,
        openWorldHint: true,
    };
}

/** One immutable tool list per running service and version, independent of caller credentials. */
export interface ToolListCache { current?: { version?: string; tools: Tool[] } }

export function registerModuleTools(server: McpServer, auth: AuthProvider, options: McpToolOptions = {}, cache: ToolListCache = {}): void {
    const selectedModules = options.modules ? [...new Set(options.modules)].map(name => {
        const mod = getModule(name);
        if (!mod) throw new ZentaoError('E2001', { module: name });
        return mod;
    }) : getAllModules();
    if (!selectedModules.length) throw new ZentaoError('E2009', { option: 'modules', reason: '至少指定一个模块' });

    const tools = new Map<string, RegisteredTool>();
    const groupsByTool = new Map<string, ModuleDefinition>();
    const register: McpServer['registerTool'] = (name, config, handler) => {
        const tool = server.registerTool(name, config, handler);
        tools.set(name, tool);
        return tool;
    };

    register(
        brandText('zentao_action_help'),
        {
            description: brandText('查看禅道操作的路径、参数定义和最低版本要求，无需登录；调用业务工具前可按需查询'),
            inputSchema: z.object({ module: z.string().describe('模块名，如 doc、story'), action: z.string().describe('操作名，如 createMyDoc、getGrades') }).strict(),
            outputSchema,
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: Boolean(auth.getVersion) },
        },
        async ({ module, action }, extra) => {
            try {
                const mod = getModule(module);
                if (!mod) throw new ZentaoError('E2001', { module });
                const definition = getAction(mod, action);
                if (!definition) throw new ZentaoError('E2005', { module: mod.name });
                const enabled = selectedModules.some(selected => selected.name === mod.name) && isActionAvailable(definition, options);
                const version = enabled ? await auth.getVersion?.(extra.signal) : undefined;
                const supported = !version || getModule(mod.name, version)?.actions.some(item => item.name === definition.name);
                return toolResult({
                    ...actionContract(mod, definition),
                    ...(supportsFileUrl(mod.name, definition.name) ? {
                        description: (definition.name === 'read'
                            ? '读取附件内容，支持文档中的 file-ajaxQuery 图片链接。MCP 对两种 stream 取值均返回 { encoding: "base64", content: "…" }。'
                            : '获取附件元数据，params.fileID 接受数字 ID 或 Base64 gid。')
                            + '顶层 url 可代替文件 ID，接受当前站点的附件读取或下载链接。',
                    } : {}),
                    available: enabled && Boolean(supported),
                    ...(version && { serverVersion: version }),
                    ...(!supported && { unavailableReason: new ZentaoError('E2010', {
                        action: `${mod.name}/${definition.name}`, version, minVersion: definition.minVersion.join(' / '),
                    }).message }),
                    ...(options.allowLocalFiles === false && definition.requestBody?.mediaType === 'multipart/form-data'
                        ? { unavailableReason: LOCAL_FILE_UPLOAD_UNAVAILABLE } : {}),
                    example: actionExample(mod, definition, options.splitTools),
                });
            } catch (error) {
                return toolError(error, { module, action });
            }
        },
    );

    register(
        brandText('zentao_profile'),
        {
            description: '查询当前 Token 对应的账号、站点和用户资料。旧版禅道按已绑定的账号查询，未绑定时返回空账号。',
            inputSchema: z.object({ assistant: z.string().optional().describe('本次操作来源标记；省略继承服务设置，空字符串关闭') }).strict(),
            outputSchema,
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
        },
        async (input, extra) => {
            try {
                return await handleProfileTool(auth, extra.signal, input.assistant ?? options.assistant);
            } catch (error) {
                return toolError(error);
            }
        },
    );

    if (auth.switchProfile && !options.readOnly) register(
        brandText('zentao_switch_profile'),
        {
            description: '切换当前 MCP 实例的登录账号，不改变 CLI 或其他 MCP 实例的账号',
            inputSchema: z.object({ profileKey: z.string().describe('目标用户配置标识，支持 account@server、account 或 account@hostname') }).strict(),
            outputSchema,
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
        },
        async (input) => {
            try {
                const result = await handleSwitchProfileTool(input as SwitchProfileInput, auth);
                server.sendToolListChanged();
                return result;
            } catch (error) {
                return toolError(error);
            }
        },
    );

    for (const source of new Set(selectedModules)) {
        const actions = source.actions.filter(action => isActionAvailable(action, options));
        const groups = options.splitTools
            ? [{ suffix: '_read', actions: actions.filter(isReadAction) }, { suffix: '_write', actions: actions.filter(action => !isReadAction(action)) }]
            : [{ suffix: '', actions }];
        for (const group of groups) {
            if (!group.actions.length) continue;
            const mod = { ...source, actions: group.actions };
            const name = brandText`zentao_${mod.name}${group.suffix}`;
            const description = buildToolDescription(mod);
            const schemas = buildToolSchemas(mod);
            const annotations = toolAnnotations(mod.actions);

            groupsByTool.set(name, mod);
            register(name, { description, ...schemas, annotations }, async (raw, extra) => {
                const input = raw as unknown as ToolInput;
                let writeOutcome: WriteOutcome | undefined;
                try {
                    // Keep full module metadata for autoFill, but enforce this tool's subset.
                    if (!group.actions.some(action => action.name === input.action)) throw new ZentaoError('E2006');
                    return await handleModuleTool(source, input, auth, options, extra.signal, outcome => { writeOutcome = outcome; });
                } catch (error) {
                    return toolError(error, { module: mod.name, action: input.action, ...(writeOutcome && { writeOutcome }) });
                }
            });
        }
    }
    if (auth.pageLink) registerLinkTool({ registerTool: register }, auth.pageLink);
    const getVersion = auth.getVersion;
    if (!getVersion) return;

    // Keep the execution schemas so a stale or explicit call still gets the SDK's version error.
    // Project only discovery; never mutate a live tool while another request is executing it.
    server.server.setRequestHandler(ListToolsRequestSchema, async (_request, extra) => {
        const version = await getVersion(extra.signal);
        if (cache.current && cache.current.version === version) return { tools: cache.current.tools };
        const supported = new Map<string, Set<string>>();
        if (version) for (const mod of selectedModules) {
            const actions = getModule(mod.name, version)?.actions ?? [];
            supported.set(mod.name, new Set(actions.map(action => action.name)));
        }
        const visible: Tool[] = [];
        for (const [name, tool] of tools) {
            const group = groupsByTool.get(name);
            let { inputSchema, outputSchema, annotations } = tool;
            if (group && version) {
                const actions = group.actions.filter(action => supported.get(group.name)!.has(action.name));
                if (!actions.length) continue;
                if (actions.length !== group.actions.length) {
                    ({ inputSchema, outputSchema } = buildToolSchemas({ ...group, actions }));
                    annotations = toolAnnotations(actions);
                }
            }
            visible.push({
                name, description: tool.description, annotations, execution: tool.execution,
                inputSchema: toJsonSchemaCompat(inputSchema!, { strictUnions: true, pipeStrategy: 'input' }) as Tool['inputSchema'],
                outputSchema: toJsonSchemaCompat(outputSchema!, { strictUnions: true, pipeStrategy: 'output' }) as Tool['outputSchema'],
            });
        }
        cache.current = { version, tools: visible };
        return { tools: visible };
    });
}
