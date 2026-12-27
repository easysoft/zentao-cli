import { isDeepStrictEqual } from 'node:util';
import { iteratePages, request, processData, pickFieldsSingle, type FileWarning, type ListPage, type RequestOptions, type ResponseData, type WriteOutcome } from 'zentao-api';
import type { ZentaoClient } from '../api/index.js';
import { fileRecoveryDetails, mapSdkError, ZentaoError } from '../errors.js';
import type {
    ListPagerInfo,
    ModuleAction,
    ModuleActionName,
    ModuleActionOptions,
    ModuleDefinition,
    UserConfig,
} from '../types/index.js';
import { convertHtmlFields, convertHtmlFieldsInArray } from '../utils/html.js';
import { getAction, getViewFields } from './helper.js';
import { canAutoFill, defaultTableFields, paginationFields } from './contract.js';
import { validateAllPages, validateValue } from './validation.js';
import { localUploadsBlocked } from './file-policy.js';
import { setHtmlImageInputs } from './html-images.js';
import { DocumentImage } from './file-url.js';
import { readDocumentImage } from './file-read.js';

export interface ModuleExecutionResult {
    /** 解析到的动作定义 */
    action: ModuleAction;
    /** 经提取与本地后处理后的业务数据 */
    data: unknown;
    /** 完整响应；raw 模式为服务端原文，其他模式为 SDK 归一化响应 */
    rawResponse: unknown;
    /** 分页信息（CLI 字段命名） */
    pager?: ListPagerInfo;
    meta?: Record<string, unknown>;
    fileWarnings?: FileWarning[];
    resultObjectType?: string;
    /** Explicit field paths or fallback columns for a compact table. */
    fields?: string[];
    /** 是否为列表结果 */
    isList: boolean;
}

function parseFields(fields?: string): string[] | undefined {
    const parsed = fields?.split(',').map((field) => field.trim()).filter(Boolean);
    return parsed && parsed.length > 0 ? parsed : undefined;
}

function getResultData(data: unknown) {
    return data instanceof ArrayBuffer ? Buffer.from(data).toString('base64') : data ?? {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function collectPages(name: string, params: Record<string, unknown>, options: RequestOptions) {
    const incomplete = (serverResponse: string) => new ZentaoError('E2008', { url: '', status: '', serverResponse });
    const rows: unknown[] = [];
    let previous: ListPage<unknown> | undefined;
    let resultObjectType: string | undefined;
    // The SDK checks each page in isolation. Check consistency across pages before local processing.
    for await (const page of iteratePages<unknown>(name, params, options)) {
        const { total, recPerPage, page: pageID } = page.pager;
        if (previous && (total !== previous.pager.total || recPerPage !== previous.pager.recPerPage)) {
            throw incomplete(`服务端第 ${pageID} 页的总数或每页条数发生变化，无法保证全量结果`);
        }
        const expected = Math.min(recPerPage, total - rows.length);
        if (page.data.length !== expected) {
            throw incomplete(`服务端第 ${pageID} 页应返回 ${expected} 条记录，实际返回 ${page.data.length} 条`);
        }
        if (previous && isDeepStrictEqual(previous.data, page.data)) {
            throw incomplete(`服务端第 ${pageID} 页与上一页重复，无法保证全量结果`);
        }
        if (!previous) resultObjectType = page.resultObjectType;
        else if (resultObjectType !== page.resultObjectType) resultObjectType = undefined;
        for (const row of page.data) rows.push(row);
        previous = page;
    }
    if (!previous) throw incomplete('服务端未返回分页信息，无法保证全量结果');
    return { response: previous, collected: rows, resultObjectType };
}

/**
 * 执行模块级 CRUD 或扩展操作。
 *
 * 路径解析、查询/请求体组装、update 自动补全（autoFill）与响应提取均交由
 * `zentao-api` 的 {@link request} 处理；CLI 仅提供 HTML→Markdown 转换函数
 * 与命令行选项适配。raw 输出不做归一化或本地数据处理，保留服务端响应原文。
 */
export async function executeModuleCommand(
    client: ZentaoClient,
    module: ModuleDefinition,
    actionName: ModuleActionName,
    resolvedParams: Record<string, unknown>,
    options: ModuleActionOptions,
    config: UserConfig,
    onWriteOutcome?: RequestOptions['onWriteOutcome'],
): Promise<ModuleExecutionResult> {
    const action = getAction(module, actionName);
    if (!action) {
        throw new ZentaoError('E2005', { module: module.name });
    }

    const requestName = `${module.name}/${action.name}`;
    // An own undefined skips SDK autofill and JSON serialization, so an ordinary edit cannot move a task.
    const params: Record<string, unknown> = requestName === 'task/update'
        ? { execution: undefined, ...resolvedParams }
        : { ...resolvedParams };
    if (module.name === 'relation' && action.name === 'unlink') {
        // Old object selectors plus an ID alias could otherwise delete an unrelated relation.
        const legacy = ['objectType', 'objectID', 'relatedObjectType', 'relatedObjectID', 'relationName'].filter(name => Object.hasOwn(params, name));
        if (legacy.length) {
            throw new ZentaoError('E2009', {
                option: legacy.join(', '),
                reason: '解除关联已改用关系记录 relationID，请从 relation list 的返回结果获取，不能用对象 ID 或 relationKey 代替',
            });
        }
    }
    const fields = parseFields(options.pick);
    const outputFormat = options.format ?? config.defaultOutputFormat ?? 'table';
    const rawOutput = outputFormat === 'raw';
    const convertHtml = options.htmlToMarkdown ?? (outputFormat !== 'json' && config.htmlToMarkdown !== false);
    if (rawOutput && (options.all || options.maxItems || options.pick || options.filter?.length || options.search?.length || options.sort || options.searchFields)) {
        throw new ZentaoError('E2009', { option: 'raw', reason: '原始响应不能与本地处理或自动翻页组合' });
    }
    const pagination = paginationFields(module, action);
    if (options.all) validateAllPages(pagination?.page.name, params, options.page);
    const body = (params.data ?? {}) as Record<string, unknown>;
    const getParam = (name: string) => body[name] ?? params[name];
    const setParam = (name: string, value: unknown) => {
        params[name] = value;
        if (Object.hasOwn(body, name)) body[name] = value;
    };
    if (pagination) {
        const page = Number(getParam(pagination.page.name) ?? options.page ?? 1);
        const size = Number(getParam(pagination.size.name) ?? options.recPerPage ?? config.pagers?.[module.name] ?? config.defaultRecPerPage ?? 20);
        validateValue('page', page, { ...pagination.page, type: 'integer', minimum: 1 });
        validateValue('page-size', size, { ...pagination.size, type: 'integer', minimum: 1, maximum: pagination.size.maximum ?? 1000 });
        setParam(pagination.page.name, page); setParam(pagination.size.name, size);
    }
    const shouldProcess = !rawOutput;
    const processList = shouldProcess && action.type === 'list';
    const processSingle = shouldProcess && action.type === 'get';
    const rawFileWarnings: FileWarning[] = [];
    const rawWithImages = setHtmlImageInputs(module.name, action, params, rawOutput, client.siteUrl);

    const requestOptions: RequestOptions = {
        client,
        actionAssistant: options.assistant,
        autoFill: canAutoFill(module, action),
        throwOnFail: true,
        onWriteOutcome,
        continueOnFileUploadError: !localUploadsBlocked(),
        onFileError: rawOutput ? warning => { rawFileWarnings.push(warning); } : undefined,
        recPerPage: pagination ? String(getParam(pagination.size.name)) : undefined,
        timeout: options.timeout,
        insecure: options.insecure,
        convertSingle: processSingle && convertHtml
            ? convertHtmlFields
            : undefined,
        pick: processSingle ? fields : undefined,
    };

    let response: ResponseData;
    let collected: unknown[] = [];
    let resultObjectType: string | undefined;
    let viewFields: string[] | undefined;
    let fetched = 0;
    let truncated = false;
    try {
        if (params.fileID instanceof DocumentImage) {
            const content = await readDocumentImage(client, params.fileID, params.stream === 1 ? 'base64' : 'arrayBuffer', options);
            const rawResponse = rawOutput ? content : { status: 'success', data: content };
            const data = rawOutput ? content : getResultData(content);
            return { action, data, rawResponse, fields, isList: false };
        }
        if (rawOutput) {
            let outcome: WriteOutcome | undefined;
            const rawOptions: RequestOptions = { ...requestOptions, onWriteOutcome: value => {
                outcome = value;
                return onWriteOutcome?.(value);
            } };
            const rawResponse = rawWithImages
                ? (await request(requestName, params, { ...rawOptions, raw: false, throwOnFail: false })).data
                : await request(requestName, params, { ...rawOptions, raw: true });
            const record = rawResponse && typeof rawResponse === 'object' ? rawResponse as Record<string, unknown> : undefined;
            if (outcome === 'unknown') {
                const recovery = fileRecoveryDetails({ uid: getParam('uid'), fileWarnings: rawFileWarnings });
                throw new ZentaoError('E2016', undefined, { response: rawResponse, ...recovery });
            }
            // Read actions have no write outcome, including POST-based searches.
            const readFailed = !outcome && (record?.status === 'fail' || (action.requestBody &&
                (record?.status === 'error' || record?.result === 'fail' || record?.result === 'error')));
            if (outcome === 'rejected' || readFailed) {
                const message = outcome === 'rejected' && module.name === 'file' && record?.data ? rawResponse : record?.message;
                throw new ZentaoError('E2008', {
                    url: '',
                    status: '',
                    serverResponse: typeof message === 'string' ? message : JSON.stringify(message ?? rawResponse),
                }, rawFileWarnings.length ? { response: rawResponse, fileWarnings: rawFileWarnings } : rawResponse);
            }
            return {
                action,
                data: rawResponse,
                rawResponse,
                fields,
                isList: action.type === 'list',
                ...(rawFileWarnings.length ? { fileWarnings: rawFileWarnings } : {}),
            };
        }
        if (options.all) {
            ({ response, collected, resultObjectType } = await collectPages(requestName, params, requestOptions));
        } else {
            response = await request(requestName, params, { ...requestOptions, raw: false });
            resultObjectType = response.resultObjectType;
            if (processList && Array.isArray(response.data)) collected = response.data;
        }
        if (!fields && (processList || processSingle)) viewFields = getViewFields(resultObjectType, options.view);
        if (processList) {
            fetched = collected.length;
            const maxItems = options.maxItems ? Number(options.maxItems) : undefined;
            // Object transforms would spread scalar entries into empty or numeric-keyed records.
            if (collected.every(isRecord)) {
                collected = processData(collected, {
                    convert: convertHtml ? convertHtmlFieldsInArray : undefined,
                    filter: options.filter,
                    search: options.search,
                    searchFields: parseFields(options.searchFields),
                    sort: options.sort,
                    // Keep one extra match to detect truncation without projecting every page.
                    limit: maxItems ? String(maxItems + 1) : undefined,
                    pick: fields ?? viewFields,
                });
            } else {
                resultObjectType = undefined;
            }
            if (maxItems !== undefined && collected.length > maxItems) {
                truncated = true;
                collected = collected.slice(0, maxItems);
            }
        }
    } catch (error) {
        throw mapSdkError(error, rawOutput);
    }

    const pager: ListPagerInfo | undefined = response.pager
        ? {
            pageID: response.pager.page,
            recPerPage: response.pager.recPerPage,
            recTotal: response.pager.total,
        }
        : undefined;

    if (action.type === 'list') {
        const data = collected;
        const hasMore = pager ? pager.pageID * pager.recPerPage < pager.recTotal : null;
        const meta = { returned: data.length, fetched, page: pager?.pageID ?? null, pageSize: pager?.recPerPage ?? null,
            total: pager?.recTotal ?? null, hasMore, truncated,
            processingScope: options.all ? 'all' : 'page', totalScope: 'serverBeforeLocalProcessing' };
        const displayFields = outputFormat === 'table' && !fields && !viewFields && options.view !== 'full' && resultObjectType
            ? defaultTableFields(resultObjectType).filter(key => data.some(row => row != null && Object.hasOwn(row, key))) : fields;
        return { action, data, rawResponse: response, resultObjectType, pager,
            fields: displayFields?.length ? displayFields : undefined, isList: true, meta };
    }

    if (action.type === 'get') {
        const value = getResultData(response.data);
        const data = viewFields && isRecord(value) ? pickFieldsSingle(value, viewFields) : value;
        return { action, data, rawResponse: response, resultObjectType: response.resultObjectType, fields, isList: false };
    }

    return { action, data: response.data, rawResponse: response, resultObjectType: response.resultObjectType, fields, isList: false,
        ...(response.fileWarnings?.length ? { fileWarnings: response.fileWarnings } : {}) };
}
