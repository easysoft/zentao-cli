import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';
import { getModuleAction, request, type ZentaoClient } from 'zentao-api';
import { ZentaoError } from '../errors.js';
import type { ModuleAction, ModuleActionOptions } from '../types/index.js';
import { DocumentImage, parseDocumentImage } from './file-url.js';

function positiveId(value: unknown): number | undefined {
    if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
}

function matchingFileId(value: unknown, image: DocumentImage): number | undefined {
    if (!value || typeof value !== 'object') return;
    const file = value as Record<string, unknown>;
    if (file.objectType !== 'doc' || positiveId(file.objectID) !== image.docID || file.gid !== image.gid) return;
    return positiveId(file.id);
}

function imageTitle(html: string, site: string, image: DocumentImage): string | undefined {
    const nodes: DefaultTreeAdapterTypes.ChildNode[] = [...parseFragment(html).childNodes];
    while (nodes.length) {
        const node = nodes.pop()!;
        if (!('tagName' in node)) continue;
        for (const child of node.childNodes) nodes.push(child);
        if (node.tagName !== 'img' || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
        const src = node.attrs.find(attr => attr.name === 'src')?.value;
        const title = node.attrs.find(attr => attr.name === 'alt')?.value;
        if (!src || !title) continue;
        const ref = parseDocumentImage(src, site);
        if (ref?.docID === image.docID && ref.gid === image.gid) return title;
    }
}

/** Resolve a document image before either the SDK read or a streamed download. */
export async function resolveFileReadId(client: ZentaoClient, action: ModuleAction, target: unknown, options: ModuleActionOptions) {
    const transport = { timeout: options.timeout, insecure: options.insecure, signal: options.signal };
    const { version } = await client.getZentaoConfig(transport);
    if (!getModuleAction('file', 'read', { version })) {
        throw new ZentaoError('E2010', { action: 'file/read', version, minVersion: action.minVersion.join(' / ') });
    }
    if (!(target instanceof DocumentImage)) return String(target);

    const lookup = { client, ...transport, actionAssistant: options.assistant, throwOnFail: true };
    // The v2 path router can pass encoded padding (%3D) literally to the Base64 decoder.
    const fileID = Buffer.from('g-' + target.gid).toString('base64').replace(/=+$/, '');
    const file = await request('file/get', { fileID }, lookup);
    const id = matchingFileId(file.data, target);
    if (id) return String(id);

    // A global gid lookup can return an older copy from a different document.
    // The scoped ajaxQuery route expects the original filename from the image's alt attribute.
    const { data } = await request('doc/get', { docID: target.docID }, lookup);
    const html = (data as { html?: string })?.html;
    const title = typeof html === 'string' && imageTitle(html, client.siteUrl, target);
    if (title) {
        const scoped = await client.request<{ data?: unknown }>('/files/0', {
            ...transport, actionAssistant: options.assistant,
            query: { objectType: 'doc', objectID: target.docID, extra: 'editor', title: Buffer.from(encodeURIComponent(title)).toString('base64') },
        });
        const scopedId = matchingFileId(scoped?.data, target);
        if (scopedId) return String(scopedId);
    }
    throw new ZentaoError('E2013', { path: `文档 #${target.docID} 中的图片` });
}
