import type { OutputFormat, Pager } from '../types/index.js';

/** Automatic columns use literal keys; explicit fields may select nested values. */
function tableData(data: unknown[], fields?: string[]) {
    const objects = data.map(row => row && typeof row === 'object' && !Array.isArray(row) ? row as Record<string, unknown> : { value: row });
    const keys = fields ?? [...new Set(objects.flatMap(Object.keys))];
    const get = fields ? getNestedValue : (row: Record<string, unknown>, key: string) => row[key];
    return { keys, rows: objects, get };
}

/** 将对象数组渲染为 GitHub 风格 Markdown 表格 */
export function formatTable(data: unknown[], fields?: string[]): string {
    if (data.length === 0) return '0 条';

    const { keys, rows, get } = tableData(data, fields);
    if (keys.length === 0) return '';

    const header = `| ${keys.join(' | ')} |`;
    const separator = `| ${keys.map(() => '---').join(' | ')} |`;
    const body = rows.map((row) => `| ${keys.map(key => formatCellValue(get(row, key))).join(' | ')} |`).join('\n');

    return `${header}\n${separator}\n${body}`;
}

/** 将键值对渲染为 Markdown 无序列表 */
export function formatList(data: Record<string, unknown>, fields?: string[]): string {
    const keys = fields ?? Object.keys(data);
    return keys
        .map((key) => {
            const value = fields ? getNestedValue(data, key) : data[key];
            return `* ${key}: ${formatCellValue(value)}`;
        })
        .join('\n');
}

/** JSON 序列化；`pretty` 为 true 时使用 4 空格缩进 */
export function formatJson(data: unknown, pretty = true): string {
    return JSON.stringify(data, null, pretty ? 4 : 0);
}

/** 在 Markdown 列表末尾追加人类可读的分页摘要 */
export function formatPagerInfo(pager: Pager | undefined, shownCount: number): string {
    if (!pager) return '';
    if (!shownCount && !pager.recTotal) {
        return '没有数据';
    }
    return `\n\n已显示 ${shownCount} 项，共 ${pager.recTotal} 项，当前第 ${pager.pageID} 页，每页 ${pager.recPerPage} 条`;
}

/**
 * 按用户选择的 {@link OutputFormat} 统一渲染命令输出。
 * - `raw`：输出完整原始响应或调用方提供的 `rawResponse`
 * - `json`：包一层 `{ status, data, pager? }`
 * - 默认 Markdown：列表用表格，单对象用键值列表
 */
export function formatOutput(
    data: unknown,
    options: {
        format: OutputFormat;
        isList: boolean;
        fields?: string[];
        pager?: Pager;
        jsonPretty?: boolean;
        rawResponse?: unknown;
        meta?: Record<string, unknown>;
    },
): string {
    if (options.format === 'raw') {
        return formatJson(options.rawResponse ?? data);
    }

    if (options.format === 'json') {
        const meta = options.meta ?? (options.isList ? {
            returned: Array.isArray(data) ? data.length : 0,
            total: options.pager?.recTotal ?? null,
            page: options.pager?.pageID ?? null,
            pageSize: options.pager?.recPerPage ?? null,
            hasMore: options.pager ? options.pager.pageID * options.pager.recPerPage < options.pager.recTotal : null,
        } : {});
        return formatJson({ ok: true, data: data ?? null, meta }, options.jsonPretty ?? false);
    }

    // Markdown format
    if (options.isList && Array.isArray(data)) {
        const table = options.format === 'table' ? formatTerminalTable(data, options.fields) : formatTable(data, options.fields);
        const pagerInfo = formatPagerInfo(options.pager, data.length);
        return table + pagerInfo + (options.meta?.truncated ? '\n结果已由 --max-items 截断' : '');
    }

    if (!options.isList && data && typeof data === 'object' && !Array.isArray(data)) {
        return formatList(data as Record<string, unknown>, options.fields);
    }

    return formatJson(data);
}

function formatCellValue(value: unknown): string {
    if (value === null || value === undefined) return '';
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return text.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|');
}

/** 以点分路径读取嵌套字段，路径不存在时返回 `undefined` */
export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const keys = path.split('.');
    let current: unknown = obj;
    for (const key of keys) {
        if (current === null || current === undefined || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[key];
    }
    return current;
}

/** Terminal tables are compact; JSON and Markdown never truncate values. */
export function formatTerminalTable(data: unknown[], fields?: string[]): string {
    if (!data.length) return '0 条';
    const { keys, rows, get } = tableData(data, fields);
    const charWidth = (char: string) => char.charCodeAt(0) > 255 ? 2 : 1;
    const width = (value: string) => [...value].reduce((n, char) => n + charWidth(char), 0);
    const widths = keys.map(width);
    let truncated = false;
    const cell = (value: unknown, column: number) => {
        const text = (typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '')).replace(/\s+/g, ' ');
        let used = 0;
        let result = '';
        for (const char of text) {
            if (used + charWidth(char) > 36) {
                truncated = true;
                result += '…';
                used += charWidth('…');
                break;
            }
            used += charWidth(char);
            result += char;
        }
        widths[column] = Math.max(widths[column], used);
        return result;
    };
    const lines = [keys, ...rows.map(row => keys.map((key, column) => cell(get(row, key), column)))];
    return lines.map(row => row.map((value, index) => value + ' '.repeat(widths[index] - width(value))).join('  ').trimEnd()).join('\n')
        + (truncated ? '\n… 表示终端省略内容；使用 --format=json 查看完整值' : '');
}
