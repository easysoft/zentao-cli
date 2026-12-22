import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getModuleAction, type ZentaoClient } from 'zentao-api';
import { mapSdkError, ZentaoError } from '../errors.js';
import { readDocumentImage } from '../modules/file-read.js';
import { DocumentImage } from '../modules/file-url.js';
import type { ModuleAction, ModuleActionOptions } from '../types/index.js';
import { commandSignal } from '../utils/lifecycle.js';

const imageName = /\.(?:png|jpe?g|gif|webp|bmp|svg|avif|ico|tiff?)$/i;

/** A proxy can return a login page with HTTP 200, even with an image MIME type. */
function checkImageResponse(response: Response, prefix: Buffer) {
    const text = prefix.toString('utf8').trimStart();
    const type = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    const html = type === 'text/html' || type === 'application/xhtml+xml'
        || /^(?:<!doctype\s+html\b|<(?:html|head|body|form|script|title)\b)/i.test(text);
    const json = type === 'application/json' || /^\{\s*"/.test(text);
    if (!html && !json) return;
    throw new ZentaoError('E2008', {
        url: response.url, status: String(response.status),
        serverResponse: '读取图片附件时返回了网页或错误信息，请检查登录状态和附件权限',
    });
}

/** Keep the target intact until all bytes have been received and written. */
export async function downloadFile(
    client: ZentaoClient, action: ModuleAction, target: unknown, path: string, options: ModuleActionOptions, source?: string,
) {
    const signal = options.signal ?? commandSignal();
    const transport = { signal, timeout: options.timeout, insecure: options.insecure };
    // Use the SDK's version-aware transport without a metadata lookup for numeric IDs.
    const { version } = await client.getZentaoConfig(transport);
    const read = getModuleAction('file', 'read', { version })?.request;
    if (!read) {
        throw new ZentaoError('E2010', { action: 'file/read', version, minVersion: action.minVersion.join(' / ') });
    }
    const fileError = (error: unknown): never => {
        throw new ZentaoError('E5005', { path, reason: error instanceof Error ? error.message : String(error) });
    };
    const temporary = join(dirname(path), `.zentao-download-${randomUUID()}`);
    const file = await open(temporary, 'wx', 0o600).catch(fileError);
    let saved = false;
    try {
        const response = target instanceof DocumentImage
            ? await readDocumentImage(client, target, 'response', { ...options, signal })
            : await read({
                request: {
                    module: 'file', action, params: { fileID: target, stream: 0 },
                    path: action.path.replace('{fileID}', String(target)), query: { stream: 0 },
                },
                client, version, ...transport, actionAssistant: options.assistant, responseType: 'response',
                body: undefined, options: { client },
            });
        if (!(response instanceof Response)) {
            throw new ZentaoError('E2008', { url: client.siteUrl, status: '', serverResponse: '未收到附件下载响应' });
        }
        const image = target instanceof DocumentImage || imageName.test(path)
            || (source && imageName.test(source.trim().split(/[?#]/, 1)[0]))
            || /^image\//i.test(response.headers.get('content-type') ?? '');
        // Keep only a bounded prefix across chunks. HTML and JSON are valid non-image attachments.
        const prefix = image ? Buffer.alloc(512) : undefined;
        let bytes = 0;
        if (response.body) {
            for await (const chunk of response.body) {
                if (prefix && bytes < prefix.length) {
                    prefix.set(chunk.subarray(0, prefix.length - bytes), bytes);
                    if (bytes + chunk.byteLength >= prefix.length) checkImageResponse(response, prefix);
                }
                await file.writeFile(chunk).catch(fileError);
                bytes += chunk.byteLength;
            }
        }
        if (prefix && bytes < prefix.length) checkImageResponse(response, prefix.subarray(0, bytes));
        await file.close().catch(fileError);
        if (signal?.aborted) throw new ZentaoError('E5003');
        await rename(temporary, path).catch(fileError);
        saved = true;
        return { path, bytes };
    } catch (error) {
        if (signal?.aborted) throw new ZentaoError('E5003');
        // The SDK's raw Response can time out during body consumption, after request() returns.
        if (error instanceof Error && error.name === 'AbortError') throw new ZentaoError('E5001');
        const mapped = mapSdkError(error);
        if (mapped instanceof ZentaoError) throw mapped;
        throw new ZentaoError('E1002', { url: client.siteUrl }, { reason: error instanceof Error ? error.message : String(error) });
    } finally {
        if (!saved) {
            try { await file.close(); } finally { await rm(temporary, { force: true }); }
        }
    }
}
