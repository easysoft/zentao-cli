import { extractFileIdFromUrl } from 'zentao-api';
import { ZentaoError } from '../errors.js';

export function supportsFileUrl(moduleName: string, actionName: string): boolean {
    return moduleName === 'file' && (actionName === 'get' || actionName === 'read');
}

function invalidFileUrl(): ZentaoError {
    return new ZentaoError('E2009', { option: 'url', reason: '请提供当前站点的附件读取或下载链接' });
}

/** An editor URL names a document and a blob, not a numeric file ID. */
export class DocumentImage {
    constructor(readonly docID: number, readonly gid: string) {}
}

export function parseDocumentImage(src: string, siteUrl?: string): DocumentImage | undefined {
    src = src.trim();
    if (/[\\\p{Cc}]/u.test(src)) return;
    const qualified = /^(?:https?:)?\/\//i.test(src);
    if (!qualified && /^[a-z][a-z\d+.-]*:/i.test(src)) return;
    let url: URL;
    try {
        const site = qualified ? siteUrl?.replace(/\/+$/, '').replace(/\/api\.php\/v2$/i, '') : 'https://zentao.invalid';
        if (!site) return;
        const root = new URL(site + '/');
        url = new URL(src, root);
        if (!url.href.startsWith(root.href) || url.username || url.password) return;
    } catch { return; }

    const query = new URLSearchParams(url.search.replace(/&amp;/gi, '&'));
    const keys = ['m', 'f', 'module', 'method', 'fileID', 'objectType', 'objectID', 'title', 'extra'];
    let fileID: string;
    let docID: string;
    if (url.pathname.endsWith('/') || url.pathname.endsWith('/index.php')) {
        if (keys.some(key => query.getAll(key).length > 1)) return;
        const short = query.has('m') || query.has('f');
        if (short && (query.has('module') || query.has('method'))) return;
        if (query.get(short ? 'm' : 'module') !== 'file' || query.get(short ? 'f' : 'method')?.toLowerCase() !== 'ajaxquery'
            || query.get('objectType') !== 'doc' || query.get('extra') !== 'editor') return;
        fileID = query.get('fileID') ?? '';
        docID = query.get('objectID') ?? '';
    } else {
        const match = /\/file-ajaxQuery-([^-]+)-doc-(\d+)-[^-]*-editor\.html$/i.exec(url.pathname);
        if (!match || keys.some(key => query.has(key))) return;
        try { fileID = decodeURIComponent(match[1]); } catch { return; }
        docID = match[2];
    }
    if (!/^\d+$/.test(docID) || !Number.isSafeInteger(Number(docID)) || Number(docID) <= 0) return;
    // The editor uses btoa('g-' + sourceId). The fragment is optional and never sent to the API.
    const key = Buffer.from(fileID, 'base64').toString();
    if (!/^g-[\w+/-]+={0,2}$/.test(key)) return;
    const encoded = Buffer.from(key).toString('base64');
    if (fileID !== encoded && fileID !== encoded.replace(/=+$/, '')) return;
    return new DocumentImage(Number(docID), key.slice(2));
}

export function fileTargetAtSite(url: string, siteUrl?: string): number | DocumentImage {
    const target = extractFileIdFromUrl(url, siteUrl) ?? parseDocumentImage(url, siteUrl);
    if (target === undefined) throw invalidFileUrl();
    return target;
}

/** Check the route before looking up credentials. Only qualified URLs also need a site check. */
export function resolveFileUrl(url: string, action: string, checkSite?: (url: string) => void): number | DocumentImage {
    let origin: string | undefined;
    if (/^(?:https?:)?\/\//i.test(url.trim())) {
        if (!checkSite) throw invalidFileUrl();
        try { origin = new URL(url, 'https://zentao.invalid/').origin; } catch { throw invalidFileUrl(); }
    }
    const target = fileTargetAtSite(url, origin);
    if (target instanceof DocumentImage && action !== 'read') throw invalidFileUrl();
    if (origin) checkSite!(url);
    return target;
}
