import { getModuleActionParams, testcaseStepDescription } from './helper.js';
import type { ModuleAction, ModuleActionParam, ModuleDefinition } from '../types/index.js';
import { supportsBatch } from './targets.js';
import { supportsFileUrl } from './file-url.js';
import type { ValueSchema } from './validation.js';

export function kebabCase(name: string): string {
    return name.replace(/IDs\b/g, 'Ids').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

// Reserve global and processing flags so business fields cannot be consumed by Commander.
export function parameterFlag(name: string): string {
    const flag = kebabCase(name);
    return `--${['version', 'command-timeout', 'timeout', 'profile', 'config', 'format', 'view', 'output-color', 'input', 'yes', 'quiet', 'insecure', 'assistant', 'data', 'ids', 'fields', 'markdown', 'all', 'max-items', 'filter', 'sort', 'search'].includes(flag) ? 'data-' : ''}${flag}`;
}

export function pathIdType(mod: ModuleDefinition, action: ModuleAction, name: string) {
    if (!name.endsWith('ID')) return undefined;
    return mod.name === 'file' && action.name === 'get' && name === 'fileID' ? ['integer', 'string'] as const : 'integer';
}

function actionParameters(mod: ModuleDefinition, action: ModuleAction, definitions = getModuleActionParams(mod.name, action.name)) {
    const body = action.requestBody?.schema.properties as Record<string, ValueSchema> | undefined;
    return definitions.map(param => {
        const merged = {
            ...param,
            ...(param.role === 'body' ? body?.[param.name] : {}),
            // An object's required child names belong to its schema, not the parameter flag.
            required: param.required,
            type: (param.role === 'body' ? body?.[param.name]?.type : undefined) ?? param.type
                ?? (param.role === 'path' ? pathIdType(mod, action, param.name) : undefined) ?? 'string',
        };
        // The SDK request body schema repeats the stale nested-object example; keep the CLI's array description.
        const description = testcaseStepDescription(mod.name, action.name, param.name);
        return description ? { ...merged, description } : merged;
    });
}

type SchemaProperty = ValueSchema & { description?: string };

// SDK 0.9.16 forwards these original values only via data on servers that require them.
export function bodyOnlyProperties(mod: ModuleDefinition, action: ModuleAction): Record<string, SchemaProperty> | undefined {
    if (mod.name === 'repo' && action.name === 'update') return {
        space: { type: 'integer', minimum: 1, description: '原空间 ID，仅在服务端要求时通过 data 传入。' },
        name: { type: 'string', pattern: '\\S', description: '原代码库名称，仅在服务端要求时通过 data 传入。' },
    };
}

function actionRequestBody(mod: ModuleDefinition, action: ModuleAction) {
    const requestBody = action.requestBody;
    const schema = requestBody?.schema as { properties?: Record<string, SchemaProperty> } | undefined;
    const properties = schema?.properties;
    if (!requestBody || !schema || !properties) return requestBody;
    let changed = false;
    const nextProperties = Object.fromEntries(Object.entries(properties).map(([name, value]) => {
        const description = testcaseStepDescription(mod.name, action.name, name);
        if (!description || value.description === description) return [name, value];
        changed = true;
        return [name, { ...value, description }];
    }));
    const extra = bodyOnlyProperties(mod, action);
    return changed || extra ? { ...requestBody, schema: { ...schema, properties: { ...extra, ...nextProperties } } } : requestBody;
}

export function paginationFields(mod: ModuleDefinition, action: ModuleAction, parameters?: ReturnType<typeof actionParameters>) {
    if (action.type !== 'list' || !action.pagerGetter) return undefined;
    const params = parameters ?? actionParameters(mod, action);
    const page = params.find(param => ['pageID', 'page'].includes(param.name));
    const size = params.find(param => ['recPerPage', 'limit'].includes(param.name));
    return page && size ? { page, size } : undefined;
}

export function canAutoFill(mod: ModuleDefinition, action: ModuleAction): boolean {
    // The file detail exposes title, while renaming requires a new fileName.
    return action.type === 'update' && !(mod.name === 'file' && action.name === 'update')
        && mod.actions.some(detail => detail.type === 'get' && detail.path === action.path);
}

export function defaultTableFields(objectType?: string) {
    if (!objectType) return [];
    if (objectType === 'user') return ['id', 'account', 'realname', 'dept', 'role', 'status'];
    if (objectType === 'space') return ['id', 'name', 'code', 'acl', 'auth'];
    if (objectType === 'spacemember') return ['account', 'role', 'group', 'repo'];
    if (objectType === 'repo') return ['id', 'name', 'spaceID', 'defaultBranch', 'acl', 'status'];
    if (objectType === 'webhook') return ['id', 'name', 'status', 'latestStatus', 'createdDate'];
    if (objectType === 'webhooklog') return ['id', 'createdDate', 'triggerType', 'result', 'respStatusCode', 'duration'];
    if (objectType === 'ppm') return ['id', 'title', 'repoID', 'sourceBranch', 'targetBranch', 'status', 'reviewStatus'];
    return ['id', 'title', 'name', 'status', ...(objectType === 'bug' ? ['severity'] : []), 'assignedTo'];
}

type InputParam = Pick<ModuleActionParam, 'name' | 'role' | 'textType'> & Pick<ValueSchema, 'type'>;

export function htmlInputFields(moduleName: string, actionName: string,
    parameters: readonly InputParam[] = getModuleActionParams(moduleName, actionName)): string[] {
    // SDK 0.9 documents weekly/update.content as HTML but omits its textType.
    return parameters.filter(param => param.role === 'body' && param.type === 'string'
        && (param.textType === 'html' || (moduleName === 'weekly' && actionName === 'update' && param.name === 'content')))
        .map(param => param.name);
}

export function actionContract(mod: ModuleDefinition, action: ModuleAction, definitions = getModuleActionParams(mod.name, action.name)) {
    const parameters = actionParameters(mod, action, definitions);
    const pagination = paginationFields(mod, action, parameters);
    const target = parameters.find(param => param.role === 'path' && !['scope', 'scopeID'].includes(param.name));
    let description = action.description;
    if (supportsFileUrl(mod.name, action.name)) {
        description = action.name === 'get'
            ? '查询附件元数据。位置参数接受数字 ID、Base64 gid 或当前站点的附件 URL。'
            : '读取附件内容。位置参数接受数字 ID 或当前站点的附件 URL，支持文档中的 file-ajaxQuery 图片链接。CLI 默认输出 Base64，--format=raw 保留服务端字节或文本。使用 --output <path> 将原始附件流式保存到文件。';
    }
    return {
        module: mod.name, action: action.name, command: `${mod.name} ${kebabCase(action.name)}`,
        display: action.display, type: action.type,
        description,
        path: action.path, method: action.method, minVersion: action.minVersion,
        parameters: parameters.map(param => ({ ...param, flag: parameterFlag(param.name) })),
        markdownFields: htmlInputFields(mod.name, action.name, parameters),
        target: target?.name, batch: supportsBatch(action),
        pagination: pagination ? { page: pagination.page.name, pageSize: pagination.size.name } : null,
        requestBody: actionRequestBody(mod, action),
        readOnly: actionIsReadOnly(action),
        destructive: !actionIsReadOnly(action) && ['update', 'delete', 'action'].includes(action.type),
        autoFill: canAutoFill(mod, action),
        resultObjectType: action.resultObjectType,
        defaultFields: defaultTableFields(typeof action.resultObjectType === 'string' ? action.resultObjectType : undefined),
        localFiles: action.requestBody?.mediaType === 'multipart/form-data',
    };
}

/** POST knowledge search has no side effects; SQL stays excluded until server capability is verified. */
export function actionIsReadOnly(action: ModuleAction): boolean {
    return ((action.type === 'list' || action.type === 'get') && (action.method ?? 'get').toLowerCase() === 'get')
        || (action.type === 'list' && ['/ai/knowledges/search', '/ai/knowledges/embeddingssearch'].includes(action.path));
}
